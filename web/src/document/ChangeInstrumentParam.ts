import { sequenceDescriptors } from "../model/legacy/sequence-adapter";
import { sequenceMods } from "./modulators";
// MIT. Descriptor-owned parameter edits and gesture merging.
import { Change, UndoableChange } from "./Change";
import type { SongDocument } from "./SongDocument";
import { Instrument, cloneValue, cloneState, setParam, readParam } from "../model/instrument";
import { deviceRegistry, descriptor, type ParamValue } from "../model/devices";
export { readParam } from "../model/instrument";
export class ChangeInstrumentParam extends UndoableChange {
    private readonly instrument: Instrument;
    private readonly oldValues: Record<string, ParamValue> = {};
    private newValues: Record<string, ParamValue> = {};
    constructor(private readonly doc: SongDocument, channel: number, instrumentIndex: number,
        public readonly paramId: string, value: ParamValue, public gestureId?: object | string | number,
        related: Record<string, ParamValue> = {}) {
        super(false);
        this.instrument = doc.song.channels[channel].instruments[instrumentIndex];
        // Sanitize on a temporary state so invalid edits are atomic, including related text fields.
        let updates = {...related, [paramId]: value};
        if (sequenceDescriptors.some(p => p.id === paramId)) {
            if ("modulators" in this.instrument.state.params) updates = {...updates, modulators: sequenceMods(this.instrument, updates)};
        }
        if (paramId === "pulse_sequence") updates.wave = (value as number[])[0] ?? 0;
        // BeepBox behaviour: the Noise dropdown sets the mode. Drop any per-frame mode sequence
        // (which would otherwise override it) in the same undoable edit.
        if (paramId === "noise_mode" && Array.isArray(this.instrument.state.params.modulators)) {
            const key = deviceRegistry.mod_targets.find(t => t.id === "noise_mode")?.key;
            const mods = this.instrument.state.params.modulators as unknown as { target: number }[];
            if (key !== undefined && mods.some(m => m.target === key)) updates.modulators = mods.filter(m => m.target !== key) as unknown as ParamValue;
        }
        for (const [id, v] of Object.entries(updates)) {
            const retired = sequenceDescriptors.find(p => p.id === id);
            if (retired) {
                this.oldValues[id] = cloneValue(readParam(this.instrument,id));
                const clamp = (n: number) => Math.max(retired.min,Math.min(retired.max,n));
                this.newValues[id] = Array.isArray(v) ? (v as number[]).map(clamp) : clamp(Number(v));
                continue;
            }
            const active = id in this.instrument.state.params;
            const device = active ? this.instrument.state.device : deviceRegistry.devices.find(d => d.params.some(u => u.param === id))!.key;
            const state = active ? cloneState(this.instrument.state) : {device, params: {...this.instrument.inactive}};
            setParam(state, id, v);
            this.oldValues[id] = cloneValue(readParam(this.instrument, id));
            this.newValues[id] = cloneValue(state.params[id]);
        }
        if (JSON.stringify(this.oldValues) !== JSON.stringify(this.newValues)) { this._doForwards(); this._didSomething(); }
    }
    public override isNoop(): boolean { return JSON.stringify(this.oldValues) === JSON.stringify(this.newValues); }
    public inheritOld(previous: ChangeInstrumentParam): void {
        if (previous.gestureId !== undefined && previous.gestureId === this.gestureId && previous.instrument === this.instrument && previous.paramId === this.paramId)
            Object.assign(this.oldValues, previous.oldValues);
    }
    public mergeFrom(next: ChangeInstrumentParam): boolean {
        if (this.gestureId === undefined || this.gestureId !== next.gestureId || this.instrument !== next.instrument || this.paramId !== next.paramId) return false;
        this.newValues = Object.fromEntries(Object.entries(next.newValues).map(([k,v]) => [k,cloneValue(v)]));
        return true;
    }
    private apply(values: Record<string, ParamValue>): void {
        for (const [id,v] of Object.entries(values)) {
            const target = id in this.instrument.state.params ? this.instrument.state.params : this.instrument.inactive;
            // Preserve identities held by prospective sequence strokes.
            if (Array.isArray(target[id]) && Array.isArray(v) && (sequenceDescriptors.find(p => p.id === id) ?? descriptor(id)).kind !== "mods") (target[id] as number[]).splice(0, (target[id] as number[]).length, ...v as number[]);
            else target[id] = cloneValue(v);
        }
        this.doc.notifier.changed();
    }
    protected _doForwards(): void { this.apply(this.newValues); }
    protected _doBackwards(): void { this.apply(this.oldValues); }
}
/** Legacy text syntax, represented as one atomic generic edit. Inactive tails survive commits. */
export function sequenceTextChange(doc: SongDocument, channel: number, index: number, id: string, text: string): Change {
    const i = doc.song.channels[channel].instruments[index];
    const matches = text.match(/-?\d+/g) ?? [];
    if (!matches.length) return new Change();
    const values = (readParam(i,id) as number[]).slice();
    const p = sequenceDescriptors.find(p => p.id === id) ?? descriptor(id);
    const use = deviceRegistry.devices.find(d => d.key === i.state.device)?.params.find(u => u.param === id);
    const min = use?.min ?? p.min, max = use?.max ?? p.max;
    const center = id === "pulse_pitch_sequence" ? 8 : id === "pulse_hi_pitch_sequence" ? 12 : 0;
    for (let j=0; j<Math.min(64,matches.length); j++) values[j] = Math.max(min, Math.min(max, Number(matches[j]) + center));
    return new ChangeInstrumentParam(doc, channel, index, id, values, undefined,
        matches.length ? {[p.sanitize.len_param!]: Math.min(64,matches.length)} : {});
}
