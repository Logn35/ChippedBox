// MIT. Chord -> arpeggio instrument helper (VRC6 parity plan, V3).
// A distinct editor operation: each selected chord becomes one base-pitch note whose
// per-note instrument is a clone of the chord's instrument with a looping Arpeggio
// sequence (ascending intervals, one 1/60 s frame per pitch). One atomic change.
import {Change} from "./Change";
import {ChangeInstrumentMode} from "./instrumentModes";
import type {SongDocument} from "./SongDocument";
import {Config, Instrument, Pattern} from "../model";
import type {Note} from "../model";
import {deviceRegistry} from "../model/devices";
import type {Modulator} from "../model/devices";
import {defaultModClock} from "./modulators";
import {channelDisplayName} from "../model/channel-names";

const ARPEGGIO_TARGET = 7, RANGE = 48, STEPS = 64;
export type ChordSelection = {barStart: number; barEnd: number; channelStart: number; channelEnd: number};
export interface ChordPlan {
    /** Chords that would be converted given the chosen replace policy. */
    chords: number;
    /** Distinct new/reused instruments the conversion needs (per channel, summed). */
    instruments: number;
    /** Chords whose instrument already has an arpeggio (replaced or left, per policy). */
    conflicts: number;
    /** Chords on instruments with no Arpeggio lane (left unchanged). */
    unsupported: number;
    /** Set when the operation cannot run; nothing is changed. */
    error?: string;
}
interface Item {channel: number; note: Note; source: number; intervals: number[]; key: string; existing: boolean}

export function chordSelection(doc: SongDocument): ChordSelection {
    return doc.instrumentSelection?.() ?? {barStart: doc.bar, barEnd: doc.bar, channelStart: doc.channel, channelEnd: doc.channel};
}
const hostsArpeggio = (ins: Instrument) => {
    const device = deviceRegistry.devices.find(d => d.key === ins.state.device);
    return !!device && !!deviceRegistry.mod_targets.find(t => t.key === ARPEGGIO_TARGET)?.devices.includes(device.id);
};
const modulators = (ins: Instrument) => (ins.state.params.modulators as Modulator[] | undefined) ?? [];
const hasArpeggio = (ins: Instrument) => modulators(ins).some(m => m.target === ARPEGGIO_TARGET && (m.values.length > 1 || m.values.some(v => v !== 0)));

/** Pure analysis of the selection; replace=false leaves chords on arpeggio instruments unchanged. */
export function planChordArpeggio(doc: SongDocument, replace: boolean, selection = chordSelection(doc)): ChordPlan & {items: Item[]} {
    const song = doc.song, plan: ChordPlan & {items: Item[]} = {chords: 0, instruments: 0, conflicts: 0, unsupported: 0, items: []};
    const seen = new Set<Pattern>(), perChannel = new Map<number, Set<string>>();
    for (let ci = selection.channelStart; ci <= selection.channelEnd; ci++) {
        if (song.getChannelIsDrum(ci)) continue;
        const channel = song.channels[ci];
        for (let bar = selection.barStart; bar <= selection.barEnd; bar++) {
            const pattern = song.getPattern(ci, bar);
            if (!pattern || seen.has(pattern)) continue;
            seen.add(pattern);
            for (const note of pattern.notes) {
                if (note.pitches.length < 2) continue;
                const pitches = [...new Set(note.pitches)].sort((a, b) => a - b);
                if (pitches.length < 2) continue;
                const source = Math.max(0, Math.min(song.instrumentMode === 4 ? note.instrument ?? 0 : pattern.instruments[0] ?? 0, channel.instruments.length - 1));
                const ins = channel.instruments[source], intervals = pitches.map(p => p - pitches[0]);
                if (!hostsArpeggio(ins)) {plan.unsupported++; continue;}
                if (intervals.length > STEPS) return {...plan, error: `A chord of ${intervals.length} pitches exceeds the ${STEPS}-step arpeggio limit.`};
                if (intervals.at(-1)! > RANGE) return {...plan, error: `A chord spans ${intervals.at(-1)} semitones; the arpeggio range is ${RANGE}.`};
                const existing = hasArpeggio(ins);
                if (existing) plan.conflicts++;
                if (existing && !replace) continue;
                const key = source + "|" + intervals.join(",");
                plan.items.push({channel: ci, note, source, intervals, key, existing});
                plan.chords++;
                (perChannel.get(ci) ?? perChannel.set(ci, new Set()).get(ci)!).add(key);
            }
        }
    }
    if (plan.items.length && (song.layeredInstruments)) return {...plan, error: "Chords convert to per-note instruments; switch to single, per-pattern or per-note instrument mode first."};
    for (const [ci, keys] of perChannel) {
        const room = 10 - song.channels[ci].instruments.length;
        if (keys.size > room) return {...plan, error: `${channelDisplayName(song, ci)} would need ${keys.size} new instruments but has room for ${Math.max(0, room)} (limit 10).`};
    }
    plan.instruments = [...perChannel.values()].reduce((n, k) => n + k.size, 0);
    return plan;
}

export class ChangeChordsToArpeggio extends Change {
    constructor(doc: SongDocument, replaceExisting = false) {
        super();
        const selection = chordSelection(doc), plan = planChordArpeggio(doc, replaceExisting, selection);
        if (plan.error || !plan.items.length) return;
        const song = doc.song;
        if (song.instrumentMode !== 4 && !new ChangeInstrumentMode(doc, 4).isNoop()) this._didSomething();
        // Patterns shared with bars outside a box selection are cloned first (like Shift+I).
        const boxed = selection.barStart !== selection.barEnd || selection.channelStart !== selection.channelEnd;
        for (let ci = selection.channelStart; ci <= selection.channelEnd; ci++) {
            const channel = song.channels[ci], seen = new Map<number, number>();
            for (let bar = selection.barStart; bar <= selection.barEnd; bar++) {
                let num = channel.bars[bar];
                if (!num) continue;
                if (seen.has(num)) {channel.bars[bar] = seen.get(num)!; continue;}
                const original = num;
                if (boxed && channel.bars.some((n, b) => n === num && (b < selection.barStart || b > selection.barEnd)) && plan.items.some(i => i.channel === ci && channel.patterns[num - 1].notes.includes(i.note))) {
                    let free = channel.patterns.findIndex((_, i) => !channel.bars.includes(i + 1));
                    if (free < 0 && song.patternsPerChannel < Config.patternsPerChannelMax) {free = song.patternsPerChannel++; for (const c of song.channels) c.patterns.push(new Pattern());}
                    if (free >= 0) {
                        const clone = new Pattern();
                        clone.notes = channel.patterns[num - 1].cloneNotes(); clone.instruments = channel.patterns[num - 1].instruments.slice();
                        const map = new Map<Note, Note>(); channel.patterns[num - 1].notes.forEach((n, i) => map.set(n, clone.notes[i]));
                        for (const item of plan.items) if (item.channel === ci && map.has(item.note)) item.note = map.get(item.note)!;
                        channel.patterns[free] = clone; channel.bars[bar] = num = free + 1;
                    }
                }
                seen.set(original, num);
            }
        }
        const slots = new Map<string, number>();
        for (const item of plan.items) {
            const channel = song.channels[item.channel], slotKey = item.channel + "#" + item.key;
            let slot = slots.get(slotKey);
            if (slot === undefined) {
                const source = channel.instruments[item.source], ins = new Instrument();
                ins.copy(source);
                const mods = modulators(ins).filter(m => m.target !== ARPEGGIO_TARGET);
                mods.push({target: ARPEGGIO_TARGET, clock: defaultModClock(), values: item.intervals.slice(), loop: 0});
                ins.setParam("modulators", mods);
                const same = channel.instruments.findIndex(o => JSON.stringify([o.state, o.volume, o.pan, o.muted]) === JSON.stringify([ins.state, ins.volume, ins.pan, ins.muted]));
                if (same >= 0) slot = same; else {slot = channel.instruments.length; channel.instruments.push(ins);}
                slots.set(slotKey, slot);
            }
            item.note.pitches = [item.note.pitches.reduce((a, b) => Math.min(a, b))];
            item.note.instrument = slot;
        }
        song.instrumentsPerChannel = Math.max(...song.channels.map(c => c.instruments.length));
        doc.notifier.changed(); this._didSomething();
    }
}
