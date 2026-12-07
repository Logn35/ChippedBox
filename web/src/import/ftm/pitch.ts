// SPDX-License-Identifier: MIT
// Clean-room port of the workspace FT conversion oracle; no tracker source.
import type { TimelineRow } from "./timeline";
import type { NotePin } from "../../model";
export interface Profile {period:number; fine:number; vib:number; phase:number; cut:boolean}
export const period = (n: number, channel = 0) => Math.max(0, Math.min(channel >= 5 ? 4095 : 2047, Math.floor(1789773 / ((channel === 7 ? 14 : 16) * 32.70319566257483 * 2 ** (n / 12)) - 0.5)));
const depth = [1, 1.5, 2.5, 4, 5, 7, 10, 12, 14, 17, 22, 30, 44, 64, 96, 128];
export function vibrato(param: number, phase: number) {
  const q = phase >> 4, j = q & 1 ? 15 - (phase & 15) : phase & 15;
  return Math.trunc(Math.sin(j / 16 * (3.1415 / 2)) * depth[param & 15]) * (q >= 2 ? -1 : 1);
}
export function simulate(rows: TimelineRow[], channel: number, framesPerPart: number) {
  const timer = (n:number) => period(n,channel), maxPeriod = channel>=5?4095:2047;
  const samples: Profile[] = [], cuts = new Map<number,number>(), profiles = new Map<number,Profile>(), counts: Record<string,number> = {};
  let n = 0, p = timer(0), effect = '', speed = 0, target = 0, fine = 128, vib = 0, phase = 0, cut = Infinity;
  const events = new Map<number, NonNullable<TimelineRow["cells"][number]>[]>();
  for (const row of rows) {
    const cell = row.cells[channel];
    if (!cell) continue;
    const tick = row.tick + (cell.effects?.find(e => e.command === 'G')?.param || 0);
    const list = events.get(tick) || []; list.push(cell); events.set(tick, list);
  }
  const end = rows[rows.length-1].tick + rows[rows.length-1].ticks;
  for (let tick = 0; tick < end; tick++) {
    for (const cell of events.get(tick) || []) {
      const es = cell.effects || [];
      const trigger = cell.note >= 1 && cell.note <= 12;
      if (trigger) { cut = Infinity; if (effect === 'Q' || effect === 'R') effect = ''; }
      for (const e of es) {
        counts[e.command] = (counts[e.command] || 0) + 1;
        if ('123QR'.includes(e.command)) {
          effect = e.command; speed = e.param;
          if ('QR'.includes(effect)) speed = (e.param >> 4) * 2 + 1;
        }
        if (e.command === 'P') fine = e.param;
        if (e.command === '4') { vib = e.param; if (!vib) phase = 0; }
        if (e.command === 'S') { cut = tick + e.param; cuts.set(tick, cut); }
      }
      if (trigger) {
        const next = cell.octave * 12 + cell.note - 1;
        if (effect === '3' && speed && samples.length) target = timer(next);
        else p = timer(next);
        n = next;
      }
      const slide = es.find(e => e.command === 'Q' || e.command === 'R');
      if (slide) { n = Math.max(0, Math.min(95, n + (slide.command === 'Q' ? 1 : -1) * (slide.param & 15))); target = timer(n); }
    }
    if (effect === '1') p -= speed;
    if (effect === '2') p += speed;
    if ('3QR'.includes(effect) && effect && speed) {
      p += Math.sign(target - p) * Math.min(speed, Math.abs(target - p));
      if (p === target && effect !== '3') { effect = ''; speed = 0; }
    }
    p = Math.max(0, Math.min(maxPeriod, p));
    phase = (phase + (vib >> 4)) & 63;
    samples[tick] = {period: p, fine, vib, phase, cut: tick >= cut};
  }
  for (const tick of events.keys()) profiles.set(tick, samples[tick]);
  return {samples, cuts, profiles, counts, framesPerPart, timer, maxPeriod, channel};
}
export function interval(sim: ReturnType<typeof simulate>, tick: number, ft: number) {
  const x = sim.samples[Math.max(0, Math.min(sim.samples.length - 1, Math.round(tick)))];
  return x ? Math.round(12 * Math.log2((sim.timer(ft) + 1) / (x.period + 1))) : 0;
}
// Musical pitch is coarse eighth-semitones (key 3) plus whole semitones
// (key 4). Derive the interval from the timer divider at this note's pitch.
export function musical(offset: number, note: number, channel = 0) {
  const base = period(note,channel), timer = Math.max(0, Math.min(channel>=5?4095:2047, base + offset));
  const semitones = 12 * Math.log2((base + 1) / (timer + 1));
  const whole = Math.max(-12, Math.min(12, Math.round(semitones)));
  const fine = Math.max(-8, Math.min(8, Math.round((semitones - whole) * 8)));
  return [fine || 0, whole || 0];
}
export interface SeqMod {target: number; clock: {us: number}; values: number[]; loop?: number; release?: number}
export function musicalSequences(offsets: number[], note: number, markers: {loop?:number} = {}, channel = 0, us = 16667) {
  const values = offsets.map(o => musical(o, note, channel));
  return [3, 4].map((target, j): SeqMod => ({target, clock: {us}, values: values.map(v => v[j]), ...markers}));
}
export function effectOffsets(profile: Profile) {
  const {fine, vib, phase} = profile;
  const offsets = [], speed = vib >> 4;
  let ph = phase;
  do { offsets.push(fine - 128 + (speed ? vibrato(vib, ph) : 0)); ph = (ph + speed) & 63; } while (ph !== phase);
  return offsets;
}
export function fineSequence(profile: Profile, note = 36, channel = 0, us = 16667) {
  return musicalSequences(effectOffsets(profile), note, {loop: 0}, channel, us);
}
export function pins(sim: ReturnType<typeof simulate>, note: {tick:number; part:number; ft:number}, duration: number, endTick: number, volumes: NotePin[], includeEffects = false) {
  const all: NotePin[] = [];
  for (let time = 0; time <= duration; time++) {
    let volume = volumes[0].volume;
    for (const pin of volumes) if (pin.time <= time) volume = pin.volume;
    const tick = Math.max(note.tick, Math.min((note.part + time) * sim.framesPerPart, endTick - 1));
    const x = sim.samples[Math.max(0, Math.min(sim.samples.length - 1, Math.round(tick)))];
    const timer = x && includeEffects ? Math.max(0, Math.min(sim.maxPeriod, x.period + x.fine - 128 + (x.vib >> 4 ? vibrato(x.vib, x.phase) : 0))) : null;
    all.push({interval: timer === null ? interval(sim, tick, note.ft) : Math.round(12 * Math.log2((sim.timer(note.ft)+1)/(timer!+1))), time, volume});
  }
  return all.filter((p, i) => i === 0 || i === all.length - 1 ||
    p.interval !== all[i - 1].interval || p.interval !== all[i + 1].interval ||
    p.volume !== all[i - 1].volume || p.volume !== all[i + 1].volume);
}
