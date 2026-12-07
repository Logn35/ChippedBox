// SPDX-License-Identifier: MIT
// Clean-room port of tools/ftm/common.cjs.
import type { FtmModule, Row } from "./types";
export interface TimelineRow { frame: number; row: number; cells: (Row | undefined)[]; speed: number; tempo: number; tick: number; ticks: number }
function pattern(m: FtmModule, t: number, c: number, i: number) {
  return m.patterns.find((p) => p.track === t && p.channel === c && p.index === i);
}
export function timeline(m: FtmModule, ti = 0, firstTraversal = m.params.expansion === 1) {
  const t = m.tracks[ti];
  if (!t || t.rowsPerPattern < 1) throw Error("Invalid track timeline.");
  const rate = m.params.engineRate, out: TimelineRow[] = [], seen = /* @__PURE__ */ new Set();
  let frame = 0, row = 0, speed = t.speed, tempo = t.tempo, acc = 0, ticks = 0, groovePos = 0, stop = "end";
  while (frame < t.frames.length && out.length < 1e5) {
    const grooveLength = m.grooves.find(g => g.index === speed)?.values.length || 1;
    // A VRC6 import represents the first traversal, retaining Bxx itself.
    // The tempo accumulator may take many loops to repeat exactly.
    const key = (firstTraversal ? [frame, row] : [frame, row, speed, tempo, groovePos % grooveLength, acc]).join("/");
    if (seen.has(key)) {
      stop = "loop";
      break;
    }
    seen.add(key);
    const cells = t.frames[frame].map((p, c) => pattern(m, ti, c, p)?.rows.find((r) => r.row === row));
    let jump: number | null = null, skip: number | null = null, halt = false;
    for (const r of cells) for (const e of r?.effects || []) {
      if (e.command === "F" && e.param) {
        if (e.param < m.params.speedSplit) speed = e.param;
        else tempo = e.param;
      }
      if (e.command === "B") jump = e.param;
      if (e.command === "D") skip = e.param;
      if (e.command === "C") halt = true;
    }
    let actualSpeed = speed;
    if (t.groove) {
      const g = m.grooves.find((g2) => g2.index === speed);
      if (g) actualSpeed = g.values[groovePos++ % g.values.length];
    }
    if (!Number.isFinite(actualSpeed) || actualSpeed <= 0) throw Error("Invalid speed or groove entry.");
    const dec = tempo ? Math.floor(tempo * 24 / actualSpeed) : 1, rem = tempo ? tempo * 24 % actualSpeed : 0;
    if (dec <= 0) throw Error("Invalid timing decrement");
    acc += (tempo ? 60 * rate : actualSpeed) - rem;
    let n = Math.max(1, Math.ceil(acc / dec));
    acc -= n * dec;
    out.push({ frame, row, cells, speed: actualSpeed, tempo, tick: ticks, ticks: n });
    ticks += n;
    if (halt) {
      stop = "halt";
      break;
    }
    if (jump !== null || skip !== null) {
      frame = jump ?? frame + 1;
      row = skip ?? 0;
    } else if (++row >= t.rowsPerPattern) {
      row = 0;
      frame++;
    }
  }
  if (out.length >= 1e5) throw Error("Timeline exceeds 100,000 rows.");
  return { rows: out, ticks, seconds: ticks / rate, stop };
}
