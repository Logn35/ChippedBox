// SPDX-License-Identifier: MIT
// Clean-room port of workspace macro mappings.
import type { FtmModule, Instrument, Sequence } from "./types";
import { deviceRegistry } from "../../model/devices";
import * as pitch from "./pitch";
const targets = deviceRegistry.mod_targets;
/** VRC6 saw "volume high bit" sequence target (V01 / odd duty step). */
export const SAW_HIGH_TARGET = 13;
export const namespace = (instrument: Instrument | undefined) => instrument?.type === 2 ? "VRC6" : "2A03";
/** One module engine frame in microseconds (NTSC 60 Hz = 16667, PAL 50 Hz = 20000, custom speeds). */
export const frameUsForRate = (rate: number) => {
  const us = Math.round(1e6 / (rate || 60));
  // An exact legacy step option (2..20 ms: 50/100/125/200... Hz) is read as a historical tick clock; write it 1 us longer.
  return us % 1000 === 0 && us >= 2000 && us <= 20000 && us !== 11000 ? us + 1 : us;
};
export const frameUs = (module: FtmModule) => frameUsForRate(module.params.engineRate);
/** Native Fixed arpeggio: pitched channels, no release marker, values representable as note-editor pitches. */
export function nativeFixed(seq: Sequence | undefined, channel: number) {
  return !!seq && seq.setting === 1 && channel !== 3 && seq.release < 0 && seq.values.length >= 1 && seq.values.length <= 64
    && seq.loop >= -1 && seq.loop < seq.values.length && seq.values.every(v => Number.isInteger(v) && v >= 0 && v + (channel === 2 ? 0 : 12) <= 127);
}
export function macros(module: FtmModule, instrument: Instrument, channel: number, transpose = 0, note = 36, skipFixed = false) {
  const mods = [];
  const us = frameUs(module);
  for (const [type, target] of (channel === 3 ? [['volume', 2], ['arpeggio', 7], ['duty', 8]]
    : [['volume', 2], ['duty', 1], ['arpeggio', 7]]) as [string, number][]) {
    if (channel === 2 && target === 1) continue; // triangle has no duty register
    const ref = instrument.sequences.find(x => x.enabled && x.type === type);
    const seq = ref && module.sequences.find(x => x.chip === namespace(instrument) && x.type === type && x.index === ref.index);
    if (!ref) continue;
    if (!seq) throw Error(`Missing FT ${type} sequence ${ref.index}`);
    if (type === "arpeggio" && seq.setting === 2) {
      // Relative: accumulates every frame, reset per note (native key 12).
      if (channel === 3 || seq.release >= 0 || !seq.values.length || seq.values.length > 64 || seq.values.some(v => v < -48 || v > 48)) throw Error('Unsupported relative arpeggio');
      mods.push({target: 12, clock: {us}, values: seq.values.slice(), ...(seq.loop >= 0 ? {loop: seq.loop} : {})});
      continue;
    }
    if (type === "arpeggio" && seq.setting === 1 && nativeFixed(seq, channel)) {
      // Fixed: absolute note-editor pitch (FT note + 12, triangle +0), independent of the written note.
      mods.push({target: 11, clock: {us}, values: seq.values.map(v => v + (channel === 2 ? 0 : 12)), ...(seq.loop >= 0 ? {loop: seq.loop} : {})});
      continue;
    }
    // Remaining Fixed values are absolute FT notes, relative to the written note (baked by the caller).
    if (skipFixed && type === "arpeggio" && seq.setting === 1) continue;
    if (seq.setting !== 0 && !(seq.setting <= 2 && type === 'arpeggio')) throw Error(`Unsupported ${type} sequence setting ${seq.setting}`);
    const base = seq.setting === 1 ? note : 0;
    if (!seq.values.length || seq.values.length > 64) throw Error('FT sequence exceeds v16 capacity');
    // The saw has no duty: an odd duty step is its volume high bit (key 13).
    const key = channel === 7 && target === 1 ? SAW_HIGH_TARGET : target;
    // The triangle's volume only gates it (any level above 0 is full), so its steps are stored as 0 or 1.
    const values = seq.values.map(v => key === 7 ? v - base + transpose : key === 8 || key === SAW_HIGH_TARGET ? v & 1 : key === 1 ? v & (channel >= 5 ? 7 : 3) : key === 2 && channel === 2 ? (v > 0 ? 1 : 0) : v);
    const descriptor = targets.find(t => t.key === key)!;
    if (values.some(v => !Number.isInteger(v) || v < descriptor.min || v > descriptor.max)) {
      throw Error(`FT ${type} sequence exceeds ${descriptor.id} range`);
    }
    for (const key of (['loop', 'release'] as const)) {
      if (!Number.isInteger(seq[key]) || seq[key] < -1 || seq[key] >= values.length) throw Error(`Invalid FT ${key}`);
    }
    if (seq.setting === 1 && seq.loop < 0) {
      if (values.length === 64) throw Error("Fixed arpeggio return exceeds v16 capacity; use note pins");
      values.push(transpose);
    }
    mods.push({target: key, clock: {us}, values,
      ...(seq.loop >= 0 ? {loop: seq.loop} : {}), ...(seq.release >= 0 ? {release: seq.release} : {})});
  }
  // FT Pitch / Hi Pitch macros are relative and accumulate every frame in timer-period
  // units (1 and 16 per step). They map 1:1 onto the native period targets 9/10
  // (same values, length, loop and release); the engine owns the accumulation.
  if (channel !== 3) for (const [type, target] of [['pitch', 9], ['hiPitch', 10]] as [string, number][]) {
    const ref = instrument.sequences.find(x => x.enabled && x.type === type);
    if (!ref) continue;
    const seq = module.sequences.find(x => x.chip === namespace(instrument) && x.type === type && x.index === ref.index);
    if (!seq) throw Error(`Missing FT ${type} sequence ${ref.index}`);
    if (seq.setting !== 0 || !seq.values.length || seq.values.length > 64) throw Error('Unsupported pitch sequence');
    for (const key of (['loop', 'release'] as const)) if (!Number.isInteger(seq[key]) || seq[key] < -1 || seq[key] >= seq.values.length) throw Error(`Invalid FT ${key}`);
    const descriptor = targets.find(t => t.key === target)!;
    if (seq.values.some(v => !Number.isInteger(v) || v < descriptor.min || v > descriptor.max)) throw Error(`FT ${type} sequence exceeds ${descriptor.id} range`);
    mods.push({target, clock: {us}, values: seq.values.slice(),
      ...(seq.loop >= 0 ? {loop: seq.loop} : {}), ...(seq.release >= 0 ? {release: seq.release} : {})});
  }
  if (transpose && !mods.some(x => x.target === 7)) {
    const descriptor = targets.find(t => t.key === 7)!;
    if (transpose < descriptor.min || transpose > descriptor.max) throw Error('Transpose exceeds arpeggio range');
    mods.push({target: 7, clock: {us}, values: [transpose]});
  }
  return mods;
}
// FT keeps nonzero note volumes audible (including its minimum-one DAC
// rule). Nearest four-level rounding must not turn volume 1 or 2 into a cut.
export function pinVolume(volume: number) {
  return Math.max(0, Math.min(15, Math.round(volume)));
}
// First absolute attack pitch of a Fixed arpeggio (for range planning), else null.
export function fixedNote(module: FtmModule, instrument: Instrument | undefined) {
  const ref = instrument && instrument.sequences.find(x => x.enabled && x.type === 'arpeggio');
  const seq = ref && module.sequences.find(x => x.chip === namespace(instrument) && x.type === 'arpeggio' && x.index === ref.index);
  return seq && seq.setting === 1 && seq.values.length ? seq.values[0] : null;
}


// FT release marker separates the held portion from the release tail.
export function releaseVolumeAt(seq: Sequence, age: number, releasedAge?: number) {
  let step = Math.min(age, seq.release);
  if (releasedAge !== undefined && releasedAge >= 0) step = Math.min(seq.values.length-1, seq.release+1+releasedAge);
  else if (seq.loop >= 0 && seq.loop <= seq.release && age > seq.release) step = seq.loop+(age-seq.loop)%(seq.release-seq.loop+1);
  return seq.values[step];
}


export function ftLevel(volume: number, envelope: number) {
  return volume===0 || envelope===0 ? 0 : Math.max(1,Math.floor(volume*envelope/15));
}


// Frame-local Fixed pitch; release holds its marker until note-off, then
// traverses the tail. An exhausted finite sequence restores the written note.
export function fixedIntervalAt(seq: Sequence, age: number, note: number, releasedAge?: number) {
  age = Math.max(0, Math.floor(age));
  if (releasedAge !== undefined) releasedAge = Math.floor(releasedAge);
  let step = age;
  if (seq.release >= 0) {
    if (releasedAge !== undefined && releasedAge >= 0) step = seq.release + 1 + releasedAge;
    else if (seq.loop >= 0 && seq.loop <= seq.release && age > seq.release) step = seq.loop + (age - seq.loop) % (seq.release - seq.loop + 1);
    else step = Math.min(age, seq.release);
  } else if (seq.loop >= 0 && age >= seq.values.length) step = seq.loop + (age - seq.loop) % (seq.values.length - seq.loop);
  return step < seq.values.length ? seq.values[step] - note : 0;
}
export function fixedSequence(module: FtmModule, instrument: Instrument | undefined) {
  const ref = instrument && instrument.sequences.find(x => x.enabled && x.type === 'arpeggio');
  const seq = ref && module.sequences.find(x => x.chip === namespace(instrument) && x.type === 'arpeggio' && x.index === ref.index);
  return seq && seq.setting === 1 && seq.values.length ? seq : null;
}

