import {validateDpcmKit} from "./dpcm";
import { sequenceValue, sequenceDescriptors } from "./legacy/sequence-adapter";
// MIT. Descriptor-owned instrument storage.
import { descriptor, deviceRegistry, paramDescriptors, type ParamValue, type Modulator } from "./devices";
export type { ParamValue } from "./devices";
export type DeviceId = number;
export interface DeviceState { device: DeviceId; params: Record<string, ParamValue> }
export const isMixer = (id: string): boolean => ["volume", "pan", "muted"].includes(id);
interface DeviceUse { param: string; default: ParamValue | null; min: number | null; max: number | null }
interface DeviceDescriptor { key: number; params: DeviceUse[] }
export function deviceDescriptor(key: DeviceId): DeviceDescriptor {
    const device = deviceRegistry.devices.find(d => d.key === key);
    if (!device) throw new Error(`Unknown device: ${key}`);
    return device;
}
export const cloneValue = (value: ParamValue): ParamValue => Array.isArray(value) ? structuredClone(value) : value;
export function cloneState(state: DeviceState): DeviceState {
    return {device: state.device, params: Object.fromEntries(Object.entries(state.params).map(([k, v]) => [k, cloneValue(v)]))};
}
export function defaultState(device: DeviceId): DeviceState {
    return {device, params: Object.fromEntries(deviceDescriptor(device).params.filter(u => !isMixer(u.param)).map(u =>
        [u.param, cloneValue(u.default ?? descriptor(u.param).default)]))};
}
/** Atomic descriptor-driven edit, preserving inactive sequence tails. Step counts only select active entries. */
export function setParam(state: DeviceState, id: string, value: ParamValue): void {
    const uses = deviceDescriptor(state.device).params.filter(u => !isMixer(u.param));
    const use = uses.find(u => u.param === id);
    if (!use) throw new Error(`Unknown device parameter: ${id}`);
    const p = descriptor(id), min = use.min ?? p.min, max = use.max ?? p.max;
    const scalar = (n: number): number => {
        if (!Number.isInteger(n) || n < -2147483648 || n > 2147483647) throw new Error("Expected i32");
        switch (p.sanitize.kind) {
            case "wrap": return ((n - min) % (max - min + 1) + max - min + 1) % (max - min + 1) + min;
            case "mask": return (n >>> 0) & p.sanitize.mask!;
            default: return Math.max(min, Math.min(max, n));
        }
    };
    const resize = (a: number[], len: number, fill: number): number[] => Array.from({length: len}, (_, j) => j < a.length ? a[j] : fill);
    let next: ParamValue;
    if (p.kind === "dpcm_kit") next = validateDpcmKit(value);
    else if (p.kind === "bool" && typeof value === "boolean") next = value;
    else if ((p.kind === "int" || p.kind === "enum") && typeof value === "number") next = scalar(value);
    else if (p.kind === "sequence" && Array.isArray(value)) {
        const len = p.length ?? value.length;
        const defaults = use.default ?? p.default;
        next = resize(value as number[], len, Array.isArray(defaults) ? (defaults as number[])[0] ?? 0 : 0).map(scalar);
    } else if (p.kind === "mods" && Array.isArray(value)) next = sanitizeModulators(state.device, value as Modulator[]);
    else throw new Error("Wrong parameter kind");
    const updates: Record<string, ParamValue> = {[id]: next};
    Object.assign(state.params, updates);
}
export interface StashedDevice extends DeviceState { volume: number }
export class Instrument {
    public state: DeviceState = newState(1);
    public volume = 0;
    public pan = 50;
    public muted = false;
    public stash = new Map<DeviceId, StashedDevice>();
    // Inactive legacy values are session-only params, never part of the v16 payload.
    public inactive: Record<string, ParamValue> = constructionParams();
    public setParam(id: string, value: ParamValue): void { setParam(this.state, id, value); }
    public switchDevice(device: DeviceId): void {
        deviceDescriptor(device);
        if (device === this.state.device) return;
        this.stash.set(this.state.device, {...cloneState(this.state), volume: this.volume});
        Object.assign(this.inactive, this.state.params);
        const next = this.stash.get(device);
        if (!next) {
            const d = deviceRegistry.devices.find(d => d.key === device)!;
            for (const id of d.switch_reset) {
                if (isMixer(id)) continue;
                this.inactive[id] = defaultLegacyParam(d.defaults, id);
            }
        }
        this.state = next ? cloneState(next) : {device, params: Object.fromEntries(deviceDescriptor(device).params.filter(u => !isMixer(u.param)).map(u => [u.param, cloneValue(this.inactive[u.param])]))};
        if (!next && (device === 4 || device === 5)) {
            this.state.params.modulators = device === 4 ? [{target:1,clock:{us:16667},values:[0]}] : [];
            for (const p of sequenceDescriptors) {
                let v: unknown = deviceRegistry.devices.find(d => d.key === device)!.defaults;
                for (const key of p.legacy.field.split(".")) v = (v as Record<string,unknown>)[key.replace(/[A-Z]/g,c=>"_"+c.toLowerCase())];
                this.inactive[p.id] = cloneValue(v as ParamValue);
            }
        }
        if (!next) clearEffects(this.state);
        this.volume = next?.volume ?? 0;
    }
    public setTypeAndReset(type: number): void {
        const d = deviceRegistry.devices.find(d => d.legacy_type === type);
        if (!d) throw new Error(`Unknown instrument type: ${type}`);
        this.switchDevice(d.key);
    }
    public reset(): void {
        this.state = newState(1); this.inactive = constructionParams();
        this.volume = 0; this.pan = 50; this.muted = false; this.stash.clear();
    }
    public copy(other: Instrument): void {
        this.state = cloneState(other.state); this.inactive = Object.fromEntries(Object.entries(other.inactive).map(([k,v]) => [k,cloneValue(v)]));
        this.volume = other.volume; this.pan = other.pan; this.muted = other.muted;
        this.stash = new Map([...other.stash].map(([k,v]) => [k,{...cloneState(v),volume:v.volume}]));
    }
}
function defaultLegacyParam(defaults: unknown, id: string): ParamValue {
    const p = sequenceDescriptors.find(p => p.id === id) ?? descriptor(id);
    if (!p.legacy.field) return cloneValue(p.default);
    let value = defaults;
    for (const key of p.legacy.field.split(".")) value = (value as Record<string, unknown>)[key.replace(/[A-Z]/g, c => "_" + c.toLowerCase())];
    return cloneValue(value as ParamValue);
}
export function clearEffects(state: DeviceState): void {
    // Pitch shift and detune use their descriptor defaults (the value that means "off"), so the numbers live in one place.
    for (const [id, value] of Object.entries({transition:0, chorus:0, filter:0, effect:0, pitch_shift:Number(descriptor("pitch_shift").default), detune:Number(descriptor("detune").default)}))
        if (id in state.params) state.params[id] = value;
}
export function newState(device: DeviceId): DeviceState {
    const state = defaultState(device);
    clearEffects(state);
    return state;
}
function constructionParams(): Record<string, ParamValue> {
    return Object.fromEntries([...paramDescriptors,...sequenceDescriptors].filter(p => !isMixer(p.id)).map(p => [p.id, defaultLegacyParam(deviceRegistry.devices[0].defaults,p.id)]));
}

export function readParam(i: Instrument, id: string): ParamValue { return sequenceValue(i,id) ?? i.state.params[id] ?? i.inactive[id]; }

/** The 2A03 triangle has no volume control: any level above zero plays at full volume, zero silences it. */
export function volumeIsOnOff(i: Instrument): boolean { return i.state.device === 4 && Number(i.state.params.pulse_waveform) === 1; }

/** Canonical target order, first duplicate wins, matching cb-devices. */
export function sanitizeModulators(device: number, mods: Modulator[]): Modulator[] {
    const d = deviceRegistry.devices.find(d => d.key === device);
    if (!d) return [];
    const integer = (n: number, max: number): number => {
        if (!Number.isInteger(n) || n < 0 || n > max) throw new Error("Invalid modulator integer");
        return n;
    };
    const seen = new Set<number>();
    return mods.flatMap(m => {
        const t = deviceRegistry.mod_targets.find(t => t.key === m.target && t.devices.includes(d.id));
        if (!t || seen.has(m.target)) return [];
        seen.add(m.target);
        const clock = "tick" in m.clock ? {tick: Math.max(1, Math.min(16, integer(m.clock.tick, 255)))} : {us: Math.max(1, integer(m.clock.us, 0xffffffff))};
        if (m.preset !== undefined) return [{target: m.target, clock, values: [], preset: integer(m.preset, 255)}];
        const values = m.values.slice(0, 64).map(n => {
            if (!Number.isInteger(n) || n < -2147483648 || n > 2147483647) throw new Error("Expected i32");
            return Math.max(t.min, Math.min(t.max, n));
        });
        if (!values.length) values.push(t.neutral);
        const out: Modulator = {target: m.target, clock, values};
        for (const key of ["loop", "release"] as const) if (m[key] !== undefined && integer(m[key]!, 255) < values.length) out[key] = m[key];
        return [out];
    }).sort((a,b) => a.target-b.target);
}
