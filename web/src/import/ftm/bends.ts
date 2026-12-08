// SPDX-License-Identifier: MIT
// Held-note pitch movement (4xy vibrato, Pxx changes) that whole-semitone note pins cannot hold:
// instrument variants carry it exactly, in timer units, on the native period lanes (targets 9/10).
// Variants only take instrument slots that the module's own sounds leave free.
import { Instrument, Config, type Note } from "../../model";
import type { Modulator } from "../../model/devices";
import type { Held } from "./convert";
import { periodLanes } from "./writes";

/** `fx`: effect timer offset per engine frame. `pinned`: pins rounded to semitones, for wide moves. */
export interface Bend { fx: number[]; period: number; pinned?: {note: Note; errors: number[]} }
export interface Origin { ft: number; state: Instrument["state"]; variant: unknown }

/** Pitch differences under this are treated as unheard. */
const UNHEARD_CENTS = 5;
/** Beyond this the movement is reported as lost. */
export const LOST_CENTS = 12.5;
/** Cent-frames a variant must recover to be worth its link bytes (2 frames at 10 cents). */
const MIN_GAIN = 10;

export const cost = (errors: number[]) => errors.reduce((sum, e) => sum + Math.max(0, e - UNHEARD_CENTS), 0);
const worst = (errors: number[]) => errors.reduce((a, b) => Math.max(a, b), 0);
export const cents = (period: number, offset: number, other = 0) => Math.abs(1200 * Math.log2((period + 1 + offset) / (period + 1 + other)));

/** The summed timer offset the engine's period lanes produce on each frame of a held note. */
function laneOffsets(mods: Modulator[], frames: number) {
    const lanes = mods.filter(x => x.target === 9 || x.target === 10), out: number[] = [];
    let sum = 0;
    for (let age = 0; age < frames; age++) {
        for (const {target, values, loop, release} of lanes) {
            let step = age;
            if (release !== undefined && step > release) step = loop !== undefined && loop <= release ? loop + (step - loop) % (release - loop + 1) : release;
            else if (loop !== undefined && step >= values.length) step = loop + (step - loop) % (values.length - loop);
            if (step < values.length) sum += values[step] * (target === 10 ? 16 : 1);
        }
        out.push(sum);
    }
    return out;
}
const modulators = (ins: Instrument) => ins.state.params.modulators as Modulator[];

/**
 * Chooses up to `limit` variants for one channel, most audible movement first. Returns new note and
 * instrument lists; the inputs are not changed.
 */
export function pitchLanes(notes: Held[], instruments: Instrument[], origins: Origin[], us: number, limit: number) {
    const items = notes.flatMap((n, index) => {
        if (!n.bend || n.substituted) return [];
        const {fx, period, pinned} = n.bend, base = n.slot!;
        const lanes = laneOffsets(modulators(instruments[base]), fx.length), target = fx.map((v, i) => v + lanes[i]);
        const plain = target.map((v, i) => cents(period, v, lanes[i]));
        const usePins = !!pinned && cost(pinned.errors) < cost(plain);
        const errors = usePins ? pinned!.errors : plain;
        return [{index, base, target, period, errors, cost: cost(errors), slot: base, pinned: usePins}];
    });
    const candidates = new Map<string, {base: number; mods: Modulator[]}>();
    for (const item of items) if (item.cost > 0) {
        const mods = modulators(instruments[item.base]).filter(x => x.target !== 9 && x.target !== 10)
            .concat(periodLanes(item.target, us)).sort((a, b) => a.target - b.target);
        candidates.set(item.base + JSON.stringify(mods), {base: item.base, mods});
    }
    const used = instruments.map((_, slot) => notes.filter(n => n.slot === slot).length);
    const variants: {base: number; ins: Instrument; mods: Modulator[]}[] = [];
    const trials = [...candidates.values()].map(candidate => {
        const ins = new Instrument(); ins.state = structuredClone(instruments[candidate.base].state);
        ins.setParam("modulators", candidate.mods);
        const mods = modulators(ins);
        const results = items.filter(item => item.base === candidate.base).map(item => {
            const lanes = laneOffsets(mods, item.target.length);
            const errors = item.target.map((v, i) => cents(item.period, v, lanes[i]));
            return {item, errors, cost: cost(errors)};
        });
        return {base: candidate.base, ins, mods, results};
    });
    while (variants.length < limit) {
        const ranked = trials.map(trial => ({trial, gain: trial.results.reduce((sum, r) => sum + Math.max(0, r.item.cost - r.cost), 0)}))
            .filter(r => r.gain >= MIN_GAIN).sort((a, b) => b.gain - a.gain);
        // The best variant that still leaves every sounding instrument inside the slot limit.
        const next = ranked.find(({trial}) => {
            const after = used.slice(); after.push(0);
            for (const r of trial.results) if (r.cost < r.item.cost) { after[r.item.slot]--; after[after.length - 1]++; }
            return after.filter(count => count > 0).length <= Config.instrumentsPerChannelMax;
        });
        if (!next) break;
        const slot = used.length; used.push(0);
        for (const r of next.trial.results) if (r.cost < r.item.cost) {
            used[r.item.slot]--; used[slot]++;
            Object.assign(r.item, {slot, errors: r.errors, cost: r.cost, pinned: false});
        }
        variants.push(next.trial);
        trials.splice(trials.indexOf(next.trial), 1);
    }
    // Drop sounds whose every note moved to a variant.
    const all = instruments.concat(variants.map(v => v.ins));
    const allOrigins = origins.concat(variants.map(v => ({ft: origins[v.base].ft, state: structuredClone(v.ins.state), variant: v.mods})));
    const kept = all.flatMap((_, slot) => used[slot] > 0 || all.length === 1 ? [slot] : []);
    const slots = notes.map(n => n.slot!), pinned = new Set<number>();
    for (const item of items) { slots[item.index] = item.slot; if (item.pinned) pinned.add(item.index); }
    return {
        notes: notes.map((n, i): Held => {
            const slot = kept.indexOf(slots[i]), note = pinned.has(i) ? n.bend!.pinned!.note : n.mapped!;
            return {...n, slot, mapped: {...note, instrument: slot}, bend: undefined};
        }),
        instruments: kept.map(slot => all[slot]),
        origins: kept.map(slot => allOrigins[slot]),
        variants: variants.length,
        lost: items.filter(item => worst(item.errors) > LOST_CENTS).map(item => notes[item.index]),
    };
}
