// SPDX-License-Identifier: MIT
import { Song, Channel, Pattern, Instrument, Config, makeNote, type Note } from "../../model";
import { BPM_MIN_CENTI, BPM_MAX_CENTI } from "../../model/song-params";
import { rememberLocalSample } from "../../samples/pcm";
import type { FtmModule } from "./types";
import * as pitchTools from "./pitch";
import * as macroTools from "./macros";
import { mapSound } from "./sound";
import { timeline } from "./timeline";
export type ImportCategory = "rounding" | "loop" | "capacity" | "sequence" | "effect" | "dpcm" | "dpcm-link" | "pitch" | "fixture-policy" | "parser";
export interface ImportLoss { category: ImportCategory; channel: number | null; bar: number | null; message: string }
export interface ImportReport { losses: ImportLoss[] }
export interface Held { tick: number; endTick: number; releaseTick?: number; written: number; slot?: number; mapped?: Note; duty?: number; writes?: {tick:number; ft?:number; duty?:number}[]; start: number; end: number; pitch: number; ft: number; volumes: {part: number; volume: number}[] }
/** Pitched source identities precede the final noise channel; DPCM stays present even when silent. */
export function convert(m: FtmModule, subsong = 0) {
    const vrc6 = m.params.expansion === 1;
    if ((!vrc6 && m.params.expansion !== 0) || m.params.channelCount !== (vrc6 ? 8 : 5)) throw Error("Only 2A03 and VRC6 modules are supported.");
    if(vrc6 && (m.channels.length!==8 || m.channels.some((c,i)=>c.id!==i))) throw Error("Unsupported VRC6 source channel identities.");
    if (!Number.isInteger(subsong) || !m.tracks[subsong]) throw Error("Invalid subsong index.");
    const tl = timeline(m, subsong), report: ImportReport = {losses: []};
    const loss = (category: ImportCategory, message: string, channel: number | null = null, bar: number | null = null) => report.losses.push({category, channel, bar, message});
    if (!tl.rows.length || !tl.ticks) throw Error("The selected subsong has no timeline.");
    const rowsPerBeat = Math.max(1, m.params.highlight[0] || 4);
    // Use the recurring FT frame duration, rather than averaging intro speed
    // changes into every bar. Repeated frames must land on the same grid.
    const frameStarts=tl.rows.filter(r=>r.row===0);
    const durations=new Map<number,number>();
    frameStarts.forEach((r,i)=>{const ticks=(frameStarts[i+1]?.tick ?? tl.ticks)-r.tick;durations.set(ticks,(durations.get(ticks)||0)+1);});
    const frameTicks=[...durations].sort((a,b)=>b[1]-a[1] || a[0]-b[0])[0]?.[0];
    const frameBeats=Math.max(1,Math.min(16,Math.round(m.tracks[subsong].rowsPerPattern/rowsPerBeat)));
    const framesPerBeat = frameTicks ? frameTicks/frameBeats : tl.ticks / tl.rows.length * rowsPerBeat;
    const framesPerPart = framesPerBeat / 24;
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
    if (m.params.machine === "PAL" || m.params.vibratoStyle !== 1) loss("pitch", "Pitch mapping uses the converter's NTSC period table and modern vibrato approximation.");
    let maxRounding = 0;
    const part = (tick: number) => { const p = Math.round(tick / framesPerPart); maxRounding = Math.max(maxRounding, Math.abs(p * framesPerPart - tick)); return p; };
    const total = Math.max(1, part(tl.ticks)), order = vrc6 ? [0, 1, 2, 4, 5, 6, 7, 3] : [0, 1, 2, 4, 3];
    const transpose = order.map(c => c === 3 || c === 4 ? 0 : Math.max(0, Math.ceil((Math.max(0, ...tl.rows.flatMap(r => { const x = r.cells[c]; return x && x.note >= 1 && x.note <= 12 ? [x.octave * 12 + x.note - 1 + (c === 2 ? 0 : 12)] : []; }), ...m.instruments.filter(i=>i.type===(c>=5?2:1)).map(i => macroTools.fixedNote(m,i)).filter((n): n is number => n !== null).map(n => n + (c === 2 ? 0 : 12))) - Config.maxPitch) / 12) * 12));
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
                else if (!["F", "B", "C", "D", "G", "S", ...(c < 3 || c >= 5 ? ["1", "2", "3", "Q", "R", "P", "4"] : [])].includes(e.command)) loss("effect", `Unsupported ${e.command}${e.param.toString(16)}.`, c, part(r.tick));
                if (e.command === "V" && active && !x.note && c < 5) loss("effect", "Held-note Vxx duty change is approximated at the next trigger.", c, part(r.tick));
            }
            const cut = x.effects.find(e => e.command === "S"), tick = r.tick + (x.effects.find(e => e.command === "G")?.param || 0);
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
    // Retry complete bar slicing and deduplication at each legal whole-beat length.
    let fit = false;
    const minimum=Math.max(1,Math.ceil(total/24/1024));
    // Preserve the existing slicing when the averaged clock already aligns.
    // Only prefer whole FT frames when intro timing skewed that clock.
    const clockChanged=Math.abs(framesPerBeat-tl.ticks/tl.rows.length*rowsPerBeat)>1e-9;
    const candidates=[...(clockChanged?[frameBeats]:[]),...Array.from({length:16},(_,i)=>i+1)].filter((b,i,a)=>b>=minimum && a.indexOf(b)===i);
    for (const beats of candidates) {
        const size = beats * 24, bars = Math.ceil(total / size);
        song.channels.forEach((ch, ci) => {
            const patterns = Array.from({length: bars}, () => new Pattern());
            for (const n of held[ci]) for (let start = n.start; start < n.end;) {
                const bar = Math.floor(start / size), end = Math.min(n.end, (bar + 1) * size);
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
                const note: Note = {...src, start: start % size, end: end - bar*size, pitches: src.pitches.map(p => p+initial), pins: pins.map(p => ({...p,interval:p.interval-initial})), continuesLastPattern: start !== n.start};
                patterns[bar].notes.push(note); start = end;
            }
            ch.patterns.length = 0; ch.bars.length = 0; const seen = new Map<string, number>();
            for (const p of patterns) {
                if (!p.notes.length) { ch.bars.push(0); continue; }
                const key = JSON.stringify(p.notes); let id = seen.get(key);
                if (id === undefined) { id = ch.patterns.push(p); seen.set(key, id); }
                ch.bars.push(id);
            }
        });
        if (song.channels.some(c => c.patterns.length > 64)) continue;
        song.beatsPerBar = beats; song.barCount = bars; fit = true; break;
    }
    if (!fit) throw Error("Timeline cannot fit 1,024 bars / 64 patterns per channel at any legal bar length.");
    song.patternsPerChannel = Math.max(1, ...song.channels.map(c => c.patterns.length));
    song.instrumentsPerChannel = Math.max(...song.channels.map(c => c.instruments.length));
    for (const ch of song.channels) while (ch.patterns.length < song.patternsPerChannel) ch.patterns.push(new Pattern());
    song.loopStart = 0; song.loopLength = song.barCount;
    if (tl.stop === "loop") {
        const last = tl.rows[tl.rows.length - 1], jump = last.cells.flatMap(x => x?.effects || []).find(e => e.command === "B"), skip = last.cells.flatMap(x => x?.effects || []).find(e => e.command === "D");
        const row = jump && tl.rows.find(r => r.frame === jump.param && r.row === (skip?.param || 0));
        const at = row ? part(row.tick) / (song.beatsPerBar * 24) : 0;
        song.loopStart = Math.min(song.barCount - 1, Math.round(at)); song.loopLength = song.barCount - song.loopStart;
        if (at !== song.loopStart) loss("loop", `Loop start rounded from bar ${at} to ${song.loopStart}.`);
    }
    for (const entry of report.losses) if (entry.bar !== null) entry.bar = Math.floor(entry.bar / (song.beatsPerBar * 24));
    loss("rounding", `24-part absolute grid maximum error ${maxRounding.toFixed(6)} tracker ticks; BPM ${song.bpm / 100}; duration drift ${(total * 60 / (song.bpm / 100) / 24 - tl.seconds).toFixed(6)} seconds.`);
    if(vrc6) loss("pitch", "VRC6 pitch effects use note-dependent 12-bit /16 pulse and /14 saw conversion, rounded to musical sequence steps and whole-semitone note pins; oscillator timer quantization follows in V1/V2.");
    return {song, report, origins, framesPerPart, held, sourceChannels: order, traversal: {subsong, rows:tl.rows.length,ticks:tl.ticks,seconds:tl.seconds,stop:tl.stop}};
}
