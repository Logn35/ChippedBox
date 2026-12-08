// Clean-room tracker writes sampled on the instrument frame clock. A write
// restarts macros without inventing a second pitch or an extra note attack.
import type { FtmModule, Sequence } from "./types";
import type { Held } from "./convert";
import type { Modulator } from "../../model/devices";
import { frameUsForRate, SAW_HIGH_TARGET } from "./macros";

function value(s: Sequence | undefined, age: number, released?: number) {
    if (!s?.values.length) return undefined;
    let step=age;
    if(s.release>=0) {
        if(released!==undefined && released>=0) step=s.release+1+released;
        else if(s.loop>=0 && s.loop<=s.release && age>s.release) step=s.loop+(age-s.loop)%(s.release-s.loop+1);
        else step=Math.min(age,s.release);
    } else if(s.loop>=0 && step>=s.values.length) step=s.loop+(step-s.loop)%(s.values.length-s.loop);
    return s.values[Math.min(step,s.values.length-1)];
}
function compact(values: number[]): {values:number[];loop?:number} | null {
    // Preserve an exact finite path or an exactly repeating suffix, including
    // its phase. Only samples audible during this note need representation.
    for(let length=1;length<=Math.min(64,values.length);length++) {
        if(values.slice(length).every(v=>v===values[length-1])) return {values:values.slice(0,length)};
        for(let loop=0;loop<length;loop++) if(values.slice(length).every((v,i)=>v===values[loop+i%(length-loop)])) return {values:values.slice(0,length),loop};
    }
    return values.length<=64?{values}:null;
}
// Accumulating lanes hold their sum after a finite end, so only an all-zero tail may be
// dropped; a loop keeps accumulating its repeated steps.
function compactSteps(values: number[]): {values:number[];loop?:number} | null {
    for(let length=1;length<=Math.min(64,values.length);length++) {
        if(values.slice(length).every(v=>v===0)) return {values:values.slice(0,length)};
        for(let loop=0;loop<length;loop++) if(values.slice(length).every((v,i)=>v===values[loop+i%(length-loop)])) return {values:values.slice(0,length),loop};
    }
    return null;
}
/** A per-frame timer offset as accumulating steps on the period lanes (9: 1 unit, 10: 16 units). */
export function periodLanes(offsets:number[],us:number):Modulator[] {
    const fine:number[]=[],coarse:number[]=[];
    let sent=0;
    for(const offset of offsets) {
        const delta=offset-sent,hi=delta>=-128&&delta<=127?0:Math.max(-128,Math.min(127,Math.trunc(delta/16))),lo=Math.max(-128,Math.min(127,delta-16*hi));
        coarse.push(hi||0);fine.push(lo||0);sent+=16*hi+lo;
    }
    return ([[9,fine],[10,coarse]] as const).flatMap(([target,steps])=>steps.every(v=>v===0)?[]
        :[{target,clock:{us},...(compactSteps(steps)||{values:steps.slice(0,64)})}]);
}
export function writtenSequences(m:FtmModule,n:Held,c:number,mods:Modulator[],transpose:number,warn:(s:string)=>void) {
    if(!n.writes?.length && n.releaseTick===undefined) return mods;
    const us=frameUsForRate(m.params.engineRate);
    const result=mods.filter(x=>![1,2,7,SAW_HIGH_TARGET].includes(x.target));
    for(const [type,target,neutral] of [["volume",2,15],["arpeggio",7,0],["duty",c===7?SAW_HIGH_TARGET:1,0]] as [string,number,number][]) {
        let ft=n.ft,start=n.tick,duty=n.duty,wi=0;
        const values=[];
        for(let tick=n.tick;tick<n.endTick;tick++) {
            while(n.writes?.[wi] && n.writes[wi].tick<=tick) {
                const w=n.writes[wi++];
                if(w.ft!==undefined) { ft=w.ft;start=w.tick;if(target!==SAW_HIGH_TARGET)duty=undefined; }
                if(w.duty!==undefined) duty=w.duty;
            }
            const instrument=m.instruments.find(i=>i.index===ft),ref=instrument?.sequences.find(s=>s.enabled&&s.type===type);
            const seq=ref&&m.sequences.find(s=>s.chip==="VRC6"&&s.type===type&&s.index===ref.index);
            const released=n.releaseTick===undefined||n.releaseTick<start?undefined:tick-n.releaseTick;
            let v=value(seq,tick-start,released)??neutral;
            if(target===1) v=(duty??v)&7;
            // Saw: the duty sequence supplies the high bit and overrides Vxx.
            if(target===SAW_HIGH_TARGET) v=(seq?v:duty??0)&1;
            if(target===7) {
                if(seq?.setting===1) v=seq.loop<0&&seq.release<0&&tick-start>=seq.values.length?0:v-n.written;
                v+=transpose;
            }
            values.push(v);
        }
        const packed=compact(values);
        if(!packed) { warn(`FT instrument ${n.ft}: ${type} writes exceed 64-frame sequence capacity; tail held.`);result.push({target,clock:{us},values:values.slice(0,64)}); }
        else result.push({target,clock:{us},...packed});
    }
    // A later instrument may bring accumulating Pitch/Hi Pitch macros: write the summed
    // timer offset as per-frame steps on the native period lanes (9: 1 unit, 10: 16 units),
    // so large sweeps are not clamped like the old semitone lanes (keys 3/4).
    const used=[n.ft,...(n.writes||[]).flatMap(w=>w.ft===undefined?[]:[w.ft])];
    if(n.writes?.some(w=>w.ft!==undefined)&&m.instruments.some(i=>used.includes(i.index)&&i.sequences.some(s=>s.enabled&&(s.type==="pitch"||s.type==="hiPitch")))) {
        for(let k=result.length-1;k>=0;k--)if(result[k].target===9||result[k].target===10)result.splice(k,1);
        let ft=n.ft,start=n.tick,wi=0,sum=0,sent=0;
        const fine:number[]=[],coarse:number[]=[];
        for(let tick=n.tick;tick<n.endTick;tick++) {
            while(n.writes?.[wi] && n.writes[wi].tick<=tick) {
                const w=n.writes[wi++];if(w.ft!==undefined) {ft=w.ft;start=w.tick;sum=0;}
            }
            const instrument=m.instruments.find(i=>i.index===ft);
            for(const [type,scale]of [["pitch",1],["hiPitch",16]] as const) {
                const ref=instrument?.sequences.find(s=>s.enabled&&s.type===type),seq=ref&&m.sequences.find(s=>s.chip==="VRC6"&&s.type===type&&s.index===ref.index);
                const age=tick-start,released=n.releaseTick===undefined||n.releaseTick<start?undefined:tick-n.releaseTick;
                if(seq && (seq.loop>=0 || seq.release>=0 || age<seq.values.length))sum+=(value(seq,age,released)??0)*scale;
            }
            const delta=sum-sent,hi=Math.max(-128,Math.min(127,Math.trunc(delta/16))),lo=Math.max(-128,Math.min(127,delta-16*hi));
            coarse.push(hi||0);fine.push(lo||0);sent+=16*hi+lo;
        }
        for(const [target,steps] of [[9,fine],[10,coarse]] as const) {
            if(steps.every(v=>v===0)) continue;
            const packed=compactSteps(steps);
            if(!packed)warn(`FT instrument ${n.ft}: pitch writes exceed 64-frame sequence capacity; tail held.`);
            result.push({target,clock:{us},...(packed||{values:steps.slice(0,64)})});
        }
    }
    return result;
}
