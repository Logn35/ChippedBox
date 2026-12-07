// Detach patterns that also play outside a track selection, before editing the selection.
import {Config, Pattern} from "../model";
import {Change} from "./Change";
import type {SongDocument} from "./SongDocument";

export interface BarRect {barStart: number; barEnd: number; channelStart: number; channelEnd: number}

/** The track box selection when it covers more than one box, otherwise null. */
export function boxSelection(doc: SongDocument): BarRect | null {
    const s = doc.instrumentSelection?.();
    return s && (s.barStart !== s.barEnd || s.channelStart !== s.channelEnd) ? s : null;
}

/**
 * Gives the selection its own copy of every non-empty pattern that is also used outside it.
 * All slots are planned first: when any channel runs out, this throws before changing the song.
 */
export class ChangeIsolateSelectedPatterns extends Change {
    constructor(doc: SongDocument, selection: BarRect, fullMessage: string, includes: (channel: number) => boolean = () => true) {
        super();
        const song = doc.song, limit = Config.patternsPerChannelMax;
        const plan: {channel: number; shared: number[]; free: number[]}[] = [];
        let patternCount = song.patternsPerChannel;
        for (let ci = selection.channelStart; ci <= selection.channelEnd; ci++) {
            if (!includes(ci)) continue;
            const channel = song.channels[ci];
            const shared = [...new Set(channel.bars.slice(selection.barStart, selection.barEnd + 1))].filter(id =>
                id !== 0 && channel.patterns[id - 1].notes.length > 0 &&
                channel.bars.some((value, bar) => value === id && (bar < selection.barStart || bar > selection.barEnd)));
            if (!shared.length) continue;
            const free: number[] = [];
            for (let id = 1; id <= song.patternsPerChannel; id++) {
                if (!channel.bars.includes(id) && channel.patterns[id - 1].notes.length === 0) free.push(id);
            }
            patternCount = Math.max(patternCount, song.patternsPerChannel + shared.length - free.length);
            plan.push({channel: ci, shared, free});
        }
        if (patternCount > limit) throw Error(fullMessage);
        if (!plan.length) return;

        const firstNew = song.patternsPerChannel + 1;
        while (song.patternsPerChannel < patternCount) {
            song.patternsPerChannel++;
            for (const channel of song.channels) channel.patterns.push(new Pattern());
        }
        for (const {channel: ci, shared, free} of plan) {
            const channel = song.channels[ci];
            for (let id = firstNew; id <= patternCount; id++) free.push(id);
            shared.forEach((id, index) => {
                const source = channel.patterns[id - 1], slot = free[index], copy = channel.patterns[slot - 1];
                copy.instruments = source.instruments.slice();
                copy.notes = structuredClone(source.notes);
                for (let bar = selection.barStart; bar <= selection.barEnd; bar++) {
                    if (channel.bars[bar] === id) channel.bars[bar] = slot;
                }
            });
        }
        this._didSomething();
        doc.notifier.changed();
    }
}
