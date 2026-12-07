// MIT. Pasting into a note-time interval, or pasting a copied interval: the source repeats to fill the target.
import {Config, Pattern, type Note} from "../model";
import {Change} from "./Change";
import type {PatternCopy} from "./clipboard";
import type {BarRect} from "./isolate-selection";
import {clearNotes, pasteIntoInterval, type NoteInterval} from "./note-selection";
import type {SongDocument} from "./SongDocument";

type Convert = (content: PatternCopy, channel: number) => Note[];

/**
 * Pastes into `interval` of every box of `rect`, keeping what lies outside it. With more than one box,
 * patterns also used outside the rectangle are copied first. When any channel has no pattern left,
 * the song stays unchanged.
 */
export class ChangePasteNoteInterval extends Change {
    constructor(doc: SongDocument, copy: PatternCopy, rect: BarRect, interval: NoteInterval, convert: Convert) {
        super();
        const song = doc.song, limit = Config.patternsPerChannelMax;
        const copies = copy.channels ?? [{bars: [1], patterns: {1: copy} as Record<string, PatternCopy>}];
        const boxed = rect.barStart !== rect.barEnd || rect.channelStart !== rect.channelEnd;
        // Older clipboards may count parts on a coarser grid.
        const scale = song.partsPerBeat / copy.partsPerBeat;
        const duration = Math.round((copy.partDuration ?? copy.beatsPerBar * copy.partsPerBeat) * scale);

        const writes: {channel: number; id: number; notes: Note[]; instruments: number[]}[] = [];
        const bars: {channel: number; bar: number; id: number}[] = [];
        for (let ci = rect.channelStart; ci <= rect.channelEnd; ci++) {
            const channel = song.channels[ci], source = copies[(ci - rect.channelStart) % copies.length];
            const outside = new Set(boxed ? channel.bars.filter((n, b) => n && (b < rect.barStart || b > rect.barEnd)) : []);
            const unused = Array.from({length: song.patternsPerChannel}, (_, i) => i + 1).filter(id => !channel.bars.includes(id));
            const free = [
                ...unused.filter(id => !channel.patterns[id - 1].notes.length),
                ...Array.from({length: limit - song.patternsPerChannel}, (_, i) => song.patternsPerChannel + i + 1),
                ...unused.filter(id => channel.patterns[id - 1].notes.length),
            ];
            // One result per (current pattern, copied pattern) pair, so repeats stay repeats.
            const assigned = new Map<string, number>(), edited = new Set<number>();
            for (let b = rect.barStart; b <= rect.barEnd; b++) {
                const from = source.bars[(b - rect.barStart) % source.bars.length], current = channel.bars[b];
                const content = from ? source.patterns[from] : undefined;
                if (!current && !content?.notes.length) continue;
                const key = current + "," + from;
                let id = assigned.get(key);
                if (id === undefined) {
                    if (current && !outside.has(current) && !edited.has(current)) {
                        id = current;
                        edited.add(current);
                    } else id = free.shift();
                    if (id === undefined) return;
                    assigned.set(key, id);
                    const old = current ? channel.patterns[current - 1] : null;
                    const base = old ? old.notes : [];
                    let instruments = (old?.instruments ?? content?.instruments ?? [0])
                        .filter(i => i < channel.instruments.length).slice(0, song.layeredInstruments && song.patternInstruments ? 4 : 1);
                    if (!instruments.length) instruments = [0];
                    const notes = content
                        ? pasteIntoInterval(base, convert(content, ci).map(n => ({...n,
                            start: Math.round(n.start * scale), end: Math.round(n.end * scale),
                            pins: n.pins.map(p => ({...p, time: Math.round(p.time * scale)})),
                            ...(song.instrumentMode === 4 ? {instrument: Math.max(0, Math.min(n.instrument ?? doc.getCurrentInstrument(), channel.instruments.length - 1))} : {}),
                        })), duration, interval)
                        : clearNotes(base, interval);
                    writes.push({channel: ci, id, notes: structuredClone(notes), instruments});
                }
                bars.push({channel: ci, bar: b, id});
            }
        }

        const before = song.toBase64String();
        const count = Math.max(song.patternsPerChannel, ...writes.map(w => w.id));
        while (song.patternsPerChannel < count) {
            song.patternsPerChannel++;
            for (const channel of song.channels) channel.patterns.push(new Pattern());
        }
        for (const {channel, id, notes, instruments} of writes) {
            const pattern = song.channels[channel].patterns[id - 1];
            pattern.notes = notes;
            pattern.instruments = instruments;
        }
        for (const {channel, bar, id} of bars) song.channels[channel].bars[bar] = id;
        if (song.toBase64String() !== before) {
            this._didSomething();
            doc.notifier.changed();
        }
    }
}
