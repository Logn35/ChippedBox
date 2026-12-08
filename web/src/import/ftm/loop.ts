// SPDX-License-Identifier: MIT
// ChippedBox loops whole bars. The song after the loop point repeats with the loop's period, so
// the loop point can move forward to a bar line (and the loop can be repeated until it is whole
// bars) without changing a sample of what is heard.
import type { timeline } from "./timeline";

export interface LoopRows { start: number; length: number; rowsPerBeat: number; ticksPerRow: number }
export interface LoopAttempt { beatsPerBar: number; rowsPerBeat: number; unroll: {extend: number; shift: number} }

/** Appends `extend` rows of the loop to a timeline. */
export function unroll(tl: ReturnType<typeof timeline>, loopRow: number, extend: number): ReturnType<typeof timeline> {
    const rows = tl.rows.slice(), length = tl.rows.length - loopRow;
    let ticks = tl.ticks;
    for (let i = 0; i < extend; i++) {
        const row = tl.rows[loopRow + i % length];
        rows.push({...row, tick: ticks});
        ticks += row.ticks;
    }
    return {...tl, rows, ticks, seconds: tl.seconds * ticks / tl.ticks};
}

const MUSICAL = [4, 8, 3, 6, 12, 16, 2, 5, 7, 10, 1, 9, 11, 13, 14, 15];

/** Grids to try, best first: whole beats per bar, then odd bar lengths that divide the loop. */
export function* loopAttempts(loop: LoopRows): Generator<LoopAttempt> {
    const at = (rows: number, repeats: number, beatsPerBar: number): LoopAttempt => {
        const shift = (rows - loop.start % rows) % rows;
        return {beatsPerBar, rowsPerBeat: rows / beatsPerBar, unroll: {shift, extend: shift + (repeats - 1) * loop.length}};
    };
    for (let repeats = 1; repeats <= 4; repeats++) for (const beats of MUSICAL) {
        const rows = beats * loop.rowsPerBeat;
        if (Number.isInteger(rows) && repeats * loop.length % rows === 0) yield at(rows, repeats, beats);
    }
    // A loop of an odd number of beats: the shortest bar that divides it and, even with every
    // bar different, stays within 64 patterns. Beats of at most 24 ticks keep one-tick steps.
    for (let repeats = 1; repeats <= 4; repeats++) for (let rows = 1; rows <= repeats * loop.length; rows++) {
        if (repeats * loop.length % rows || (loop.start + rows + repeats * loop.length) / rows > 64) continue;
        const beats = Math.max(1, Math.min(16, Math.ceil(rows * loop.ticksPerRow / 24)));
        yield at(rows, repeats, beats);
        break;
    }
}
