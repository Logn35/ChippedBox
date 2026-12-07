// MIT. Pure modulator edits. Callers record the returned list with ChangeInstrumentParam.
import type { ModClock, Modulator } from "../model/devices";

/** One sequence frame (rounded 1/60 second). */
export const FRAME_US = 16667;
/** All newly created host sequences advance once per frame. */
export function defaultModClock(): ModClock { return {us: FRAME_US}; }
function edit(list: readonly Modulator[], target: number, update: (mod: Modulator) => void, clock: ModClock = defaultModClock()): Modulator[] {
    const result = structuredClone(list) as Modulator[];
    let mod = result.find(m => m.target === target);
    if (!mod) { mod = {target, clock: {...clock}, values: [0]}; result.push(mod); }
    update(mod);
    return result.sort((a, b) => a.target - b.target);
}
export function setModulatorValues(list: readonly Modulator[], target: number, values: readonly number[], clock?: ModClock): Modulator[] {
    return edit(list, target, mod => {
        delete mod.preset;
        mod.values = values.length ? values.slice(0, 64) : [0];
        for (const kind of ["loop", "release"] as const) if (mod[kind] !== undefined && mod[kind]! >= mod.values.length) delete mod[kind];
    }, clock);
}
export function setModulatorLength(list: readonly Modulator[], target: number, length: number): Modulator[] {
    const values = list.find(m => m.target === target)?.values ?? [0];
    const count = Math.max(1, Math.min(64, Math.trunc(length)));
    return setModulatorValues(list, target, Array.from({length: count}, (_, i) => values[i] ?? values.at(-1) ?? 0));
}
export function setModulatorClock(list: readonly Modulator[], target: number, clock: ModClock): Modulator[] {
    return edit(list, target, mod => { mod.clock = {...clock}; });
}
export function setModulatorMarker(list: readonly Modulator[], target: number, kind: "loop" | "release", index: number | null): Modulator[] {
    return edit(list, target, mod => {
        if (index === null) delete mod[kind];
        else mod[kind] = Math.max(0, Math.min(mod.values.length - 1, Math.trunc(index)));
    });
}
/** Loop marks the next value; release marks the preceding value (playback jumps to release + 1). */
export function modulatorTextChange(list: readonly Modulator[], target: number, text: string): Modulator[] {
    const tokens = text.match(/-?\d+|[|/]/g) ?? [];
    const values: number[] = [];
    let loop: number | null = null, release: number | null = null;
    for (const token of tokens) {
        if (token === "|") loop = values.length;
        else if (token === "/") release = Math.max(0, values.length - 1);
        else if (values.length < 64) values.push(Number(token));
    }
    if (!values.length) return structuredClone(list) as Modulator[];
    let result = setModulatorValues(list, target, values);
    result = setModulatorMarker(result, target, "loop", loop);
    return setModulatorMarker(result, target, "release", release);
}

// Compatibility bridge for retired Change aliases used by frozen-behavior parity adapters.
// DevicePanel uses the list helpers above directly.
import { sequenceFields, sequenceValue } from "../model/legacy/sequence-adapter";
import { Config } from "../model/legacy/model";
import type { Instrument } from "../model/instrument";
import type { ParamValue } from "../model/devices";
export function sequenceMods(i: Instrument, updates: Record<string, ParamValue>): Modulator[] {
 let mods = structuredClone(i.state.params.modulators ?? []) as Modulator[];
 for (let j=0;j<4;j++) {
  const [seq,len,rate,center] = sequenceFields[j];
  if (![seq,len,rate].some(k => k in updates)) continue;
  const values = (updates[seq] ?? sequenceValue(i,seq)) as number[];
  const count = Math.max(1,Math.min(64,Number(updates[len] ?? sequenceValue(i,len))));
  const tick = Math.max(0,Math.min(17,Number(updates[rate] ?? sequenceValue(i,rate))));
  mods = setModulatorValues(mods, j+1, Array.from({length:count},(_,k)=> (values[k] ?? values.at(-1) ?? center)-center));
  mods = setModulatorLength(mods, j+1, count);
  mods = setModulatorClock(mods, j+1, {us:Config.pulseTickMsOptions[tick]*1000});
 }
 return mods.sort((a,b)=>a.target-b.target);
}
