import {legacyScale, migrateScale} from "./scales";
import {migrateVolume,migratePan} from "./mixer";
import {songText} from "./song-metadata";
import {fixedParts, wireParts} from "./rhythm";
import {validateDpcmKit, type DpcmKit} from "./dpcm";
import {SAMPLE_BANK_KEY, validateSamples, type SampleEntry} from "./samples";
// MIT. Copyright (C) 2018 John Nesky.
// v16 container: compact lossless note units in the header, optional key 4
// preserves an independent editing grid and original playback cadence.
import {Config, Song, type NotePin, type Pattern} from "./legacy/model";
import {descriptor, deviceRegistry, type Modulator} from "./devices";
import {defaultState, deviceDescriptor, isMixer, Instrument, sanitizeModulators} from "./instrument";
import {BPM_KEY, BPM_MAX_CENTI, BPM_MIN_CENTI, legacyTempoCenti, nearestLegacyTempo, NES_FILTER_KEY} from "./song-params";
export const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
const alphabetCodes = [...alphabet].map(c => c.charCodeAt(0));
function put(bits: BitFieldWriter, n: number): void {
    if (n < 63) { bits.write(6, n); return; }
    bits.write(6, 63); n -= 63;
    do { const rest = Math.floor(n / 32); bits.write(6, (n & 31) | (rest ? 32 : 0)); n = rest; } while (n);
}
const width = (min: number, max: number): number => Math.ceil(Math.log2(max - min + 1));
/** Indexed modulator time clocks (wire order, append-only). 16 667 us = one NTSC frame. */
const timeOptions: readonly number[] = [...Config.pulseTickMsOptions.map(ms => ms * 1000), 16667];
/** Engine frame of a stored clock: a time that equals a legacy 2..20 ms step option, a tick clock or an out-of-range
 *  value is the canonical NTSC 16667 us; any other time within 800..1 Hz is the module's engine frame. Mirrors Rust. */
export function honouredFrameUs(clock: Modulator["clock"]): number {
    return "us" in clock && clock.us >= 1250 && clock.us <= 1_000_000 && !Config.pulseTickMsOptions.some(ms => ms * 1000 === clock.us) ? clock.us : 16667;
}
function writeMods(bits: BitFieldWriter, mods: Modulator[]): void {
    put(bits, mods.length);
    for (const m of mods) {
        put(bits, m.target);
        bits.write(1, 1); // time clock
        // A module engine frame other than NTSC 16 667 us (PAL, custom speeds) is a plain microsecond count.
        if (honouredFrameUs(m.clock) !== 16667) { bits.write(1, 0); put(bits, honouredFrameUs(m.clock)); }
        else { bits.write(1, 1); put(bits, timeOptions.indexOf(16667)); }
        bits.write(1, Number(m.preset !== undefined));
        if (m.preset !== undefined) put(bits, m.preset);
        else {
            put(bits, m.values.length); put(bits, m.loop === undefined ? 0 : m.loop + 1); put(bits, m.release === undefined ? 0 : m.release + 1);
            const t = deviceRegistry.mod_targets.find(t => t.key === m.target)!;
            for (const n of m.values) bits.write(width(t.min,t.max), n-t.min);
        }
    }
}
function writeDpcm(bits: BitFieldWriter, keys: DpcmKit): void {
    validateDpcmKit(keys); put(bits, keys.length);
    for (const k of keys) { bits.write(1,Number(k!==null)); if(!k)continue;
        put(bits,k.sound.entry); bits.write(1,Number("preset" in k.sound)); put(bits,"sound" in k.sound?k.sound.sound:k.sound.preset);
        bits.write(4,k.pitch); bits.write(4,k.quality); put(bits,((k.gain<<1)^(k.gain>>31))>>>0);
        bits.write(1,Number(k.loop)); put(bits,k.start===null?0:k.start+1);put(bits,k.trim_start);bits.write(1,Number(k.trim_end!==null));if(k.trim_end!==null)put(bits,k.trim_end);
    }
}
/** Song-param chunk: count, then (key, value) varints. A BPM equal to its header
 *  index's legacy value is implied by the header and not written. */
export interface SongParams { octave?: number; scale?: number; channelNames?: string[]; channelNumbers?: number[]; wideMixer?: boolean; name?: string; author?: string; fineVolume?: boolean; continuations?: boolean[][]; rhythm?: number; voicePartsPerBeat?: number; bpm: number;
 samples?: SampleEntry[]; instrumentMeta?: number[][][]; instrumentMode?: number; counts?: number[]; noteInstruments?: number[][][] }
function writeSongParams(bits: BitFieldWriter, params: SongParams): void {
    // Only params that differ from what the header / default implies, in key order.
    const name = songText(params.name) === "Untitled" ? "" : songText(params.name);
    const author = songText(params.author) === "Author" ? "" : songText(params.author);
    const bpm = params.bpm !== legacyTempoCenti(nearestLegacyTempo(params.bpm));
    const samples = params.samples?.length ? validateSamples(params.samples) : [];
    put(bits, Number(!!params.octave) + Number(params.scale !== undefined) + Number(bpm) + Number(samples.length > 0) + Number(!!params.counts) + Number(params.rhythm !== undefined) + Number(!!params.continuations) + Number(!!params.fineVolume) + Number(!!name) + Number(!!author) + Number(!!params.wideMixer) + Number(!!params.channelNames?.some(Boolean)) + Number(!!params.channelNumbers?.some(Boolean)));
    // Key 13: the numbers renamed channels keep (channel-names.ts); 0 = numbered automatically.
    if(params.channelNumbers?.some(Boolean)) {put(bits,13);for(const n of params.channelNumbers)put(bits,n);}
    if(params.octave) {put(bits,12);put(bits,params.octave+2);}
    if(params.scale !== undefined) {put(bits,11);put(bits,params.scale);}
    if(params.channelNames?.some(Boolean)) {put(bits,10);for(const name of params.channelNames){const bytes=new TextEncoder().encode(Array.from(name).slice(0,15).join(""));put(bits,bytes.length);for(const byte of bytes)bits.write(8,byte);}}
    if(params.wideMixer) {put(bits,9);put(bits,1);}
    // Absolute centi-BPM, independent of the descriptor minimum (wire compatibility).
    if (bpm) { put(bits, BPM_KEY); put(bits, params.bpm); }
    if(samples.length) { put(bits,SAMPLE_BANK_KEY); put(bits,samples.length); for(const e of samples) { put(bits,e.id); for(const text of [e.url,e.hash]) { const bytes=new TextEncoder().encode(text);put(bits,bytes.length);for(const byte of bytes)bits.write(8,byte); } } }
    if(params.counts) { put(bits,3); put(bits,params.instrumentMode ?? 1);
        params.counts.forEach((count,ci)=> { put(bits,count); for(const instruments of params.instrumentMeta![ci]) {put(bits,instruments.length);for(const i of instruments)put(bits,i);if(params.instrumentMode===4){const notes=params.noteInstruments![ci][params.instrumentMeta![ci].indexOf(instruments)];put(bits,notes.length);for(const i of notes)put(bits,i);}} });
    }
    if(params.rhythm !== undefined) {put(bits,4);put(bits,params.rhythm);put(bits,params.voicePartsPerBeat!);}
    if(params.fineVolume) {put(bits,6);put(bits,1);}
    if(params.continuations) {put(bits,5);for(const c of params.continuations)for(const flag of c)bits.write(1,Number(flag));}
    for(const [key,text] of [[7,name],[8,author]] as const) if(text) {const bytes=new TextEncoder().encode(text);put(bits,key);put(bits,bytes.length);for(const byte of bytes)bits.write(8,byte);}
}
export function encodeInstruments(instruments: readonly Instrument[], params: SongParams): string {
    params={...params,wideMixer:instruments.some(i=>i.volume!==0 || i.pan!==50)};
    const bits = new BitFieldWriter(); writeSongParams(bits, params);
    for (const i of instruments) {
        const d = deviceDescriptor(i.state.device), defaults = defaultState(d.key);
        const changed = d.params.filter(u => !isMixer(u.param) && !(u as {inert?: boolean}).inert && JSON.stringify(i.state.params[u.param]) !== JSON.stringify(defaults.params[u.param]));
        put(bits, d.key); bits.write(params.wideMixer?6:3, params.wideMixer?i.volume+25:0); bits.write(params.wideMixer?7:4, params.wideMixer?i.pan:4); bits.write(1, Number(i.muted)); put(bits, changed.length);
        for (const u of changed) {
            const p = descriptor(u.param), value = i.state.params[u.param]; put(bits, p.key);
            if (p.kind === "dpcm_kit") writeDpcm(bits, value as DpcmKit);
            else if (p.kind === "mods") writeMods(bits, sanitizeModulators(d.key, value as Modulator[]));
            else if (typeof value === "boolean") bits.write(1, Number(value));
            else if (typeof value === "number") put(bits, ((value << 1) ^ (value >> 31)) >>> 0);
            else { put(bits, value.length); for (const n of value as number[]) bits.write(width(u.min ?? p.min, u.max ?? p.max), n - (u.min ?? p.min)); }
        }
    }
    return String.fromCharCode(...bits.encodeBase64(alphabetCodes, []));
}
/** Caller owns the unchanged structural decoder. Only the whole chunk is padded. */
export function decodeInstruments(source: string, instruments: Instrument[], params: SongParams): number {
    let position = 0;
    const read = (count: number): number => {
        if (position + count > source.length * 6) throw new Error("Truncated v16");
        let result = 0;
        while (count--) {
            const n = alphabet.indexOf(source[Math.floor(position / 6)]);
            if (n < 0) throw new Error("Invalid base64");
            result = result * 2 + ((n >> (5 - position++ % 6)) & 1);
        }
        return result;
    };
    const get = (): number => {
        const first = read(6); if (first < 63) return first;
        let result = 0;
        for (let shift = 0; shift < 35; shift += 5) {
            const n = read(6);
            if (shift === 30 && (n & 28)) throw new Error("Varint overflow");
            result += (n & 31) * 2 ** shift;
            if (!(n & 32)) { if (result + 63 > 0xffffffff) throw new Error("Varint overflow"); return result + 63; }
        }
        throw new Error("Varint overflow");
    };
    const readMods = (device: number): Modulator[] => {
        const count = get(); if (count > deviceRegistry.mod_targets.length + 2) throw new Error("Too many modulators");
        const mods: Modulator[] = [];
        const byte = (): number => { const n = get(); if (n > 255) throw new Error("Expected u8"); return n; };
        for (let j = 0; j < count; j++) {
            const target = get(), t = deviceRegistry.mod_targets.find(t => t.key === target) ?? ([5, 6].includes(target) ? {min: -64, max: 63} : undefined);
            if (!t) throw new Error("Unknown modulator target");
            let clock: Modulator["clock"];
            if (!read(1)) clock = {tick: byte()};
            else { const indexed = read(1), n = get(); if (indexed && n >= timeOptions.length) throw new Error("Invalid time index"); clock = {us: indexed ? timeOptions[n] : n}; }
            const m: Modulator = {target, clock, values: []};
            if (read(1)) m.preset = byte();
            else {
                const len = get(); if (len < 1 || len > 64) throw new Error("Invalid modulator length");
                for (const key of ["loop", "release"] as const) { const n = get(); if (n > len) throw new Error("Invalid marker"); if (n) m[key] = n-1; }
                m.values = Array.from({length: len}, () => Math.min(t.max, read(width(t.min,t.max))+t.min));
            }
            mods.push(m);
        }
        return sanitizeModulators(device, mods);
    };
    const paramCount = get(), seen = new Set<number>();
    if (paramCount > 13) throw new Error("Unsupported song params");
    for (let j = 0; j < paramCount; j++) {
        const key = get();
        if ((key !== BPM_KEY && key !== NES_FILTER_KEY && key !== SAMPLE_BANK_KEY && key !== 3 && key !== 4 && key !== 5 && key !== 6 && key !== 7 && key !== 8 && key !== 9 && key !== 10 && key !== 11 && key !== 12 && key !== 13) || seen.has(key)) throw new Error("Unknown or duplicate song param"); seen.add(key);
        if(key===13) {params.channelNumbers=Array.from({length:(params as SongParams & {channelCount:number}).channelCount},()=>{const n=get();if(n>99)throw Error("Invalid channel number");return n;});continue;}
        if(key===12) {const octave=get();if(octave>4)throw Error("Invalid octave");params.octave=octave-2;continue;}
        if(key===11) {const scale=get();if(scale>=20)throw Error("Invalid scale");params.scale=scale;continue;}
        if(key===7 || key===8) {const len=get();if(len>256)throw Error("Song text too long");const text=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from({length:len},()=>read(8)));if(Array.from(text).length>64)throw Error("Song text too long");params[key===7?"name":"author"]=text;continue;}
        if(key===10) {params.channelNames=Array.from({length:(params as SongParams & {channelCount:number}).channelCount},()=>{const len=get();if(len>60)throw Error("Channel name too long");const text=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from({length:len},()=>read(8)));if(Array.from(text).length>15)throw Error("Channel name too long");return text;});continue;}
        if(key===9) {if(get()!==1)throw Error("Invalid mixer flag");params.wideMixer=true;continue;}
        if(key===6) {if(get()!==1)throw Error("Invalid fine volume flag");params.fineVolume=true;continue;}
        if(key===5) {params.continuations=Array.from({length:(params as SongParams & {channelCount:number}).channelCount},()=>Array.from({length:(params as SongParams & {patternCount:number}).patternCount},()=>read(1)===1));continue;}
        if(key===4) {const rhythm=get(),voice=get();if(![3,4,6,8,12,24].includes(rhythm)||![3,4,6,8,12,24].includes(voice))throw Error("Invalid rhythm");params.rhythm=rhythm;params.voicePartsPerBeat=voice;continue;}
        if(key===3) {
            const mode=get();if(mode>4)throw Error("Unsupported instrument mode"); params.instrumentMode=mode;
            params.counts=[];params.instrumentMeta=[];params.noteInstruments=[];
            for(let ci=0;ci<(params as SongParams & {channelCount:number}).channelCount;ci++) {
                const count=get();if(count<1||count>(params as SongParams & {maxCount:number}).maxCount||count>(mode===0?1:mode===3?4:10))throw Error("Invalid instrument count");params.counts.push(count);
                const noteLists:number[][]=[];params.noteInstruments.push(noteLists);
                params.instrumentMeta.push(Array.from({length:(params as SongParams & {patternCount:number}).patternCount},()=> {const len=get();if(len<1||len>(mode===2?4:1))throw Error("Invalid layer count");const list=Array.from({length:len},()=>get());if(list.some(i=>i>=count)||new Set(list).size!==len)throw Error("Invalid pattern instruments");if(mode===4){const len=get();if(len>4096)throw Error("Too many notes");const notes=Array.from({length:len},()=>get());if(notes.some(i=>i>=count))throw Error("Invalid note instrument");noteLists.push(notes);}return list;}));
            } continue;
        }
        if(key===SAMPLE_BANK_KEY) {
            const count=get();if(count>64)throw new Error("Too many samples");
            params.samples=validateSamples(Array.from({length:count},()=>{const id=get();const text=()=>{const len=get();if(len>8192)throw new Error("Sample text too long");return new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from({length:len},()=>read(8)));};return {id,url:text(),hash:text()};}));continue;
        }
        const value = get();
        if (key === BPM_KEY) {
            if (value < BPM_MIN_CENTI || value > BPM_MAX_CENTI) throw new Error("Song param out of range");
            params.bpm = value;
        } // Key 1 is retired: its value is consumed and ignored.
    }
    for (const i of instruments) {
        const d = deviceDescriptor(get()); i.state = defaultState(d.key); i.stash.clear();
        i.volume = params.wideMixer ? Math.min(50,read(6))-25 : migrateVolume(Math.min(5,read(3))); i.pan = params.wideMixer ? Math.min(100,read(7)) : migratePan(Math.min(8,read(4))); i.muted = !!read(1);
        const count = get(), seen = new Set<number>();
        if (count > d.params.length) throw new Error("Invalid parameter count");
        for (let j = 0; j < count; j++) {
            const key = get(), u = d.params.find(u => !isMixer(u.param) && descriptor(u.param).key === key);
            if (!u || seen.has(key)) throw new Error("Unknown or duplicate parameter"); seen.add(key);
            const p = descriptor(u.param), min = u.min ?? p.min, max = u.max ?? p.max;
            if (p.kind === "dpcm_kit") {
                const count=get();if(count>85)throw Error("Invalid DPCM kit");
                const keys:DpcmKit=[];
                for(let j=0;j<count;j++) {if(!read(1)){keys.push(null);continue;}
                    const entry=get(),preset=!!read(1),index=get(),pitch=read(4),quality=read(4),g=get(),gain=(g>>>1)^-(g&1),loop=!!read(1),start=get(),trim_start=get(),trim_end=read(1)?get():null;
                    if(start>128)throw Error("Invalid DPCM start");
                    keys.push({sound:preset?{entry,preset:index}:{entry,sound:index},pitch,quality,gain,loop,start:start?start-1:null,trim_start,trim_end});
                }
                i.state.params[u.param]=validateDpcmKit(keys);
            }
            else if (p.kind === "mods") i.state.params[u.param] = readMods(d.key);
            else if (p.kind === "bool") i.state.params[u.param] = !!read(1);
            else if (p.kind === "sequence") {
                const len = get(); if (len > (p.length ?? 64)) throw new Error("Sequence too long");
                i.state.params[u.param] = Array.from({length: len}, () => Math.min(max, read(width(min, max)) + min));
            } else { const n = get(); i.state.params[u.param] = Math.max(min, Math.min(max, (n >>> 1) ^ -(n & 1))); }
        }
    }
    return Math.ceil(position / 6);
}
export interface ContainerSong {
 name?: string; author?: string; octave?: number;
 rhythm?: number; voicePartsPerBeat?: number;
 samples?: SampleEntry[];
 instrumentMode?: 0 | 1 | 2 | 3 | 4;
 pitchChannelCount: number; drumChannelCount: number; scale: number; key: number;
 loopStart: number; loopLength: number; /** centi-BPM */ bpm: number; reverb: number; beatsPerBar: number;
 barCount: number; patternsPerChannel: number; instrumentsPerChannel: number; partsPerBeat: number;
 channels: {name?: string; number?: number; octave: number; instruments: Instrument[]; bars: number[]; patterns: (Pattern & {instruments?: number[]})[]}[];
 getChannelCount(): number; getChannelIsDrum(channel: number): boolean;
}
/** Structural v15 parsing has no instrument payload; instrument storage stays generic. */
export function readContainer(input: string): ContainerSong {
    const source = input.replace(/^[\x00-\x20]*#?c?/, ""); // the "c" ChippedBox link marker is optional here
    if (source[0] !== "g" || source[1] !== "n" || source.length < 30) throw new Error("Invalid v16 header");
    const channels = alphabet.indexOf(source[2]) + alphabet.indexOf(source[3]);
    if (channels < 1 || channels > 16) throw new Error("Invalid channel count");
    const end = 30 + channels, header = "f" + source.slice(1, end);
    const structure = new Song(header);
    const instruments = structure.channels.flatMap(c => c.instruments.map(() => new Instrument()));
    const params = {bpm: legacyTempoCenti(structure.tempo), channelCount: channels, patternCount: structure.patternsPerChannel, maxCount:structure.instrumentsPerChannel} as SongParams & {channelCount:number;patternCount:number;maxCount:number};
    const consumed = decodeInstruments(source.slice(end), instruments, params), body = source.slice(end + consumed);
    if (body[0] !== "b") throw new Error("Invalid v16 structure");
    structure.fromBase64String(header + body, params.fineVolume ? 4 : 2);
    for(const c of structure.channels)for(const p of c.patterns)for(const n of p.notes)for(const pin of n.pins)pin.volume *= params.fineVolume ? 1 : 5;
    if(params.instrumentMode===4)structure.channels.forEach((c,ci)=>c.patterns.forEach((p,pi)=>{if(p.notes.length!==params.noteInstruments![ci][pi].length)throw Error("Invalid note instrument count");}));
    structure.channels.forEach((c,ci)=>c.patterns.forEach((p,pi)=>{if(params.continuations?.[ci]?.[pi] && p.notes[0]?.start!==0)throw Error("Invalid continuation note");}));
    let index = 0;
    const {tempo: _tempo, ...rest} = structure;
    const decodedChannels = structure.channels.map((c,ci)=> ({...c, name:params.channelNames?.[ci] ?? "", number:params.channelNames?.[ci] ? params.channelNumbers?.[ci] ?? 0 : 0, instruments:c.instruments.map(()=>instruments[index++]).slice(0,params.counts?.[ci] ?? c.instruments.length), patterns:c.patterns.map((p,pi)=>Object.assign(p,{instruments:params.instrumentMeta?.[ci]?.[pi] ?? [p.instrument],notes:p.notes.map((n,ni)=>({...n,...(n.start===0 && params.continuations?.[ci]?.[pi]?{continuesLastPattern:true}:{}),...(params.instrumentMode===4?{instrument:params.noteInstruments![ci][pi][ni]}:{})}))}))}));
    return fixedParts({...rest, octave:params.octave ?? 0, scale:params.scale ?? migrateScale(structure.scale), name:params.name ?? "", author:params.author ?? "", rhythm:params.rhythm ?? structure.partsPerBeat, voicePartsPerBeat:params.voicePartsPerBeat ?? structure.partsPerBeat, bpm: params.bpm, samples: params.samples ?? [], instrumentMode: (params.instrumentMode ?? 1) as 0|1|2|3|4, channels: decodedChannels,
        getChannelCount() { return this.pitchChannelCount + this.drumChannelCount; },
        getChannelIsDrum(channel: number) { return channel >= this.pitchChannelCount; }});
}
	class BitFieldWriter {
		private _bits: number[] = [];
		
		public write(bitCount: number, value: number): void {
			bitCount--;
			while (bitCount >= 0) {
				this._bits.push((value >>> bitCount) & 1);
				bitCount--;
			}
		}
		
		public writeLongTail(minValue: number, minBits: number, value: number): void {
			if (value < minValue) throw new Error("value out of bounds");
			value -= minValue;
			let numBits: number = minBits;
			while (value >= (1 << numBits)) {
				this._bits.push(1);
				value -= 1 << numBits;
				numBits++;
			}
			this._bits.push(0);
			while (numBits > 0) {
				numBits--;
				this._bits.push((value >>> numBits) & 1);
			}
		}
		
		public writePartDuration(value: number): void {
			this.writeLongTail(1, 2, value);
		}
		
		public writePinCount(value: number): void {
			this.writeLongTail(1, 0, value);
		}
		
		public writePitchInterval(value: number): void {
			if (value < 0) {
				this.write(1, 1); // sign
				this.writeLongTail(1, 3, -value);
			} else {
				this.write(1, 0); // sign
				this.writeLongTail(1, 3, value);
			}
		}
		
		// Appends in place: copying the whole array per call made encoding quadratic in song size.
		public concat(other: BitFieldWriter): void {
			const bits = this._bits, add = other._bits;
			for (let i = 0; i < add.length; i++) bits.push(add[i]);
		}
		
		public encodeBase64(base64IntToCharCode: ReadonlyArray<number>, buffer: number[]): number[] {
			for (let i: number = 0; i < this._bits.length; i += 6) {
				const value: number = (this._bits[i] << 5) | (this._bits[i+1] << 4) | (this._bits[i+2] << 3) | (this._bits[i+3] << 2) | (this._bits[i+4] << 1) | this._bits[i+5];
				buffer.push(base64IntToCharCode[value]);
			}
			return buffer;
		}
		
		public lengthBase64(): number {
			return Math.ceil(this._bits.length / 6);
		}
	}
	
		function writeRawContainer(this: ContainerSong): string {
			const fineVolume = this.channels.some(c=>c.patterns.some(p=>p.notes.some(n=>n.pins.some(pin=>pin.volume%5!==0))));
            const count = Math.max(...this.channels.map(c=>c.instruments.length));
            const meta = (this.instrumentMode ?? 1)!==1 || this.channels.some(c=>c.instruments.length!==count || c.patterns.some(p=>(p.instruments?.length ?? 1)>1));
            let bits: BitFieldWriter;
			let buffer: number[] = [];
			
			const base64IntToCharCode: ReadonlyArray<number> = alphabetCodes;
			
			buffer.push(base64IntToCharCode[16]);
			buffer.push(110, base64IntToCharCode[this.pitchChannelCount], base64IntToCharCode[this.drumChannelCount]);
			buffer.push(115, base64IntToCharCode[legacyScale(this.scale)]);
			buffer.push(107, base64IntToCharCode[this.key]);
			buffer.push(108, base64IntToCharCode[this.loopStart >> 6], base64IntToCharCode[this.loopStart & 0x3f]);
			buffer.push(101, base64IntToCharCode[(this.loopLength - 1) >> 6], base64IntToCharCode[(this.loopLength - 1) & 0x3f]);
			buffer.push(116, base64IntToCharCode[nearestLegacyTempo(this.bpm)]);
			buffer.push(109, base64IntToCharCode[this.reverb]);
			buffer.push(97, base64IntToCharCode[this.beatsPerBar - 1]);
			buffer.push(103, base64IntToCharCode[(this.barCount - 1) >> 6], base64IntToCharCode[(this.barCount - 1) & 0x3f]);
			buffer.push(106, base64IntToCharCode[this.patternsPerChannel - 1]);
			buffer.push(105, base64IntToCharCode[count - 1]);
			buffer.push(114, base64IntToCharCode[Config.partCounts.indexOf(this.partsPerBeat)]);
			
			buffer.push(111);
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) {
				buffer.push(base64IntToCharCode[this.channels[channel].octave]);
			}
			
            buffer.push(...encodeInstruments(this.channels.flatMap(c => Array.from({length:count},(_,i)=>c.instruments[i] ?? new Instrument())), {...(migrateScale(legacyScale(this.scale))!==this.scale?{scale:this.scale}:{}),octave:this.octave,channelNames:this.channels.map(c=>c.name ?? ""), channelNumbers:this.channels.map(c=>c.name ? c.number ?? 0 : 0), name:this.name, author:this.author, fineVolume, bpm: this.bpm, samples: this.samples, ...(this.channels.some(c=>c.patterns.some(p=>p.notes.some(n=>n.start===0&&n.continuesLastPattern)))?{continuations:this.channels.map(c=>c.patterns.map(p=>p.notes.some(n=>n.start===0&&n.continuesLastPattern)))}:{}), ...((this.rhythm ?? this.partsPerBeat)!==this.partsPerBeat || (this.voicePartsPerBeat ?? this.partsPerBeat)!==this.partsPerBeat ? {rhythm:this.rhythm ?? this.partsPerBeat,voicePartsPerBeat:this.voicePartsPerBeat ?? this.partsPerBeat}:{}), ...(meta ? {noteInstruments:this.channels.map(c=>c.patterns.map(p=>p.notes.map(n=>(n as {instrument?:number}).instrument ?? p.instrument))), instrumentMode:this.instrumentMode, counts:this.channels.map(c=>c.instruments.length), instrumentMeta:this.channels.map(c=>c.patterns.map(p=>p.instruments ?? [p.instrument]))} : {})}).split("").map(c => c.charCodeAt(0)));

			buffer.push(98);
			bits = new BitFieldWriter();
			let neededBits: number = 0;
			while ((1 << neededBits) < this.patternsPerChannel + 1) neededBits++;
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) for (let i: number = 0; i < this.barCount; i++) {
				bits.write(neededBits, this.channels[channel].bars[i]);
			}
			bits.encodeBase64(base64IntToCharCode, buffer);
			
			buffer.push(112);
			bits = new BitFieldWriter();
			let neededInstrumentBits: number = 0;
			while ((1 << neededInstrumentBits) < count) neededInstrumentBits++;
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) {
				const isDrum: boolean = this.getChannelIsDrum(channel);
				const octaveOffset: number = isDrum ? 0 : this.channels[channel].octave * 12;
				let lastPitch: number = (isDrum ? 4 : 12) + octaveOffset;
				const recentPitches: number[] = isDrum ? [4,6,7,2,3,8,0,10] : [12, 19, 24, 31, 36, 7, 0];
				const recentShapes: string[] = [];
				for (let i: number = 0; i < recentPitches.length; i++) {
					recentPitches[i] += octaveOffset;
				}
				for (const p of this.channels[channel].patterns) {
					bits.write(neededInstrumentBits, p.instrument);
					
					if (p.notes.length > 0) {
						bits.write(1, 1);
						
						let curPart: number = 0;
						for (const t of p.notes) {
							if (t.start > curPart) {
								bits.write(2, 0); // rest
								bits.writePartDuration(t.start - curPart);
							}
							
							const shapeBits: BitFieldWriter = new BitFieldWriter();
							
							// 0: 1 pitch, 10: 2 pitches, 110: 3 pitches, 111: 4 pitches
							for (let i: number = 1; i < t.pitches.length; i++) shapeBits.write(1,1);
							if (t.pitches.length < 4) shapeBits.write(1,0);
							
							shapeBits.writePinCount(t.pins.length - 1);
							
							shapeBits.write(fineVolume ? 4 : 2, t.pins[0].volume / (fineVolume ? 1 : 5)); // volume
							
							let shapePart: number = 0;
							let startPitch: number = t.pitches[0];
							let currentPitch: number = startPitch;
							const pitchBends: number[] = [];
							for (let i: number = 1; i < t.pins.length; i++) {
								const pin: NotePin = t.pins[i];
								const nextPitch: number = startPitch + pin.interval;
								if (currentPitch != nextPitch) {
									shapeBits.write(1, 1);
									pitchBends.push(nextPitch);
									currentPitch = nextPitch;
								} else {
									shapeBits.write(1, 0);
								}
								shapeBits.writePartDuration(pin.time - shapePart);
								shapePart = pin.time;
								shapeBits.write(fineVolume ? 4 : 2, pin.volume / (fineVolume ? 1 : 5));
							}
							
							const shapeString: string = String.fromCharCode.apply(null, shapeBits.encodeBase64(base64IntToCharCode, []));
							const shapeIndex: number = recentShapes.indexOf(shapeString);
							if (shapeIndex == -1) {
								bits.write(2, 1); // new shape
								bits.concat(shapeBits);
							} else {
								bits.write(1, 1); // old shape
								bits.writeLongTail(0, 0, shapeIndex);
								recentShapes.splice(shapeIndex, 1);
							}
							recentShapes.unshift(shapeString);
							if (recentShapes.length > 10) recentShapes.pop();
							
							const allPitches: number[] = t.pitches.concat(pitchBends);
							for (let i: number = 0; i < allPitches.length; i++) {
								const pitch: number = allPitches[i];
								const pitchIndex: number = recentPitches.indexOf(pitch);
								if (pitchIndex == -1) {
									let interval: number = 0;
									let pitchIter: number = lastPitch;
									if (pitchIter < pitch) {
										while (pitchIter != pitch) {
											pitchIter++;
											if (recentPitches.indexOf(pitchIter) == -1) interval++;
										}
									} else {
										while (pitchIter != pitch) {
											pitchIter--;
											if (recentPitches.indexOf(pitchIter) == -1) interval--;
										}
									}
									bits.write(1, 0);
									bits.writePitchInterval(interval);
								} else {
									bits.write(1, 1);
									bits.write(3, pitchIndex);
									recentPitches.splice(pitchIndex, 1);
								}
								recentPitches.unshift(pitch);
								if (recentPitches.length > 8) recentPitches.pop();
								
								if (i == t.pitches.length - 1) {
									lastPitch = t.pitches[0];
								} else {
									lastPitch = pitch;
								}
							}
							curPart = t.end;
						}
						
						if (curPart < this.beatsPerBar * this.partsPerBeat) {
							bits.write(2, 0); // rest
							bits.writePartDuration(this.beatsPerBar * this.partsPerBeat - curPart);
						}
					} else {
						bits.write(1, 0);
					}
				}
			}
			let stringLength: number = bits.lengthBase64();
			let digits: number[] = [];
			while (stringLength > 0) {
				digits.unshift(base64IntToCharCode[stringLength & 0x3f]);
				stringLength = stringLength >> 6;
			}
			buffer.push(base64IntToCharCode[digits.length]);
			Array.prototype.push.apply(buffer, digits); // append digits to buffer.
			bits.encodeBase64(base64IntToCharCode, buffer);
			
			// HACK: This breaks for strings longer than 65535. 
			if (buffer.length >= 65535) throw new Error("Song hash code too long.");
			return String.fromCharCode.apply(null, buffer);
		}
		

/** Every ChippedBox song link is "c" + the v16 container ("g…"). */
export function writeContainer(this: ContainerSong): string { return "c" + writeRawContainer.call(wireParts(this)); }
