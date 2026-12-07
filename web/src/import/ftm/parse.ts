// SPDX-License-Identifier: MIT
// Port of tools/ftm/parse.cjs; no tracker source or Node dependencies.
import { Reader } from "./reader";
import { FtmParseError, type FtmModule, type Instrument, type Sequence, type Pattern, type Row, type SequenceType } from "./types";
const TYPES: SequenceType[] = ["volume", "arpeggio", "pitch", "hiPitch", "duty"];
const EFFECTS = ["", "F", "B", "D", "C", "E", "3", "X", "H", "I", "0", "4", "7", "P", "G", "Z", "1", "2", "V", "Y", "Q", "R", "A", "S", "T", "W", "H", "I", "J"];
export function parse(input: ArrayBuffer | Uint8Array): FtmModule {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input), r = new Reader(b);
  const magic = new Reader(b.subarray(0, 21)).str(21).startsWith("Dn-FamiTracker Module") ? "Dn-FamiTracker Module" : "FamiTracker Module";
  if (r.str(magic.length) !== magic) throw new FtmParseError("bad-header", "Not a FamiTracker module.");
  const m: FtmModule = { version: r.i32(), params: { expansion: 0, channelCount: 0, machine: "NTSC", engineSpeed: 0, vibratoStyle: 0, highlight: [4, 16], speedSplit: 21, engineRate: 60, chips: ["2A03"] }, info: { name: "", artist: "", copyright: "" }, tracks: [], channels: [], instruments: [], sequences: [], patterns: [], samples: [], comments: null, grooves: [], blocks: [], warnings: [], byteLength: 0, counts: {tracks: 0, patterns: 0, sparseRows: 0, instruments: 0, sequences: 0, samples: 0} };
  while (r.p < b.length) {
    if (new Reader(b.subarray(r.p, r.p + 3)).str(3) === "END") {
      r.bytes(3);
      break;
    }
    const id = r.str(16), version = r.i32(), size = r.i32(), offset = r.p;
    const q = new Reader(r.bytes(size)), v = version;
    let known = true;
    const fixedVersions: Record<string, number[]> = { INFO: [1], DSAMPLES: [1], "DPCM SAMPLES": [1], COMMENTS: [1], GROOVES: [1] };
    if (fixedVersions[id] && !fixedVersions[id].includes(v)) throw new FtmParseError("unsupported-version", `Unsupported ${id} ${v}`);
    if (id.startsWith("SEQUENCES_") && id !== "SEQUENCES_VRC6") throw new FtmParseError("unsupported-chip", `Expansion sequence block ${id} is not supported; only 2A03 and VRC6 modules can be imported.`);
    switch (id) {
      case "PARAMS": {
        if (v < 2 || v > 6) throw new FtmParseError("unsupported-version", `Unsupported PARAMS ${v}`);
        const p = m.params;
        p.expansion = q.u8();
        const chipNames = ([ [1, "VRC6"], [2, "VRC7"], [4, "FDS"], [8, "MMC5"], [16, "N163"], [32, "S5B"] ] as const).filter(([flag]) => p.expansion & flag).map(([, name]) => name);
        if (p.expansion !== 0 && p.expansion !== 1) throw new FtmParseError("unsupported-chip", `This module uses ${chipNames.join(", ") || "an unknown expansion chip"}. Only 2A03 and VRC6 modules are supported.`);
        p.channelCount = q.i32();
        if (p.channelCount !== (p.expansion === 1 ? 8 : 5)) throw new FtmParseError("invalid-data", "Invalid 2A03/VRC6 channel count.");
        p.machine = q.i32() ? "PAL" : "NTSC";
        p.engineSpeed = q.i32();
        p.vibratoStyle = v >= 3 ? q.i32() : 0;
        p.highlight = v >= 3 ? [q.i32(), q.i32()] : [4, 16];
        if (v >= 5 && p.expansion & 16) p.n163Channels = q.i32();
        p.speedSplit = v >= 6 ? q.i32() : 21;
        p.engineRate = p.engineSpeed || (p.machine === "PAL" ? 50 : 60);
        p.chips = ["2A03", ...chipNames];
        break;
      }
      case "INFO":
        m.info = { name: q.str(32), artist: q.str(32), copyright: q.str(32) };
        break;
      case "HEADER": {
        if (!m.params.channelCount) throw new FtmParseError("invalid-data", "HEADER precedes required PARAMS block.");
        if (v < 1 || v > 4) throw new FtmParseError("unsupported-version", `Unsupported HEADER ${v}`);
        const n = v >= 2 ? q.u8() + 1 : 1;
        for (let i = 0; i < n; i++) m.tracks.push({ name: v >= 3 ? q.z() : "", effectColumns: [], groove: false, frameCount: 0, speed: 0, tempo: 0, rowsPerPattern: 0, frames: [] });
        for (let c = 0; c < m.params.channelCount; c++) {
          m.channels.push({ index: c, id: q.u8(), name: ["pulse1", "pulse2", "triangle", "noise", "DPCM"][c] || `expansion${c}` });
          for (const t of m.tracks) { const columns = q.u8() + 1; if (columns > 4) throw new FtmParseError("bounds", "Invalid effect column count."); t.effectColumns.push(columns); }
        }
        if (v === 4) for (const t of m.tracks) t.highlight = [q.i32(), q.i32()];
        break;
      }
      case "INSTRUMENTS": {
        if (v < 2 || v > 6) throw new FtmParseError("unsupported-version", `Unsupported INSTRUMENTS ${v}`);
        const n = q.count();
        for (let i = 0; i < n; i++) {
          const a: Instrument = { index: q.i32(), type: q.u8(), sequences: [], dpcm: [], name: "" };
          if (a.type !== 1 && !(a.type === 2 && m.params.expansion === 1)) throw new FtmParseError("unsupported-chip", `Expansion instrument type ${a.type} is not supported; only 2A03 and VRC6 instruments can be imported.`);
          if ([1, 2, 5, 6].includes(a.type)) {
            const count = q.count(2);
            if (count > TYPES.length) throw new FtmParseError("invalid-data", "Invalid instrument sequence count.");
            for (let j = 0; j < count; j++) a.sequences.push({ type: TYPES[j], enabled: !!q.u8(), index: q.u8() });
          }
          if (a.type === 1) {
            for (let note = 0; note < 96; note++) {
              const sample = q.u8(), pitch = q.u8(), delta = v >= 6 ? q.u8() : 255;
              if (sample) a.dpcm.push({ note, sample: sample - 1, pitch: pitch & 15, loop: !!(pitch & 128), rawPitch: pitch, delta: delta === 255 ? -1 : delta });
            }
          }
          a.name = q.str(q.i32());
          m.instruments.push(a);
        }
        break;
      }
      case "SEQUENCES":
      case "SEQUENCES_VRC6":
      case "SEQUENCES_N163":
      case "SEQUENCES_N106":
      case "SEQUENCES_S5B": {
        const inline = !["SEQUENCES", "SEQUENCES_VRC6"].includes(id);
        if (!inline && (v < 3 || v > 7)) throw new FtmParseError("unsupported-version", `Unsupported ${id} ${v}`);
        const n = q.count(), seq: Sequence[] = [];
        for (let i = 0; i < n; i++) {
          const s: Sequence = { loop: -1, release: -1, setting: 0, values: [], chip: id === "SEQUENCES" ? "2A03" : id.replace("SEQUENCES_", ""), index: q.i32(), type: TYPES[q.i32()] };
          if (!TYPES.includes(s.type) || s.index < 0 || s.index >= 128) throw new FtmParseError("bounds", "Invalid sequence index or type.");
          const len = q.u8();
          s.loop = q.i32();
          s.release = -1;
          s.setting = 0;
          if (inline || v === 4 || v === 7) {
            s.release = q.i32();
            s.setting = q.i32();
          }
          s.values = Array.from({ length: len }, () => q.i8());
          seq.push(s);
        }
        if (!inline && v === 5) {
          const metadata = [];
          for (let i = 0; i < 128 * 5; i++) metadata.push([q.i32(), q.i32()]);
          for (const s of seq) [s.release, s.setting] = metadata[s.index * 5 + TYPES.indexOf(s.type)];
        }
        if (!inline && v === 6) for (const s of seq) {
          s.release = q.i32();
          s.setting = q.i32();
        }
        m.sequences.push(...seq);
        break;
      }
      case "FRAMES": {
        if (v !== 2 && v !== 3) throw new FtmParseError("unsupported-version", `Unsupported FRAMES ${v}`);
        for (const t of m.tracks) {
          t.frameCount = q.count(5);
          if (v === 3) {
            t.speed = q.i32();
            t.tempo = q.i32();
          } else {
            const s = q.i32();
            t.speed = s < 20 ? s : 6;
            t.tempo = s < 20 ? 150 : s;
          }
          t.rowsPerPattern = q.i32();
          t.frames = Array.from({ length: t.frameCount }, () => Array.from({ length: m.params.channelCount }, () => q.u8()));
        }
        break;
      }
      case "PATTERNS": {
        if (v < 3 || v > 6) throw new FtmParseError("unsupported-version", `Unsupported PATTERNS ${v}`);
        while (q.p < size) {
          const p: Pattern = { track: q.i32(), channel: q.i32(), index: q.i32(), rows: [] };
          const n = q.count(), t = m.tracks[p.track];
          if (!t || p.channel < 0 || p.channel >= m.params.channelCount) throw new FtmParseError("invalid-data", "Invalid pattern header");
          for (let i = 0; i < n; i++) {
            const row: Row = { row: v >= 6 ? q.u8() : q.i32(), note: q.u8(), octave: q.u8(), instrument: q.u8(), volume: q.u8(), effects: [] };
            for (let j = 0; j < t.effectColumns[p.channel]; j++) {
              const code = q.u8(), param = v >= 6 && !code ? 0 : q.u8();
              if (code) row.effects.push({ column: j, code, command: EFFECTS[code] || `#${code}`, param });
            }
            p.rows.push(row);
          }
          m.patterns.push(p);
        }
        break;
      }
      case "DSAMPLES":
      case "DPCM SAMPLES": {
        const n = q.u8();
        for (let i = 0; i < n; i++) {
          const index = q.u8(), name = q.str(q.i32()), size2 = q.i32(), data = q.bytes(size2);
          m.samples.push({ index, name, size: size2, data: new Uint8Array(data) });
        }
        break;
      }
      case "COMMENTS":
        m.comments = { show: !!q.i32(), text: q.z() };
        break;
      case "GROOVES": {
        const n = q.u8();
        for (let i = 0; i < n; i++) {
          const index = q.u8(), len = q.u8();
          m.grooves.push({ index, values: [...q.bytes(len)] });
        }
        const ntracks = q.u8();
        if (ntracks !== m.tracks.length) throw new FtmParseError("invalid-data", "Groove track count");
        for (const t of m.tracks) t.groove = !!q.u8();
        break;
      }
      default:
        known = false;
        m.warnings.push(`Skipped unknown block ${id} v${v} (${size} bytes)`);
        q.bytes(size);
    }
    if (q.p !== size) m.warnings.push(`${id} v${v}: ${size - q.p} unrecognized trailing block bytes`);
    m.blocks.push({ id, version, size, offset, consumed: q.p, parsed: known });
  }
  if (r.p !== b.length) throw new FtmParseError("invalid-data", `Trailing ${b.length - r.p} bytes`);
  m.byteLength = b.length;
  m.counts = { tracks: m.tracks.length, patterns: m.patterns.length, sparseRows: m.patterns.reduce((s, p) => s + p.rows.length, 0), instruments: m.instruments.length, sequences: m.sequences.length, samples: m.samples.length };
  if (!m.params.channelCount || !m.tracks.length) throw new FtmParseError("invalid-data", "Missing required PARAMS or HEADER block.");
  return m;
}
