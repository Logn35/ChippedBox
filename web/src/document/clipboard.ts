// MIT. Same-origin tab clipboards. Storage is optional; each clipboard also owns a detached in-memory copy.
import {Config, type Note, type NotePin} from "../model";

export function clipboard<T>(name: string, valid: (value: unknown) => value is T) {
    let memory: string | null = null, storageFailed = false;
    const key = "chippedbox.clipboard." + name;
    return {
        write(data: T): void {
            memory = JSON.stringify({version: 1, data});
            try { localStorage.setItem(key, memory); storageFailed = false; } catch { storageFailed = true; }
        },
        read(): T | null {
            let text = memory;
            try { if (!storageFailed) text = localStorage.getItem(key); } catch { /* use memory */ }
            try {
                const value = JSON.parse(text ?? "null");
                if (value?.version !== 1 || !valid(value.data)) return null;
                memory = text;
                return value.data;
            } catch { return null; }
        },
    };
}

type Obj = Record<string, any>;
const object = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const integer = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const list = (v: unknown, max: number): v is any[] => Array.isArray(v) && v.length <= max;
const durationMax = Config.beatsPerBarMax * 24;
export const validPins = (v: unknown): v is NotePin[] => list(v, durationMax + 1) && v.length >= 2 && v.every((p, i) =>
    object(p) && integer(p.time, 0, durationMax) && integer(p.interval, -Config.maxPitch, Config.maxPitch) && integer(p.volume, 0, 15)
    && (i === 0 ? p.time === 0 : p.time > v[i - 1].time));
function validNote(v: unknown): v is Note {
    return object(v) && integer(v.start, 0, durationMax - 1) && integer(v.end, v.start + 1, durationMax)
        && list(v.pitches, 4) && v.pitches.length > 0 && v.pitches.every(p => integer(p, 0, Config.maxPitch))
        && validPins(v.pins) && v.pins[v.pins.length - 1].time === v.end - v.start
        && (v.instrument === undefined || integer(v.instrument, 0, Config.instrumentsPerChannelMax - 1))
        && (v.continuesLastPattern === undefined || typeof v.continuesLastPattern === "boolean");
}
export interface PatternCopy { notes: Note[]; instruments?: number[]; beatsPerBar: number; partsPerBeat: number; drums: boolean; partDuration?: number; channels?: {bars: number[]; patterns: Record<string, PatternCopy>}[] }
function validPatternContent(v: unknown): v is PatternCopy {
    return object(v) && integer(v.beatsPerBar, 1, Config.beatsPerBarMax) && integer(v.partsPerBeat, 1, 24) && typeof v.drums === "boolean"
        && list(v.notes, durationMax * 4) && v.notes.every(validNote)
        && v.notes.every((n, i) => n.end <= v.beatsPerBar * v.partsPerBeat && (i === 0 || n.start >= v.notes[i - 1].end))
        && (v.partDuration === undefined || integer(v.partDuration, 1, durationMax))
        && (v.instruments === undefined || (list(v.instruments, 4) && v.instruments.every(i => integer(i, 0, Config.instrumentsPerChannelMax - 1))));
}
function validPattern(v: unknown): v is PatternCopy {
    return validPatternContent(v) && (v.channels === undefined || (
        list(v.channels, Config.pitchChannelCountMax + Config.drumChannelCountMax) && v.channels.length > 0
        && v.channels.every(c => object(c) && list(c.bars, Config.barCountMax) && c.bars.length > 0
            && object(c.patterns) && Object.keys(c.patterns).length <= Config.patternsPerChannelMax
            && c.bars.every(n => integer(n, 0, Config.patternsPerChannelMax) && (n === 0 || validPatternContent(c.patterns[n]))))));
}
export interface NumberCopy { channels: {bars: number[]}[] }
function validNumbers(v: unknown): v is NumberCopy {
    return object(v) && list(v.channels, Config.pitchChannelCountMax + Config.drumChannelCountMax) && v.channels.length > 0
        && v.channels.every(c => object(c) && list(c.bars, Config.barCountMax) && c.bars.length > 0 && c.bars.every(n => integer(n, 0, Config.patternsPerChannelMax)));
}
export const patternClipboard = clipboard("pattern", validPattern);
const numbers = clipboard("numbers", validNumbers);
export const numberClipboard = {
    write: numbers.write,
    read(): NumberCopy | null {
        const own = numbers.read();
        if (own) return own;
        // BeepBox's numbers need no model conversion. Never write its shared key.
        try { const foreign: unknown = JSON.parse(localStorage.getItem("selectionCopy") ?? "null"); return validNumbers(foreign) ? foreign : null; } catch { return null; }
    },
};
export const instrumentClipboard = clipboard("instrument", (v): v is Record<string, unknown> => object(v) && typeof v.type === "string" && object(v.chippedbox) && typeof v.isDrum === "boolean");
export interface PinCopy {pins: NotePin[]; drums: boolean; partsPerBeat: number}
export const pinClipboard = clipboard("pins", (v): v is PinCopy => object(v) && validPins(v.pins) && typeof v.drums === "boolean" && v.partsPerBeat === 24);
