import {scaleNames, jsonScale} from "./scales";
import {migrateVolume,migratePan,oldVolume} from "./mixer";
import {wireParts} from "./rhythm";
import {validateDpcmKit} from "./dpcm";
import {validateSamples, importSampleList} from "./samples";
// MIT. Mod-compatible public JSON. Historical imports stay in legacy/json.ts.
import {deviceRegistry, descriptor, type ParamDescriptor, type ParamValue, type JsonBinding, type Modulator} from "./devices";
import {Instrument, defaultState, isMixer, sanitizeModulators} from "./instrument";
import {exportLegacyJson, importLegacyJson} from "./legacy/json";
import {Config} from "./legacy/model";
import type {ContainerSong} from "./container";
import {honouredFrameUs} from "./container";
import {BPM_MAX_CENTI, BPM_MIN_CENTI, centiFromBpm} from "./song-params";
type Obj = Record<string, any>;
// Sorted object keys give Rust and TS the same compact JSON bytes.
const canonical = (v: any): any => Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const obj = (v: any): Obj => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const arr = (v: any): any[] => Array.isArray(v) ? v : [];
const clamp = (n: number, min: number, max: number): number => Math.max(min,Math.min(max,n));
const number = (v: any, fallback = 0): number => typeof v === "number" && Number.isFinite(v) ? v : fallback;
function get(v: any, path: string): any { for(const k of path.split('.')) v=v?.[k]; return v; }
function put(v: Obj, path: string, value: any): void {
    const keys=path.split('.'); keys.forEach((k,i)=> {if(i===keys.length-1)v[k]=value;else v=v[k]??=(/^\d+$/.test(keys[i+1])?[]:{});});
}
const nearest = (xs: readonly number[], n: number): number => xs.reduce((best,x,i)=>Math.abs(x-n)<Math.abs(xs[best]-n)?i:best,0);
function transform(n: number, kind: string, device: number, write: boolean): number {
    const duties=arr((deviceRegistry.devices.find(d=>d.key===device)!.json as Obj).duties) as number[];
    switch(kind) {
        case "bbVolume": return write?(5-n)*20:Math.round(5-n/20);
        case "pan100": return write?(n-4)*25:Math.round(n/25+4);
        case "firstPulseRatio":
        case "pulseRatio": return write?duties[n]:nearest(duties,n);
        case "tickMs": return write?Config.pulseTickMsOptions[n]:nearest(Config.pulseTickMsOptions,n);
        case "pitchSequence": return write?(n-8)/8:Math.round(n*8+8);
        case "hiPitchSequence": return write?n-12:Math.round(n+12);
        case "percent": return write?n*100/3:Math.round(n*3/100);
        default: return write?n:Math.round(n);
    }
}
function encode(value: ParamValue, b: JsonBinding, device: number): any {
    if(Array.isArray(value)) return b.transform==="firstPulseRatio"?transform((value as number[])[0],b.transform,device,true):(value as number[]).map(n=>transform(n,b.transform,device,true));
    if(typeof value==="boolean") return value;
    return b.labels.length?b.labels[value]??b.labels[b.default_on_unknown]:transform(value,b.transform,device,true);
}
function decode(value: any, b: JsonBinding, p: ParamDescriptor, device: number, losses: string[], path: string): ParamValue | undefined {
    if(value===undefined) return undefined;
    if(p.kind==="dpcm_kit") return validateDpcmKit(value);
    if(p.kind==="bool") { if(typeof value==="boolean")return value; }
    else if(p.kind==="sequence"&&b.transform==="firstPulseRatio"&&typeof value==="number")return [transform(value,b.transform,device,false)];
    else if(b.labels.length) {
        if(typeof value==="string") {
            if(p.id === "chorus" && value === "none") return 9;
            const i=b.labels.indexOf(value), alias=b.import_aliases[value];
            if(i>=0||alias!==undefined)return i>=0?i:alias;
            losses.push(`${path}: unknown label ${value}; using default`); return b.default_on_unknown;
        }
    } else if(p.kind==="sequence"&&Array.isArray(value)) return value.map(n=>transform(number(n),b.transform,device,false));
    else if(typeof value==="number"&&Number.isFinite(value)) return transform(value,b.transform,device,false);
    losses.push(`${path}: invalid value; using default`); return undefined;
}
function binding(p: ParamDescriptor, device: number, portable: boolean): JsonBinding | undefined {
    const b=portable?p.json.portable:p.json;
    if(!b)return undefined;
    // The shared wave parameter has device-owned option labels on noise.
    const use=deviceRegistry.devices.find(d=>d.key===device)!.params.find(u=>u.param===p.id);
    return use?.labels && p.kind!=="sequence" ? {...b,labels:use.labels,default_on_unknown:b.default_on_unknown} : b;
}
export function exportInstrument(i: Instrument, reverb: number): Obj {
    const device=deviceRegistry.devices.find(d=>d.key===i.state.device)!;
    const meta=device.json as Obj;
    const out: Obj={type:meta.type,effects:[],fadeInSeconds:0,fadeOutTicks:-1,envelopes:[],chippedbox:{type:meta.name}};
    for(const use of device.params) {
        // inert params (2A03 "NES accurate") stay readable but are never written.
        if((use as {inert?: boolean}).inert)continue;
        if(["volume","pan"].includes(use.param))continue;
        const p=descriptor(use.param), value=isMixer(p.id)?(i as any)[p.id]:i.state.params[p.id];
        if(p.kind === "dpcm_kit") { if((value as unknown[]).length)out.chippedbox.dpcmKit=value;continue; }
        if(p.kind === "mods") {
            const mods=value as Modulator[];
            if(mods.length) out.chippedbox.modulators = writeModulators(mods);
            const duty=mods.find(m=>m.target===1)?.values[0] ?? (device.id==="vrc6"?0:3);
            if(meta.duties)out.pulseWidth=meta.duties[duty];
            continue;
        }
        const exact=binding(p,device.key,false)!;
        // An effect's own key is written only while it is on (BeepBox's convention).
        if(exact.effect) {if(value===(use.default??p.default))continue;out.effects.push(exact.effect);}
        put(out,exact.key,encode(value,exact,device.key));
        const b=binding(p,device.key,true); if(!b)continue;
        const encoded=encode(value,b,device.key);
        if(b.envelope_target)out.envelopes.push({target:b.envelope_target,envelope:encoded,...(b.index===null?{}:{index:b.index})});
        else put(out,b.key,encoded);
        if(b.effect&&!out.effects.includes(b.effect))out.effects.push(b.effect);
    }
    out.volume=i.volume;out.pan=i.pan;
    if(i.pan!==50)out.effects.push("panning");
    if(reverb){out.reverb=Math.round(reverb*100/3);out.effects.push("reverb");}
    for(const rule of arr(meta.rules))if(Object.entries(obj(rule.when)).every(([id,value])=>i.state.params[id]===value)) {
        for(const key of arr(rule.remove))delete out[key];
        for(const [key,value] of Object.entries(obj(rule.writes)))put(out,key,value);
    }
    return out;
}
import {songText} from "./song-metadata";
export function exportJson(source: ContainerSong, intro=true, loops=1, outro=true): Obj {
    const song=wireParts(source);
    const structural={...song,instrumentsPerChannel:Math.max(...song.channels.map(c=>c.instruments.length)),channels:song.channels.map((c,ci)=>({...c,instruments:Array.from({length:Math.max(...song.channels.map(c=>c.instruments.length))},()=>{const i=new Instrument();i.state=defaultState(ci>=song.pitchChannelCount?3:1);return i;})})),getChannelCount:()=>song.pitchChannelCount+song.drumChannelCount,getChannelIsDrum:(ci:number)=>ci>=song.pitchChannelCount};
    const out=exportLegacyJson(structural,intro,loops,outro) as Obj;
    Object.assign(out,{format:"ChippedBox",version:16,mixerVersion:1,generator:"ChippedBox",layeredInstruments:[2,3].includes(song.instrumentMode ?? 1),patternInstruments:[1,2].includes(song.instrumentMode ?? 1)});
    if(song.octave)out.keyOctave=song.octave;
    if(songText(song.name) && song.name!=="Untitled")out.name=songText(song.name);if(songText(song.author) && song.author!=="Author")out.author=songText(song.author);
    if(song.instrumentMode===4)out.perNoteInstruments=true;
    // Precise BPM: integers print as before (151), decimals as shortest (232.26).
    out.beatsPerMinute=song.bpm/100;
    if((song.rhythm ?? song.partsPerBeat)!==song.partsPerBeat || (song.voicePartsPerBeat ?? song.partsPerBeat)!==song.partsPerBeat) {out.rhythm=song.rhythm ?? song.partsPerBeat;out.voicePartsPerBeat=song.voicePartsPerBeat ?? song.partsPerBeat;}
    if(song.samples?.length)out.samples=validateSamples(song.samples);
    out.scale=scaleNames[song.scale];
    if(out.scale==="dbl harmonic :)")out.scale="double harmonic :)";
    if(out.scale==="dbl harmonic :(")out.scale="double harmonic :(";
    out.channels.forEach((c:Obj,ci:number)=> {
        if(song.channels[ci].name){c.name=song.channels[ci].name;if((song.channels[ci].number ?? 0)>0)c.number=song.channels[ci].number;}
        c.octaveScrollBar=song.channels[ci].octave-1;
        if(intro&&loops===1&&outro)c.sequence=song.channels[ci].bars.slice(0,song.barCount);
        c.instruments=song.channels[ci].instruments.map(i=>exportInstrument(i,song.reverb));
        c.patterns.forEach((p:Obj,pi:number)=>{p.instruments=(song.channels[ci].patterns[pi].instruments ?? [song.channels[ci].patterns[pi].instrument]).map(i=>i+1);if(song.instrumentMode===4)p.notes.forEach((n:Obj,ni:number)=>n.instrument=(song.channels[ci].patterns[pi].notes[ni].instrument ?? 0)+1);p.notes.forEach((n:Obj,ni:number)=>{const note=song.channels[ci].patterns[pi].notes[ni];if(note.start===0&&note.continuesLastPattern)n.continuesLastPattern=true;});delete p.instrument;});
    });
    return canonical(out);
}
// Some compatible writers identify as BeepBox; masterGain disambiguates their volume units.
export const rawVolumeFormats=new Set(["jummbox","midbox","synthbox","goldbox","paandorasbox","ultrabox","slarmoosbox","abyssbox","dogebox2"]);
export function isLegacyJson(v: Obj): boolean {
    const fmt=String(v.format??"beepbox").toLowerCase();
    if(fmt==="chippedbox")return false;
    const markers=arr(v.channels).some(c=>arr(c.instruments).some(i=>["pulse","vrc6"].includes(i.type)||i.noiseType!==undefined));
    return fmt==="beepbox"&&v.masterGain===undefined&&(number(v.version)<=6||markers||(number(v.version)>=10&&arr(v.channels).some(c=>arr(c.instruments).some(i=>typeof i.effect==="string"||typeof i.chorus==="string"))));
}
export function importInstrument(v: Obj, drum: boolean, rawVolume: boolean, wideMixer: boolean, losses: string[], path: string): Instrument {
    const ext=obj(v.chippedbox); let device=deviceRegistry.devices.find(d=>(d.json as Obj).name===ext.type||arr((d.json as Obj).importNames).includes(ext.type))?.key??0;
    if(!device) {
        const found=deviceRegistry.devices.find(d=>arr((d.json as Obj).importTypes).includes(v.type));device=found?.key??(drum?3:1);
        if(v.type&&!found)losses.push(`${path}: unsupported instrument ${v.type}; approximated as ${drum?'noise':'chip'}`);
    }
    const i=new Instrument(); i.state=defaultState(device);
    for(const use of deviceRegistry.devices.find(d=>d.key===device)!.params) {
        const p=descriptor(use.param);
        if(["volume","pan"].includes(p.id))continue;
        if(p.kind === "dpcm_kit") { if(ext.dpcmKit!==undefined)i.setParam(p.id,validateDpcmKit(ext.dpcmKit));continue; }
        if(p.kind === "mods") {
            for (const m of arr(ext.modulators)) if (["period_offset", "hi_period_offset"].includes(m?.target)) losses.push(`${path}: retired modulation target ${m.target} dropped`);
            const mods=readModulators(ext.modulators,device);
            if(!ext.type && typeof v.pulseWidth === "number" && Array.isArray((deviceRegistry.devices.find(d=>d.key===device)!.json as Obj).duties)) mods.push({target:1,clock:{us:16667},values:[nearest((deviceRegistry.devices.find(d=>d.key===device)!.json as Obj).duties,v.pulseWidth)]});
            i.setParam(p.id,mods); continue;
        }
        const exact=binding(p,device,false)!;
        // Like BeepBox, an effect that is not listed is off whatever its key holds.
        if(exact.effect&&Array.isArray(v.effects)&&!v.effects.includes(exact.effect))continue;
        let b=exact, value=get(v,b.key);
        if(value===undefined) {
            b=binding(p,device,true)??exact;
            value=[b.key,...b.read_keys,...exact.read_keys].map(k=>get(v,k)).find(x=>x!==undefined&&(typeof x!=="number"||!b.labels.length));
            if(b.envelope_target) {const e=arr(v.envelopes).find(e=>e.target===b.envelope_target&&(b.index===null||number(e.index)===b.index));if(e)value=e.envelope;}
            if(b.transform==="bbVolume"&&rawVolume&&typeof value==="number") {value=(5-clamp(Math.round(-value*7/25),0,5))*20;}
        }
        const decoded=decode(value,b,p,device,losses,path+'.'+b.key);
        if(decoded!==undefined) {
            if(isMixer(p.id))(i as any)[p.id]=typeof decoded==='number'?clamp(decoded,p.min,p.max):decoded;
            else {i.setParam(p.id,decoded);
                if(b.transform==="firstPulseRatio"&&p.sanitize.len_param)i.setParam(p.sanitize.len_param,1);
            }
        }
    }
    i.volume=wideMixer ? clamp(Math.round(number(v.volume)), -25,25) : typeof ext.volume==="number" ? migrateVolume(ext.volume) : rawVolume ? clamp(Math.round(number(v.volume)),-25,25) : migrateVolume(clamp(Math.round(5-number(v.volume,100)/20),0,5));
    i.pan=wideMixer ? clamp(Math.round(number(v.pan,50)),0,100) : typeof ext.pan==="number" ? migratePan(ext.pan) : clamp(Math.round(50+number(v.pan)/2),0,100);
    const meta=deviceRegistry.devices.find(d=>d.key===device)!.json as Obj;
    if(!ext.type&&meta.importLoss)losses.push(`${path}: ${meta.importLoss}`);
    if(!ext.type) {
        for(const effect of arr(v.effects))if(!["panning","vibrato","transition type","reverb","pitch shift","detune"].includes(effect))losses.push(`${path}: unsupported effect ${effect}`);
        for(const k of ["eqFilter","noteFilter","spectrum","harmonics","customChipWave","customFeedback"])if(arr(v[k]).length)losses.push(`${path}: ${k} could not be imported`);
        for(const k of ["panDelay","vibratoDepth","vibratoDelay","vibratoSpeed","fadeInSeconds","filterCutoffHz","filterResonance"])if(number(v[k])!==0)losses.push(`${path}: ${k} could not be imported`);
        if(v.fadeOutTicks!==undefined&&v.fadeOutTicks!==-1)losses.push(`${path}: fadeOutTicks could not be imported`);
        if(typeof v.chord==="string"&&v.chord!=="arpeggio")losses.push(`${path}: chord ${v.chord} approximated by legacy arpeggio`);
        for(const e of arr(v.envelopes))if(!["operatorAmplitude","feedbackAmplitude"].includes(e.target))losses.push(`${path}: envelope target ${e.target} could not be imported`);
    }
    return i;
}
export interface JsonImport {song: ContainerSong; losses: string[]}
// Tick rates outside Config.partCounts (ModBox writes 16) are converted to ChippedBox's
// 24 parts per beat; positions between parts round to the nearest one (inaudible, not reported).
function rescaleTicks(v: Obj): Obj {
    const source=number(v.ticksPerBeat,4);
    if(!(source>0)||Config.partCounts.includes(source))return v;
    const channels=arr(v.channels).map((c:Obj)=>({...c,patterns:arr(c.patterns).map((p:Obj)=>({...p,notes:arr(p.notes).map((n:Obj)=>({...n,points:arr(n.points).map((pt:Obj)=>({...pt,tick:Math.round(number(pt.tick)*24/source)}))}))}))}));
    return {...v,ticksPerBeat:24,channels};
}
export function importJson(input: unknown): JsonImport {
    const losses:string[]=[], v=rescaleTicks(obj(input));
    if(isLegacyJson(v)&&!(v.name!==undefined&&arr(v.channels).some(c=>arr(c.instruments).some(i=>number(i.volume,1)<0))))return {song:Object.assign(importLegacyJson(v),{octave:clamp(Math.round(number(v.keyOctave)), -2, 2),name:songText(v.name)||"Untitled",author:songText(v.author)||"Author"}),losses};
    const normalized:Obj={...v}, fmt=String(v.format??"beepbox").toLowerCase();
    const synthHint=fmt==="beepbox"&&v.name!==undefined&&arr(v.channels).some(c=>arr(c.instruments).some(i=>number(i.volume,1)<0));
    const rawVolume=rawVolumeFormats.has(fmt)||v.masterGain!==undefined||synthHint;
    const modern=fmt!=="beepbox"||number(v.version,9)>=7||v.masterGain!==undefined||synthHint;
    const channels=arr(v.channels).filter((c,ci)=>{if(c.type==="mod"){losses.push(`channel ${ci+1}: mod channel skipped`);return false;}return true;});
    const ordered=channels.filter((c,ci)=>c.type!=="drum"&&(c.type!==undefined||ci<3)).concat(channels.filter((c,ci)=>c.type==="drum"||(c.type===undefined&&ci>=3)));
    if(!ordered.length) {
        const song=Object.assign(importLegacyJson(null),{octave:clamp(Math.round(number(v.keyOctave)), -2, 2),name:songText(v.name)||"Untitled",author:songText(v.author)||"Author"});
        song.channels.forEach((c,ci)=>{if(ci>=song.pitchChannelCount)c.instruments.forEach(i=>i.state=defaultState(3));});
        return {song,losses};
    }
    normalized.channels=ordered.map((c,ci)=>({...c,type:c.type??(ci<3?"pitch":"drum"),octaveScrollBar:number(c.octaveScrollBar,2)+(modern?1:0),
        instruments:arr(c.instruments).map(()=>({type:c.type==="drum"?"noise":"chip"})),
        patterns:arr(c.patterns).map((p:Obj)=>({...p,instrument:p.instrument??arr(p.instruments)[0]??1,notes:arr(p.notes).filter(n=>!n.forMod).map(n=>({...n,points:arr(n.points).filter(p=>!p.forMod)}))}))}));
    const scales:Obj={strange:"enigma","double harmonic :)":"dbl harmonic :)","double harmonic :(":"dbl harmonic :(",major:"normal :)",minor:"normal :(",chromatic:"expert",Free:"expert",Major:"normal :)",Minor:"normal :("};
    normalized.scale=scales[v.scale]??v.scale;
    const sourceTicks=number(v.ticksPerBeat,4), targetTicks=Config.partCounts.includes(sourceTicks)?sourceTicks:8;
    normalized.ticksPerBeat=targetTicks;
    if(sourceTicks>0&&sourceTicks!==targetTicks)normalized.channels.forEach((c:Obj)=>c.patterns.forEach((p:Obj)=>p.notes.forEach((n:Obj)=>n.points.forEach((p:Obj)=>p.tick=Math.round(number(p.tick)*targetTicks/sourceTicks)))));
    if(v.reverb===undefined) {
        const reverbs=ordered.flatMap(c=>arr(c.instruments).map(i=>number(i.reverb)));
        normalized.reverb=clamp(Math.round((reverbs[0]??0)*3/100),0,3);
        if(reverbs.some(n=>Math.round(n*3/100)!==normalized.reverb))losses.push("per-instrument reverb approximated by shared song reverb");
    }
    const song=Object.assign(importLegacyJson(normalized),{octave:clamp(Math.round(number(v.keyOctave)), -2, 2),name:songText(v.name)||"Untitled",author:songText(v.author)||"Author"});
    song.scale=jsonScale(v.scale) ?? song.scale;
    song.channels.forEach((c,ci)=>{c.name=Array.from(String(ordered[ci]?.name ?? "")).slice(0,15).join("");const n=Math.round(number(ordered[ci]?.number));c.number=c.name&&n>0&&n<=99?n:0;});
    song.rhythm=[3,4,6,8,12,24].includes(v.rhythm)?v.rhythm:targetTicks;
    song.voicePartsPerBeat=[3,4,6,8,12,24].includes(v.voicePartsPerBeat)?v.voicePartsPerBeat:targetTicks;
    if(v.samples!==undefined) {try {song.samples=validateSamples(v.samples);}catch{losses.push("invalid sample bank skipped");}}
    else if(arr(v.customSamples).length) song.samples=importSampleList(arr(v.customSamples).map(String),losses);
    // Retired nesFilter properties are intentionally ignored.
    if(typeof v.beatsPerMinute==="number"&&Number.isFinite(v.beatsPerMinute)) {
        const bpm=v.beatsPerMinute;song.bpm=centiFromBpm(bpm)!;const actual=song.bpm/100;
        if(bpm!==actual){const scaled=Math.sign(bpm*100)*Math.round(Math.abs(bpm*100));losses.push(`tempo ${bpm} BPM ${scaled<BPM_MIN_CENTI||scaled>BPM_MAX_CENTI?"clamped":"rounded"} to ${actual} BPM`);}
    }
    // Own-format points retain redundant pins: the historical parser simplifies
    // them audibly losslessly, but JSON promises exact model state as well.
    if(fmt==="chippedbox") {song.loopStart=number(v.introBars,song.loopStart);song.loopLength=number(v.loopBars,song.loopLength);}
    if(fmt==="chippedbox")song.channels.forEach((c,ci)=>c.patterns.forEach((p,pi)=> {
        const originalPattern=normalized.channels[ci]?.patterns?.[pi];
        p.instrument=number(originalPattern?.instrument,1)-1;
        p.notes=arr(normalized.channels[ci]?.patterns?.[pi]?.notes).filter(n=>arr(n.points).length>=2&&arr(n.pitches).length>0).map(n=> {
            const points=arr(n.points),start=number(points[0].tick),end=number(points.at(-1)?.tick);
            return {...(start===0&&n.continuesLastPattern===true?{continuesLastPattern:true}:{}),...(v.perNoteInstruments===true?{instrument:Math.max(0,Math.trunc(number(n.instrument,1))-1)}:{}),pitches:arr(n.pitches).map(n=>Math.round(number(n))),start:start*24/targetTicks,end:end*24/targetTicks,pins:points.map(p=>({interval:Math.round(number(p.pitchBend)),time:(number(p.tick)-start)*24/targetTicks,volume:clamp(Math.round(number(p.volume)*15/100),0,15)}))};
        });
    }));
    song.channels.forEach((c,ci)=>c.instruments.forEach((_,ii)=>{c.instruments[ii]=importInstrument(obj(ordered[ci]?.instruments?.[ii]),ci>=song.pitchChannelCount,rawVolume,v.mixerVersion===1,losses,`channel ${ci+1} instrument ${ii+1}`);}));
    const layered=!!v.layeredInstruments, perPattern=v.patternInstruments===undefined?true:!!v.patternInstruments;
    song.instrumentMode=v.perNoteInstruments===true&&fmt==="chippedbox"?4:layered?(perPattern?2:3):(perPattern?1:0);
    song.channels.forEach((c,ci)=> {
        const max=song.instrumentMode===4||perPattern?10:layered?4:1;
        c.instruments.length=Math.max(1,Math.min(max,arr(ordered[ci]?.instruments).length || 1));
        c.patterns.forEach((p,pi)=> {const raw=arr(ordered[ci]?.patterns?.[pi]?.instruments);const list=[...new Set((raw.length?raw:[p.instrument+1]).map(i=>clamp(Math.trunc(number(i,1))-1,0,c.instruments.length-1)))].slice(0,layered&&perPattern?4:1);p.instruments=list;p.instrument=list[0];if(song.instrumentMode===4)p.notes.forEach(n=>n.instrument=clamp(n.instrument ?? 0,0,c.instruments.length-1));});
    });
    song.instrumentsPerChannel=Math.max(...song.channels.map(c=>c.instruments.length));
    if(v.format!=="ChippedBox") {
        
        


    }
    return {song,losses:[...new Set(losses)]};
}

function writeModulators(mods: Modulator[]): Obj[] {
    return mods.map(m => ({target: deviceRegistry.mod_targets.find(t=>t.key===m.target)!.id,
        clock: {time_ms:honouredFrameUs(m.clock)!==16667 ? honouredFrameUs(m.clock)/1000 : 16.667},
        ...(m.preset !== undefined ? {preset:m.preset} : {values:m.values, ...(m.loop === undefined ? {} : {loop:m.loop}), ...(m.release === undefined ? {} : {release:m.release})})}));
}
function readModulators(input: unknown, device: number): Modulator[] {
    const unsigned = (n: any): boolean => Number.isInteger(n) && n >= 0;
    const mods: Modulator[] = [];
    for(const v of arr(input).slice(0,256)) {
        const t=deviceRegistry.mod_targets.find(t=>t.id===v?.target), c=obj(v?.clock);
        if(!t) continue;
        let clock: Modulator["clock"];
        if(unsigned(c.ticks)) clock={tick:clamp(c.ticks,1,16)};
        else { if(typeof c.time_ms!=="number" || !Number.isFinite(c.time_ms) || c.time_ms<=0)continue; clock={us:clamp(Math.round(c.time_ms*1000),1,0xffffffff)}; }
        const m: Modulator={target:t.key,clock,values:[]};
        if(unsigned(v.preset)) { if(v.preset>255)continue; m.preset=v.preset; }
        else {
            m.values=arr(v.values).slice(0,64).map(n=>clamp(Number.isInteger(n)?n:0,-2147483648,2147483647));
            for(const key of ["loop","release"] as const) if(unsigned(v[key])&&v[key]<=255)m[key]=v[key];
        }
        mods.push(m);
    }
    return sanitizeModulators(device,mods);
}

export function exportPortableJson(song:ContainerSong, format:"BeepBox"|"JummBox", intro=true, loops=1, outro=true):{json:Obj;losses:string[]} {
    const json=exportJson(song,intro,loops,outro),losses:string[]=[];delete json.mixerVersion;
    json.channels.forEach((c:Obj,ci:number)=>c.instruments.forEach((i:Obj,ii:number)=>{const source=song.channels[ci].instruments[ii];i.volume=format==="JummBox"?source.volume:(5-oldVolume(source.volume))*20;i.pan=(source.pan-50)*2;}));json.format=format;json.version=format==="BeepBox"?9:6;
    if(song.instrumentMode===4){delete json.perNoteInstruments;json.patternInstruments=true;json.layeredInstruments=false;
        json.channels.forEach((c:Obj,ci:number)=>c.patterns.forEach((p:Obj,pi:number)=>{const counts=new Map<number,number>();for(const n of song.channels[ci].patterns[pi].notes){const i=n.instrument ?? 0;counts.set(i,(counts.get(i) ?? 0)+1);}let chosen=0,max=0;for(const [i,count] of counts)if(count>max){chosen=i;max=count;}p.instruments=[chosen+1];for(const n of p.notes)delete n.instrument;}));
        losses.push("Per-note instruments exported per pattern using each pattern's most-used instrument; some notes may change sound.");
    }
    let rounded=0;
    json.channels.forEach((c:Obj,ci:number)=>c.patterns.forEach((p:Obj,pi:number)=>p.notes.forEach((n:Obj,ni:number)=>n.points.forEach((point:Obj,i:number)=>{const v=song.channels[ci].patterns[pi].notes[ni].pins[i].volume;if(v%5!==0)rounded++;point.volume=Math.round(Math.round(v/5)*100/3);}))));
    if(rounded)losses.push(`${rounded} fine pin volumes rounded to four levels for ${format}.`);
    if(song.author && song.author!=="Author"){delete json.author;losses.push(`Song author could not be exported to ${format}.`);}
    return {json:canonical(json),losses};
}
