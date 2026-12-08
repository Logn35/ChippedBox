// SPDX-License-Identifier: MIT
import { Song, Channel, Pattern, Instrument, Config, makeNote, type Note } from "../../model";
import { BPM_MIN_CENTI, BPM_MAX_CENTI } from "../../model/song-params";
import { rememberLocalSample } from "../../samples/pcm";
import type { FtmModule } from "./types";
import * as pitchTools from "./pitch";
import * as macroTools from "./macros";
import { mapSound } from "./sound";
import { pitchLanes, type Bend } from "./bends";
import { dutySegments, dutyVariants, type ResolveSlot } from "./duty";
import { timeline } from "./timeline";
import { loopAttempts, unroll, type LoopAttempt } from "./loop";
export type ImportCategory = "rounding" | "loop" | "capacity" | "sequence" | "effect" | "dpcm" | "dpcm-link" | "pitch" | "fixture-policy" | "parser";
export interface ImportLoss { category: ImportCategory; channel: number | null; bar: number | null; message: string }
export interface ImportReport { losses: ImportLoss[] }
/**
 * `sweep` is [negate, divider period, shift] of the pulse sweep unit. `dac` ($4011 load) and `cut`
 * (stop a playing sample) are DPCM-channel notes. `dutyChanges` are Vxx writes on a held 2A03 note.
 */
export interface Held { sweep?: number[]; dac?: number; cut?: boolean; dutyChanges?: {tick:number; duty:number}[]; segments?: {part:number; duty:number}[]; tick: number; endTick: number; releaseTick?: number; written: number; slot?: number; mapped?: Note; duty?: number; writes?: {tick:number; ft?:number; duty?:number}[]; start: number; end: number; pitch: number; ft: number; volumes: {part: number; volume: number}[]; bend?: Bend; substituted?: boolean }
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
const DMC_PERIODS = [428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 85, 72, 54];
/**
 * Bar length in highlight beats, adjusting the beat itself (4 per bar) only when no whole number of
 * beats keeps the loop on bar lines. Loop positions are in tracker rows.
 */
function barGrid(g: {highlight: number[]; patternRows: number; loopRow: number; loopRows: number; halts: boolean; beatsPerBar?: number; usable: (rowsPerBeat: number) => boolean}): {rowsPerBeat: number; beats?: number; otherwise?: number; noFit?: string} {
    let beat = Math.max(1, g.highlight[0] || 4);
    while (beat < 256 && !g.usable(beat)) beat *= 2; // a highlight beat faster than the BPM limit
    const musical = g.highlight[1] > 0 ? g.highlight[1] : 4 * beat;
    const whole = (rows: number) => { const beats = rows / beat; return Number.isInteger(beats) && beats >= 1 && beats <= 16 ? beats : undefined; };
    if (g.beatsPerBar) return {rowsPerBeat: beat, beats: g.beatsPerBar};
    // The module's measure wins when the pattern is a whole number of them.
    const measure = g.patternRows % musical === 0 ? whole(musical) : undefined;
    const fallback = measure ?? whole(g.patternRows) ?? whole(musical);
    if (g.halts) return {rowsPerBeat: beat, beats: fallback};
    const common = gcd(g.loopRows, g.loopRow);
    if (measure && common % musical === 0) return {rowsPerBeat: beat, beats: measure, otherwise: common % g.patternRows === 0 ? whole(g.patternRows) : undefined};
    if (whole(g.patternRows) && common % g.patternRows === 0) return {rowsPerBeat: beat, beats: whole(g.patternRows)};
    // The common divisor closest to the highlight bar, from half to twice its length.
    const distance = (rows: number) => Math.abs(Math.log(rows / musical));
    const fits = Array.from({length: Math.min(common, 2 * musical)}, (_, i) => i + 1)
        .filter(rows => common % rows === 0 && 2 * rows >= musical && (whole(rows) !== undefined || g.usable(rows / 4)))
        .sort((a, b) => distance(a) - distance(b) || a - b);
    if (!fits.length) return {rowsPerBeat: beat, beats: fallback, noFit: `No bar length fits both the loop start (row ${g.loopRow}) and the loop length (${g.loopRows} rows).`};
    const beats = whole(fits[0]);
    return beats ? {rowsPerBeat: beat, beats} : {rowsPerBeat: fits[0] / 4, beats: 4};
}
/** Pitched source identities precede the final noise channel; DPCM stays present even when silent. */
// Bar length: the opt-in `beatsPerBar`, else the module's measure (second highlight) or else its
// pattern length, when that is 1..16 highlight beats, divides the pattern and the loop falls on it, else a bar that divides the loop start and length (see barGrid).
// A halting song gets one empty final bar as its loop, so it plays once and stays silent.
export function convert(m: FtmModule, subsong = 0, options: {beatsPerBar?: number} = {}) {
    const run = (grid: GridOptions) => {
        let result = convertOnGrid(m, subsong, grid);
        while (result && "retry" in result) result = convertOnGrid(m, subsong, {...grid, rowsPerBeat: result.retry});
        return result;
    };
    const result = run(options)!;
    if (result.aligned || options.beatsPerBar) return result;
    // The bar length that fits the pattern limit leaves the loop off the bar lines: try again
    // with the loop point moved (and, if needed, the loop repeated) until it lands on them.
    for (const attempt of loopAttempts(result.loopRows)) {
        const next = run({...attempt, strict: true});
        if (next?.aligned) return next;
    }
    return result;
}
type GridOptions = Partial<LoopAttempt> & {strict?: boolean};
function convertOnGrid(m: FtmModule, subsong: number, options: GridOptions) {
    const vrc6 = m.params.expansion === 1;
    if ((!vrc6 && m.params.expansion !== 0) || m.params.channelCount !== (vrc6 ? 8 : 5)) throw Error("Only 2A03 and VRC6 modules are supported.");
    if(vrc6 && (m.channels.length!==8 || m.channels.some((c,i)=>c.id!==i))) throw Error("Unsupported VRC6 source channel identities.");
    if (!Number.isInteger(subsong) || !m.tracks[subsong]) throw Error("Invalid subsong index.");
    let tl = timeline(m, subsong); const report: ImportReport = {losses: []};
    const loss = (category: ImportCategory, message: string, channel: number | null = null, bar: number | null = null) => report.losses.push({category, channel, bar, message});
    if (!tl.rows.length || !tl.ticks) throw Error("The selected subsong has no timeline.");
    const track = m.tracks[subsong], halts = tl.stop === "halt";
    // Where the song continues after its last row: the Bxx/Dxx target, else the start.
    const lastEffects = tl.rows[tl.rows.length - 1].cells.flatMap(x => x?.effects || []);
    const jump = lastEffects.find(e => e.command === "B"), skip = lastEffects.find(e => e.command === "D");
    let loopRow = tl.stop === "loop" && jump ? Math.max(0, tl.rows.findIndex(r => r.frame === jump.param && r.row === (skip?.param || 0))) : 0;
    // Use the recurring FT frame duration, rather than averaging intro speed
    // changes into every bar. Repeated frames must land on the same grid.
    const frameStarts=tl.rows.flatMap((r,i)=>r.row===0?[i]:[]);
    const durations=new Map<string,{ticks:number;rows:number;count:number}>();
    frameStarts.forEach((start,i)=>{
        const end=frameStarts[i+1] ?? tl.rows.length, ticks=(tl.rows[end]?.tick ?? tl.ticks)-tl.rows[start].tick, rows=end-start;
        const d=durations.get(ticks+"/"+rows) || {ticks,rows,count:0};d.count++;durations.set(ticks+"/"+rows,d);
    });
    // A frame cut short by Dxx/Cxx has fewer rows than the pattern, so time rows, not frames.
    const frame=[...durations.values()].sort((a,b)=>b.count-a.count || a.ticks-b.ticks)[0];
    const ticksPerBeat=(rows:number)=>frame ? frame.ticks*rows/frame.rows : tl.ticks / tl.rows.length * rows;
    const written = track.highlight?.[0] ? track.highlight : m.params.highlight;
    const highlight = options.rowsPerBeat ? [options.rowsPerBeat, written[1]] : written;
    const grid = barGrid({highlight, patternRows: track.rowsPerPattern, loopRow, loopRows: tl.rows.length - loopRow, halts, beatsPerBar: options.beatsPerBar,
        usable: rows => { const bpm = 6000 * m.params.engineRate / ticksPerBeat(rows); return bpm >= BPM_MIN_CENTI && bpm <= BPM_MAX_CENTI; }});
    const rowsPerBeat = grid.rowsPerBeat, framesPerBeat = ticksPerBeat(rowsPerBeat);
    const frameBeats=Math.max(1,Math.min(16,Math.round(track.rowsPerPattern/rowsPerBeat)));
    const framesPerPart = framesPerBeat / 24;
    const loopRows = {start: loopRow, length: tl.rows.length - loopRow, rowsPerBeat, ticksPerRow: framesPerBeat / rowsPerBeat};
    if (options.unroll) {
        tl = unroll(tl, loopRow, options.unroll.extend);
        loopRow += options.unroll.shift;
    }
    const song = new Song();
    for (const sample of m.samples) {
        if (song.samples.length >= 64) { loss("capacity", `Sample ${sample.name}: sample bank limit exceeded.`); continue; }
        const entry = {id:sample.index,url:"",hash:""}, pcm = new Float32Array(sample.data.length * 8);
        let level = 64;
        for (let j=0;j<pcm.length;j++) { if (sample.data[j>>3] & (1<<(j&7))) { if(level<=125)level+=2; } else if(level>=2)level-=2; pcm[j]=(level-64)/64; }
        song.samples.push(entry);
        rememberLocalSample(entry,sample.name,sample.data.length,{rate:33144,channels:[pcm]});
        loss("dpcm-link", `Add ${sample.name} as a link in Samples before sharing`);
    }
    song.bpm = Math.max(BPM_MIN_CENTI, Math.min(BPM_MAX_CENTI, Math.round(6000 * m.params.engineRate / framesPerBeat)));
    song.partsPerBeat = song.rhythm = song.voicePartsPerBeat = 24;
    song.instrumentMode = 4; song.pitchChannelCount = vrc6 ? 7 : 4; song.drumChannelCount = 1;
    song.key = 11; song.scale = 0; song.reverb = 0;
    const name = m.info.name.split("\0")[0], author = m.info.artist.split("\0")[0];
    if (name) song.name = name;
    if (author) song.author = author;
    m.warnings.forEach(w => loss("parser", w));
    if (grid.noFit) loss("loop", grid.noFit);
    if (m.params.machine === "PAL" || m.params.vibratoStyle !== 1) loss("pitch", "Pitch mapping uses the converter's NTSC period table and modern vibrato approximation.");
    let maxRounding = 0;
    const part = (tick: number) => { const p = Math.round(tick / framesPerPart); maxRounding = Math.max(maxRounding, Math.abs(p * framesPerPart - tick)); return p; };
    const total = Math.max(1, part(tl.ticks)), order = vrc6 ? [0, 1, 2, 4, 5, 6, 7, 3] : [0, 1, 2, 4, 3];
    const transpose = order.map(c => c === 3 || c === 4 ? 0 : Math.max(0, Math.ceil((Math.max(0, ...tl.rows.flatMap(r => { const x = r.cells[c]; return x && x.note >= 1 && x.note <= 12 ? [x.octave * 12 + x.note - 1 + (c === 2 ? 0 : 12)] : []; }), ...m.instruments.filter(i=>i.type===(c>=5?2:1)).map(i => macroTools.fixedNote(m,i)).filter((n): n is number => n !== null).map(n => n + (c === 2 ? 0 : 12))) - Config.maxPitch) / 12) * 12));
    const ownDuty = (ft: number) => !!m.instruments.find(i => i.index === ft)?.sequences.some(s => s.enabled && s.type === "duty");
    /** Whether the DPCM sample started by `n` is still playing at `tick`. */
    const sounding = (n: Held, tick: number) => {
        const a = m.instruments.find(i => i.index === n.ft)?.dpcm.find(a => a.note === n.written), sample = a && m.samples.find(s => s.index === a.sample);
        return !!sample && (a!.loop || tick - n.tick < sample.data.length * 8 * DMC_PERIODS[a!.pitch] / 1789773 * m.params.engineRate);
    };
    const held = order.map(c => {
        const notes: Held[] = []; let active: Held | null = null, ft = 0, volume = 15, duty: number | undefined;
        const close = (tick: number) => { if (active) { active.endTick = tick; active.end = part(tick); if (active.end > active.start) notes.push(active); active = null; } };
        for (const r of tl.rows) {
            const x = r.cells[c]; if (!x) continue;
            if (x.instrument < 64) ft = x.instrument;
            if (x.volume < 16) volume = x.volume;
            for (const e of x.effects) {
                if (e.command === "V") {
                    // On the VRC6 saw (c === 7) the same value is the volume high bit.
                    if (c === 2 || c === 4) loss("effect", "Vxx duty has no mapping on this channel.", c, part(r.tick));
                    else duty = e.param;
                }
                else if (!["F", "B", "C", "D", "G", "S", ...(c < 3 || c >= 5 ? ["1", "2", "3", "Q", "R", "P", "4"] : []), ...(c < 2 ? ["H", "I"] : []), ...(c === 4 && !(x.note >= 1 && x.note <= 12) ? ["Z"] : [])].includes(e.command)) loss("effect", `Unsupported ${e.command}${e.param.toString(16)}.`, c, part(r.tick));
            }
            const cut = x.effects.find(e => e.command === "S"), tick = r.tick + (x.effects.find(e => e.command === "G")?.param || 0);
            const dutyWrite = x.effects.find(e => e.command === "V");
            if (dutyWrite && active && !x.note && (c < 2 || c === 3)) {
                if (ownDuty(active.ft)) loss("effect", "Held-note Vxx duty change is approximated at the next trigger.", c, part(r.tick));
                else (active.dutyChanges ||= []).push({tick, duty: dutyWrite.param & (c === 3 ? 1 : 3)});
            }
            if (c === 4 && !(x.note >= 1 && x.note <= 12)) {
                // Zxx loads the DAC counter; a note cut stops a sample that is still playing.
                const load = x.effects.find(e => e.command === "Z"), stop = x.note === 14 && !!active && active.dac === undefined && !active.cut && sounding(active, tick);
                if (load || stop) {
                    close(tick);
                    active = {tick, endTick: tl.ticks, written: 0, start: part(tick), end: total, pitch: 0, ft: -1, volumes: [{part: part(tick), volume: 15}], ...(load ? {dac: load.param & 127} : {cut: true})};
                    continue;
                }
            }
            if ((!x.note || x.note===13) && c >= 5 && active && (x.instrument < 64 || x.effects.some(e=>e.command==="V"))) {
                    (active.writes ||= []).push({tick, ...(x.instrument<64?{ft}:{}), ...(x.effects.some(e=>e.command==="V")?{duty}:{})});
            }
            if (!x.note) {
                if (cut) close(r.tick + cut.param);
                if (active && x.volume < 16) active.volumes.push({part: part(r.tick), volume});
                continue;
            }
            if (x.note === 13 && c !== 4) { if (active) active.releaseTick = r.tick; continue; }
            close(tick);
            if (x.note <= 12) {
                const raw = x.octave * 12 + x.note - 1 + (c < 2 || c >= 5 ? 12 : 0);
                const pitch = c === 3 ? raw & 15 : Math.min(Config.maxPitch, raw - transpose[order.indexOf(c)]);
                if (pitch !== raw - transpose[order.indexOf(c)] && c !== 3) loss("pitch", "Pitch outside editor range; octave restoration exceeded editor range.", c);
                active = {tick, endTick: tl.ticks, written: x.octave * 12 + x.note - 1, duty, start: part(tick), end: total, pitch, ft, volumes: [{part: part(tick), volume}]};
                const sweep = c < 2 ? x.effects.find(e => e.command === "H" || e.command === "I") : undefined;
                if (sweep && sweep.param & 7) active.sweep = [sweep.command === "H" ? 1 : 0, (sweep.param >> 4) & 7, sweep.param & 7];
                if (cut) close(tick + cut.param);
            }
        }
        close(tl.ticks); return notes;
    });
    const origins: {ft: number; state: Instrument["state"]; variant: unknown}[][] = [];
    song.channels.length = 0;
    order.forEach((c, ci) => {
        const ch = new Channel(); ch.octave = c === 3 ? 0 : 3;
        const sim = c < 3 || c >= 5 ? pitchTools.simulate(tl.rows,c,framesPerPart) : null;
        const mapped = mapSound(m, held[ci], c, transpose[ci], framesPerPart, sim, loss);
        origins.push(mapped.origins);
        ch.instruments.push(...mapped.instruments);
        song.channels.push(ch);
    });
    held.forEach(notes => notes.forEach(n => { if (n.dutyChanges) n.segments = dutySegments(n, part); }));
    // Until the instrument variants exist, a duty segment only has to differ from its base.
    const unresolved: ResolveSlot = (slot, duty, follow) => duty === undefined ? slot : slot + 100 * (duty + 1) + (follow ? 1000 : 0);
    // Retry complete bar slicing and deduplication at each legal whole-beat length.
    let fit = false;
    const tail=halts?1:0; // the silent loop bar of a halting song
    const minimum=Math.max(1,Math.ceil(total/24/(1024-tail)));
    // Preserve the existing slicing when the averaged clock already aligns.
    // Only prefer whole FT frames when intro timing skewed that clock.
    const clockChanged=Math.abs(framesPerBeat-tl.ticks/tl.rows.length*rowsPerBeat)>1e-9;
    const candidates=[...(grid.beats?[grid.beats]:[]),...(grid.otherwise?[grid.otherwise]:[]),...(clockChanged?[frameBeats]:[]),...Array.from({length:16},(_,i)=>i+1)].filter((b,i,a)=>b>=minimum && a.indexOf(b)===i);
    for (const beats of options.strict ? [options.beatsPerBar!] : candidates) {
        const size = beats * 24, bars = Math.ceil(total / size) + tail;
        if (bars > 1024) continue;
        song.channels.forEach((ch, ci) => slice(ch, held[ci], size, bars));
        if (song.channels.some(c => c.patterns.length > 64)) continue;
        song.beatsPerBar = beats; song.barCount = bars; fit = true; break;
    }
    function slice(ch: Channel, notes: Held[], size: number, bars: number, resolve: ResolveSlot = unresolved) {
            const patterns = Array.from({length: bars}, () => new Pattern());
            for (const n of notes) for (let start = n.start; start < n.end;) {
                // A held note is cut at bar lines and where its duty changes; the pieces carry on.
                const segment = n.segments?.filter(s => s.part <= start).pop(), next = n.segments?.find(s => s.part > start);
                const bar = Math.floor(start / size), end = Math.min(n.end, (bar + 1) * size, next?.part ?? n.end);
                if (bar >= bars) break;
                const src = n.mapped!, offset = start - n.start, duration = end - start;
                const sample = (time: number) => {
                    let j = 0; while (j + 1 < src.pins.length && src.pins[j+1].time <= time) j++;
                    const l = src.pins[j], r = src.pins[Math.min(j+1,src.pins.length-1)];
                    const f = r.time === l.time ? 0 : (time-l.time)/(r.time-l.time);
                    return {time: time-offset, interval: Math.round(l.interval+(r.interval-l.interval)*f), volume: Math.round(l.volume+(r.volume-l.volume)*f)};
                };
                const pins = [sample(offset), ...src.pins.filter(p => p.time > offset && p.time < offset+duration).map(p => ({...p,time:p.time-offset})), sample(offset+duration)];
                const initial = pins[0].interval;
                const note: Note = {...src, instrument: resolve(src.instrument!, segment?.duty, start !== n.start), start: start % size, end: end - bar*size, pitches: src.pitches.map(p => p+initial), pins: pins.map(p => ({...p,interval:p.interval-initial})), continuesLastPattern: start !== n.start && start % size === 0};
                patterns[bar].notes.push(note); start = end;
            }
            ch.patterns.length = 0; ch.bars.length = 0; const seen = new Map<string, number>();
            for (const p of patterns) {
                if (!p.notes.length) { ch.bars.push(0); continue; }
                const key = JSON.stringify(p.notes); let id = seen.get(key);
                if (id === undefined) { id = ch.patterns.push(p); seen.set(key, id); }
                ch.bars.push(id);
            }
    }
    if (!fit && options.strict) return null;
    // A highlight beat too short for the pattern limit (e.g. one row per NES frame): double it.
    if (!fit && rowsPerBeat * 16 < track.rowsPerPattern) return {retry: rowsPerBeat * 2};
    if (!fit) throw Error("Timeline cannot fit 1,024 bars / 64 patterns per channel at any legal bar length.");
    // Held-note duty changes need instrument variants. Held-note pitch movement takes the slots
    // left over, fewer if the variants would break the slot or the 64-pattern limit.
    let overflow = false;
    song.channels.forEach((ch, ci) => {
        const bends = held[ci].some(n => n.bend), duties = held[ci].some(n => n.segments);
        if (!bends && !duties) return;
        for (let limit: number = Config.instrumentsPerChannelMax * 2; ;) {
            const plan = bends ? pitchLanes(held[ci], ch.instruments, origins[ci], macroTools.frameUs(m), limit)
                : {notes: held[ci], instruments: ch.instruments.slice(), origins: origins[ci], variants: 0, lost: [] as Held[]};
            let split = dutyVariants(order[ci], plan.notes, plan.instruments, plan.origins, macroTools.frameUs(m), song.beatsPerBar * 24);
            if (split.instruments.length > Config.instrumentsPerChannelMax) {
                if (plan.variants) { limit = plan.variants - 1; continue; }
                loss("capacity", "Held-note duty changes exceed the 10-instrument cap; they are omitted.", order[ci]);
                split = {instruments: plan.instruments, origins: plan.origins, notes: plan.notes.map(n => ({...n, segments: undefined})), resolve: slot => slot};
            }
            slice(ch, split.notes, song.beatsPerBar * 24, song.barCount, split.resolve);
            if (ch.patterns.length > 64) {
                if (plan.variants) { limit = plan.variants - 1; continue; }
                overflow = true;
            }
            held[ci] = split.notes; origins[ci] = split.origins; ch.instruments.length = 0; ch.instruments.push(...split.instruments);
            for (const ft of new Set(plan.lost.map(n => n.ft))) loss("pitch", `FT instrument ${ft}: fine-pitch/vibrato changes during a held note; sequence omitted on some notes (no free instrument slot or over 64 steps).`, order[ci]);
            break;
        }
    });
    if (overflow && options.strict) return null;
    if (overflow) throw Error("Duty changes need more than 64 patterns per channel.");
    song.patternsPerChannel = Math.max(1, ...song.channels.map(c => c.patterns.length));
    song.instrumentsPerChannel = Math.max(...song.channels.map(c => c.instruments.length));
    for (const ch of song.channels) while (ch.patterns.length < song.patternsPerChannel) ch.patterns.push(new Pattern());
    song.loopStart = 0; song.loopLength = song.barCount;
    if (halts) { song.loopStart = song.barCount - 1; song.loopLength = 1; }
    else if (tl.stop === "loop") {
        const at = part(tl.rows[loopRow].tick) / (song.beatsPerBar * 24);
        song.loopStart = Math.min(song.barCount - 1, Math.round(at)); song.loopLength = song.barCount - song.loopStart;
        if (at !== song.loopStart) loss("loop", `Loop start rounded from bar ${at} to ${song.loopStart}.`);
    }
    // The loop is exact when it starts and ends on bar lines.
    const aligned = halts || total % (song.beatsPerBar * 24) === 0 && (tl.stop !== "loop" || part(tl.rows[loopRow].tick) % (song.beatsPerBar * 24) === 0);
    for (const entry of report.losses) if (entry.bar !== null) entry.bar = Math.floor(entry.bar / (song.beatsPerBar * 24));
    loss("rounding", `24-part absolute grid maximum error ${maxRounding.toFixed(6)} tracker ticks; BPM ${song.bpm / 100}; duration drift ${(total * 60 / (song.bpm / 100) / 24 - tl.seconds).toFixed(6)} seconds.`);
    if(vrc6) loss("pitch", "VRC6 pitch effects use note-dependent 12-bit /16 pulse and /14 saw conversion, written as timer-unit pitch sequences or whole-semitone note pins; oscillator timer quantization follows in V1/V2.");
    return {song, report, origins, framesPerPart, held, aligned, loopRows, sourceChannels: order, traversal: {subsong, rows:tl.rows.length,ticks:tl.ticks,seconds:tl.seconds,stop:tl.stop}};
}
