// MIT. The piano roll's note-time interval and the note edits limited to it (behaviour as BeepBox).
// Helpers never modify the notes they are given; ChangePatternNotes swaps the result in.
import type {Note, Pattern} from "../model";
import {UndoableChange} from "./Change";
import {fragment} from "./move-notes-sideways";
import type {SongDocument} from "./SongDocument";

/** Parts within a bar (24 per beat), start inclusive, end exclusive. Covers every pitch. */
export interface NoteInterval {start: number; end: number}

/** The selected interval, clipped to the current bar length, or null. */
export function activeNoteSelection(doc: SongDocument): NoteInterval | null {
    const selection = doc.noteSelection;
    if (!selection) return null;
    const length = doc.song.beatsPerBar * doc.song.partsPerBeat;
    const start = Math.max(0, Math.min(length, selection.start)), end = Math.max(0, Math.min(length, selection.end));
    return start < end ? {start, end} : null;
}

export const overlaps = (note: Note, interval: NoteInterval): boolean => note.end > interval.start && note.start < interval.end;

/** A copy of the part of `note`, placed at `shiftedStart`, that lies within [start, end). */
export function notePiece(note: Note, shiftedStart: number, start: number, end: number, continues: boolean): Note {
    const piece = fragment(note, shiftedStart, start, end);
    if (continues && start === 0) piece.continuesLastPattern = true; else delete piece.continuesLastPattern;
    return piece;
}

const unmoved = (note: Note, start: number, end: number): Note => notePiece(note, note.start, start, end, !!note.continuesLastPattern);

/** Cuts notes that cross an edge of the interval. Returns `notes` itself when nothing crosses. */
export function splitNotes(notes: Note[], interval: NoteInterval): Note[] {
    let result = notes;
    for (const cut of [interval.start, interval.end]) {
        if (!result.some(n => n.start < cut && n.end > cut)) continue;
        result = result.flatMap(n => n.start < cut && n.end > cut ? [unmoved(n, n.start, cut), unmoved(n, cut, n.end)] : [n]);
    }
    return result;
}

/** Removes everything within the interval; notes crossing an edge keep what lies outside. */
export function clearNotes(notes: Note[], interval: NoteInterval): Note[] {
    if (!notes.some(n => overlaps(n, interval))) return notes;
    return notes.flatMap(n => {
        if (!overlaps(n, interval)) return [n];
        const kept: Note[] = [];
        if (n.start < interval.start) kept.push(unmoved(n, n.start, interval.start));
        if (n.end > interval.end) kept.push(unmoved(n, interval.end, n.end));
        return kept;
    });
}

/** The interval's contents, cropped and re-timed to start at zero. */
export function cropNotes(notes: Note[], interval: NoteInterval): Note[] {
    return notes.filter(n => overlaps(n, interval)).map(n => {
        const shifted = n.start - interval.start;
        return notePiece(n, shifted, Math.max(0, shifted), Math.min(interval.end, n.end) - interval.start,
            interval.start === 0 && !!n.continuesLastPattern);
    });
}

const byStart = (a: Note, b: Note) => a.start - b.start;

/** Replaces the interval with `source`, repeated every `duration` parts and cut off at the interval's end. */
export function pasteIntoInterval(notes: Note[], source: Note[], duration: number, interval: NoteInterval): Note[] {
    const result = clearNotes(notes, interval).slice();
    for (let base = interval.start; duration > 0 && base < interval.end; base += duration) {
        const limit = Math.min(base + duration, interval.end);
        for (const n of source) {
            const start = base + n.start, end = Math.min(base + n.end, limit);
            if (end > start) result.push(notePiece(n, start, start, end, !!n.continuesLastPattern));
        }
    }
    return result.sort(byStart);
}

/**
 * Drags the interval's contents by `parts` in time, overwriting the destination and clipping at the bar.
 * `transpose` receives each moved copy. A null selection means everything was dragged off the bar.
 */
export function moveInterval(notes: Note[], interval: NoteInterval, parts: number, barLength: number,
    transpose?: (note: Note) => void): {notes: Note[]; selection: NoteInterval | null} {
    if (!parts && !transpose) return {notes, selection: interval};
    const split = splitNotes(notes, interval);
    const dragged = split.filter(n => overlaps(n, interval));
    let rest = split.filter(n => !overlaps(n, interval));
    const clamp = (part: number) => Math.max(0, Math.min(barLength, part));
    const target = {start: clamp(interval.start + parts), end: clamp(interval.end + parts)};
    const kept = target.start < target.end;
    if (kept) rest = clearNotes(rest, target);
    const moved: Note[] = [];
    for (const n of dragged) {
        const shifted = n.start + parts, start = Math.max(shifted, target.start), end = Math.min(n.end + parts, target.end);
        if (end <= start) continue;
        const note = notePiece(n, shifted, start, end, !parts && !!n.continuesLastPattern);
        transpose?.(note);
        moved.push(note);
    }
    return {notes: [...rest, ...moved].sort(byStart), selection: kept ? target : null};
}

/** Swaps a pattern's note list, undoably (drag previews take it back again). */
export class ChangePatternNotes extends UndoableChange {
    private readonly _before: Note[];
    constructor(private readonly _doc: SongDocument, private readonly _pattern: Pattern, private readonly _after: Note[]) {
        super(false);
        this._before = _pattern.notes;
        if (_after === this._before || JSON.stringify(_after) === JSON.stringify(this._before)) return;
        this._didSomething();
        this._doForwards();
    }
    protected _doForwards(): void { this._pattern.notes = this._after; this._doc.notifier.changed(); }
    protected _doBackwards(): void { this._pattern.notes = this._before; this._doc.notifier.changed(); }
}
