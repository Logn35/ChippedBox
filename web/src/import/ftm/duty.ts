// SPDX-License-Identifier: MIT
// Duty (or noise mode) writes during a held 2A03 note: the note is cut at each change, and the
// follow-on pieces play instrument variants with that duty sequence and the "continue"
// transition. Such a note neither retriggers nor restarts its sequences, so only the duty changes.
import { Config, Instrument } from "../../model";
import type { Modulator } from "../../model/devices";
import type { Held } from "./convert";
import type { Origin } from "./bends";

/**
 * The instrument slot of a piece of a note on base slot `slot`, playing duty `duty`.
 * `follow` marks a piece after the note's first one.
 */
export type ResolveSlot = (slot: number, duty: number | undefined, follow: boolean) => number;

/** Part positions where a held note changes duty; the last write within a part wins. */
export function dutySegments(n: Held, part: (tick: number) => number) {
    const segments: {part: number; duty: number}[] = [];
    for (const write of n.dutyChanges!) {
        const at = Math.max(n.start, part(write.tick));
        if (at >= n.end) continue;
        if (segments.length && segments[segments.length - 1].part === at) segments.pop();
        const current = segments.length ? segments[segments.length - 1].duty : n.duty;
        if (write.duty !== current) segments.push({part: at, duty: write.duty});
    }
    return segments.length ? segments : undefined;
}

/**
 * Adds the variants the segments of `notes` need in bars of `size` parts, and drops instruments
 * nothing plays any more.
 */
export function dutyVariants(c: number, notes: Held[], instruments: Instrument[], origins: Origin[], us: number, size: number) {
    const target = c === 3 ? 8 : 1;
    const all = instruments.slice(), allOrigins = origins.slice(), slots = new Map<string, number>(), used = new Set<number>();
    for (const n of notes) {
        const base = n.slot!;
        if (!n.segments || n.segments[0].part > n.start) used.add(base);
        const pieces = (n.segments ?? []).flatMap(({part, duty}, i) => {
            const end = n.segments![i + 1]?.part ?? n.end, first = part === n.start;
            // Cut again at a bar line, a first segment also has a follow-on piece.
            const follows = !first || Math.floor(part / size) !== Math.floor((end - 1) / size);
            return [...(first ? [{duty, follow: false}] : []), ...(follows ? [{duty, follow: true}] : [])];
        });
        for (const {duty, follow} of pieces) {
            const key = base + "/" + duty + "/" + follow;
            let slot = slots.get(key);
            if (slot === undefined) {
                const ins = new Instrument();
                ins.state = structuredClone(all[base].state);
                const mods = (ins.state.params.modulators as Modulator[]).filter(x => x.target !== target)
                    .concat([{target, clock: {us}, values: [duty]}]).sort((a, b) => a.target - b.target);
                ins.setParam("modulators", mods);
                if (follow) ins.setParam("transition", Config.transitionNames.indexOf("continue"));
                const state = JSON.stringify(ins.state);
                slot = all.findIndex(x => JSON.stringify(x.state) === state);
                if (slot < 0) {
                    slot = all.push(ins) - 1;
                    allOrigins.push({ft: origins[base].ft, state: structuredClone(ins.state), variant: mods});
                }
                slots.set(key, slot);
            }
            used.add(slot);
        }
    }
    const kept = all.flatMap((_, slot) => used.has(slot) || all.length === 1 ? [slot] : []);
    const resolve: ResolveSlot = (slot, duty, follow) => kept.indexOf(duty === undefined ? slot : slots.get(slot + "/" + duty + "/" + follow)!);
    return {instruments: kept.map(i => all[i]), origins: kept.map(i => allOrigins[i]), notes, resolve};
}
