// SPDX-License-Identifier: MIT
// Sound mapping from the clean-room workspace converters, independent of fixtures.
import { Instrument, makeNote, type Note, type NotePin } from "../../model";
import { DAC_LOAD_ENTRY, type DpcmKey } from "../../model/dpcm";
import type { Modulator } from "../../model/devices";
import type { FtmModule } from "./types";
import type { Held, ImportCategory } from "./convert";
import * as macro from "./macros";
import * as pitch from "./pitch";
import { periodLanes, writtenSequences } from "./writes";
import { cents, cost, LOST_CENTS, type Bend } from "./bends";
export function mapSound(m: FtmModule, notes: Held[], c: number, transpose: number, fpp: number, sim: ReturnType<typeof pitch.simulate> | null,
    loss: (category: ImportCategory, message: string, channel?: number | null, bar?: number | null) => void) {
    const instruments: Instrument[] = [], origins: {ft:number; state:Instrument["state"]; variant:unknown}[] = [], variants = new Map<string,number>();
    const warned = new Set<string>();
    const warn = (category: ImportCategory, message: string) => { if (!warned.has(message)) { warned.add(message); loss(category,message,c); } };
    // DAC loads and sample cuts take DPCM keys the module's own samples leave free.
    const extra = new Map<number, DpcmKey | null>();
    if (c === 4) {
        const used = new Set([...notes.filter(n => n.dac === undefined && !n.cut).map(n => n.pitch), ...m.instruments.flatMap(i => i.dpcm.map(a => a.note))]);
        const keys = new Map<string, number>();
        for (const n of notes) {
            if (n.dac === undefined && !n.cut) continue;
            const name = n.cut ? "cut" : String(n.dac);
            let key = keys.get(name);
            if (key === undefined) {
                key = 0; while (used.has(key)) key++;
                if (key > 84) { warn("capacity", "No DPCM key is left for a DAC load."); key = 84; }
                used.add(key); keys.set(name, key);
                extra.set(key, n.cut ? null : {sound:{entry:DAC_LOAD_ENTRY,sound:0},pitch:15,quality:15,gain:0,loop:false,start:n.dac!,trim_start:0,trim_end:null});
            }
            n.pitch = key;
        }
    }
    for (const n of notes) {
        const ft = m.instruments.find(i => i.index === n.ft), ins = new Instrument(); ins.setTypeAndReset(c === 3 ? 2 : 3);
        if (c >= 5) ins.switchDevice(5);
        for (const [id,value] of Object.entries({transition:0,effect:0,chorus:0,filter:0})) if (id in ins.state.params) ins.setParam(id,value);
        if (c === 3) { ins.setParam("noise_type",1); ins.setParam("noise_mode",1); }
        else { ins.setParam("pulse_nes_accurate",true); if (c === 2 || c === 7) ins.setParam("pulse_waveform",1); }
        if (n.sweep) for (const [id,value] of Object.entries({sweep_enable:true,sweep_negate:!!n.sweep[0],sweep_period:n.sweep[1],sweep_shift:n.sweep[2],sweep_channel:c})) ins.setParam(id,value);
        if (c === 4) {
            ins.switchDevice(4); ins.setParam("pulse_waveform",2); ins.setParam("transition",0); ins.setParam("chorus",0);
            const kit: (DpcmKey | null)[] = Array.from({length:85}, (_,note) => {
                const a=ft?.dpcm.find(a=>a.note===note);
                return a && m.samples.slice(0,64).some(s=>s.index===a.sample) ? {sound:{entry:a.sample,sound:0},pitch:a.pitch,quality:15,gain:0,loop:a.loop,start:a.delta<0?null:a.delta,trim_start:0,trim_end:null} : null;
            });
            for (const [key,entry] of extra) kit[key] = entry;
            ins.setParam("dpcm_kit",kit);
        }
        let mods: Modulator[] = [];
        if (!ft && n.dac === undefined && !n.cut) warn("sequence", `Missing FT instrument ${n.ft}; default sound used.`);
        if (ft && c === 4) for (const ref of ft.sequences.filter(s=>s.enabled)) warn("sequence", `FT instrument ${ft.index}: ${ref.type} is not applied to DPCM triggers.`);
        if (ft && c !== 4) {
            // Validate each source separately so one unsupported sequence cannot erase others.
            for (const ref of ft.sequences.filter(s => s.enabled)) {
                if (c === 2 && ref.type === "duty" || c === 3 && ["pitch","hiPitch"].includes(ref.type)) { warn("sequence", `FT instrument ${ft.index}: ${ref.type} has no mapping on this device.`); continue; }
                try {
                    const selected = {...ft,sequences: ft.sequences.filter(s => s.type === ref.type)};
                    mods.push(...macro.macros(m,selected,c,0,n.written,c<3 || c>=5).filter(x => ![3,4].includes(x.target)) as Modulator[]);
                } catch (e) { warn("sequence", `FT instrument ${ft.index} ${ref.type}: ${String(e)}`); }
            }
            if (transpose) {
                const arp=mods.find(x=>x.target===7);
                if(arp) arp.values=arp.values.map(v=>v+transpose);
                else mods.push({target:7,clock:{us:macro.frameUs(m)},values:[transpose]});
            }
        }
        const envelopeRef = ft?.sequences.find(s => s.enabled && s.type === "volume"), envelope = c<5 && envelopeRef && m.sequences.find(s => s.chip === macro.namespace(ft) && s.type === "volume" && s.index === envelopeRef.index && s.release >= 0);
        if (envelope && c !== 4) mods = mods.filter(x => x.target !== 2);
        let fixed = c < 3 || c >= 5 ? macro.fixedSequence(m,ft) : null;
        if(fixed && macro.nativeFixed(fixed,c)) fixed=null; // native Fixed arpeggio lane (key 11); only release-marker/oversized ones are baked into pins
        if(c>=5 && (n.writes?.length || n.releaseTick!==undefined)) { fixed=null; mods=mods.filter(x=>x.target!==11 && x.target!==12); } // scheduled lane owns these offsets
        if(fixed && (fixed.values.length>64 || fixed.loop < -1 || fixed.loop >= fixed.values.length || fixed.release < -1 || fixed.release >= fixed.values.length)) {
            warn("sequence", `FT instrument ${n.ft}: invalid or oversized Fixed arpeggio omitted.`); fixed=null;
        }
        let pins: NotePin[] = [{time:0,interval:0,volume:n.volumes[0].volume}];
        let current = pins[0].volume;
        for (const v of n.volumes) {
            const time = v.part-n.start; if (time < 1 || time >= n.end-n.start || v.volume === current) continue;
            if (time-1 > pins[pins.length-1].time) pins.push({time:time-1,interval:0,volume:current});
            if (time > pins[pins.length-1].time) { pins.push({time,interval:0,volume:v.volume}); current=v.volume; }
        }
        pins.push({time:n.end-n.start,interval:0,volume:current});
        const a = {tick:n.tick,part:n.start,ft:n.written};
        let bend: Bend | undefined, pinned: {pins: NotePin[]; errors: number[]} | undefined;
        if (sim && ft && n.sweep) {
            // The sweep unit moves the period from here; only the starting period is written.
            const x = sim.samples[n.tick], offset = Math.max(0,Math.min(sim.maxPeriod,x.period+pitch.effectOffset(x))) - sim.timer(n.written);
            if (offset) mods = mods.filter(x => x.target !== 9 && x.target !== 10).concat(periodLanes([offset], macro.frameUs(m)));
        } else if (sim && ft) {
            const basePins = pins;
            const arpRef = ft.sequences.find(s => s.enabled && s.type === "arpeggio");
            const arpeggio = arpRef && m.sequences.find(s => s.chip === macro.namespace(ft) && s.type === "arpeggio" && s.index === arpRef.index && s.setting === 0 && s.values.some(v => v));
            const arpAt = arpeggio ? (age: number) => {
                if (arpeggio.release >= 0) return macro.releaseVolumeAt(arpeggio,age,n.releaseTick===undefined?undefined:n.tick+age-n.releaseTick);
                const {values, loop} = arpeggio;
                return values[loop >= 0 && age >= values.length ? loop+(age-loop)%(values.length-loop) : Math.min(age,values.length-1)];
            } : undefined;
            pins = pitch.pins(sim,a,n.end-n.start,n.endTick,basePins,false,arpAt);
            const candidate = pitch.pins(sim,a,n.end-n.start,n.endTick,basePins,true,arpAt);
            const frames = sim.samples.slice(n.tick,Math.min(n.endTick,Math.round(n.end*fpp)));
            const timers = frames.map(x => Math.max(0,Math.min(sim.maxPeriod,x.period+pitch.effectOffset(x))));
            const errors = timers.map((timer,i) => {
                const t = Math.max(0,Math.min(candidate[candidate.length-1].time,(n.tick+i)/fpp-n.start));
                let j=0; while(j+1<candidate.length && candidate[j+1].time<=t) j++;
                const l=candidate[j],r=candidate[Math.min(j+1,candidate.length-1)];
                const actual=l.interval+(r.time===l.time?0:(r.interval-l.interval)*(t-l.time)/(r.time-l.time));
                const arp = arpAt ? arpAt(i) : 0, from = sim.timer(n.written+arp);
                const to = arp ? Math.max(0,Math.min(sim.maxPeriod,from+timer-sim.timer(n.written))) : timer;
                return Math.abs(100*(actual-12*Math.log2((from+1)/(to+1))));
            });
            if (Math.max(0,...errors)<=LOST_CENTS) pins=candidate;
            else {
                // Whole-semitone pins cannot follow it: leave the effect offsets for the period lanes.
                const fx = timers.map((timer,i) => timer-frames[i].period), period = sim.timer(n.written);
                if (fx.some(v => v !== 0)) {
                    bend = {fx, period};
                    // Pins can also stand in for a move of most of a semitone or more.
                    if (fx.some(v => cents(period,v) >= 75) && cost(errors) < cost(fx.map(v => cents(period,v)))) pinned = {pins:candidate, errors};
                }
            }
        }
        const finish = (source: NotePin[]) => {
            let pins = source;
            if (envelope && c !== 4 || fixed) {
                const source=pins; pins=[];
                for(let time=0;time<=n.end-n.start;time++) {
                    const tick=Math.max(n.tick,Math.min(n.endTick-1,Math.round((n.start+time)*fpp)));
                    let j=0;while(j+1<source.length&&source[j+1].time<=time)j++;
                    const l=source[j],r=source[Math.min(j+1,source.length-1)],f=r.time===l.time?0:(time-l.time)/(r.time-l.time);
                    let volume=Math.round(l.volume+(r.volume-l.volume)*f);
                    if(envelope && c!==4) {
                        let v=n.volumes[0].volume; for(const w of n.volumes)if(w.part<=n.start+time)v=w.volume;
                        const value=macro.releaseVolumeAt(envelope,tick-n.tick,n.releaseTick===undefined?undefined:tick-n.releaseTick);
                        volume=c===2?(value>0&&v>0?15:0):macro.ftLevel(v,value);
                    }
                    const offset=fixed?macro.fixedIntervalAt(fixed,tick-n.tick,n.written,n.releaseTick===undefined?undefined:tick-n.releaseTick):0;
                    pins.push({time,interval:Math.round(l.interval+(r.interval-l.interval)*f)+offset,volume});
                }
            }
            return pins.filter((p,i,a)=>i===0||i===a.length-1||p.interval!==a[i-1].interval||p.interval!==a[i+1].interval||p.volume!==a[i-1].volume||p.volume!==a[i+1].volume);
        };
        if(n.duty!==undefined && c!==2 && c!==4 && c!==7) mods=mods.filter(x=>x.target!==(c===3?8:1)).concat([{target:c===3?8:1,clock:{us:macro.frameUs(m)},values:[n.duty & (c===3?1:c>=5?7:3)]}]);
        // Saw Vxx: an instrument duty sequence overrides it (FamiTracker effect docs).
        if(n.duty!==undefined && c===7 && !ft?.sequences.some(s=>s.enabled&&s.type==="duty")) mods=mods.concat([{target:macro.SAW_HIGH_TARGET,clock:{us:macro.frameUs(m)},values:[n.duty&1]}]);
        if(c>=5) mods=writtenSequences(m,n,c,mods,transpose,message=>warn("sequence",message));
        // An all-V00 saw lane is the default sound: leave it out.
        mods=mods.filter(x=>x.target!==macro.SAW_HIGH_TARGET || x.values.some(v=>v!==0));
        mods.sort((a,b)=>a.target-b.target);
        ins.setParam("modulators",mods);
        if(JSON.stringify(ins.state.params.modulators)!==JSON.stringify(mods)) warn("sequence", `FT instrument ${n.ft}: device range/capacity normalization changed a sequence.`);
        const key=JSON.stringify([n.ft,ins.state]); let slot=variants.get(key);
        if(slot===undefined) {
            if(instruments.length>=10) { slot=0; n.substituted=true; warn("capacity", `FT instrument ${n.ft}: normalized variant exceeds the 10-instrument cap; slot 0 substituted.`); }
            else { slot=instruments.length; instruments.push(ins); origins.push({ft:n.ft,state:structuredClone(ins.state),variant:mods}); variants.set(key,slot); }
        }
        n.slot=slot;
        const mapped = (source: NotePin[]) => {
            const pins=finish(source), initial=pins[0].interval, note: Note=makeNote(n.pitch+initial,0,n.end-n.start,pins[0].volume);
            note.instrument=slot;note.pins=pins.map(p=>({...p,interval:p.interval-initial}));return note;
        };
        n.mapped=mapped(pins);
        n.bend=bend && {...bend, ...(pinned ? {pinned:{note:mapped(pinned.pins), errors:pinned.errors}} : {})};
    }
    if(!instruments.length) {
        const ins=new Instrument();ins.setTypeAndReset(c===3?2:3);
        if(c>=5) {ins.switchDevice(5);ins.setParam("pulse_waveform",c===7?1:0);}
        instruments.push(ins);origins.push({ft:0,state:structuredClone(ins.state),variant:null});
    }
    return {instruments,origins};
}
