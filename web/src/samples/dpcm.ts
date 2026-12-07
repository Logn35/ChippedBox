import type {EngineClient} from '../audio/EngineClient';
export interface DpcmSettings {trimStart:number;trimEnd:number;gainCentiDb:number;quality:number;startLevel?:number;loop:boolean}
export interface DpcmResult {bytes:Uint8Array;overlay:Uint8Array;initialLevel:number;finalLevel:number;sourceFrames:number;encodedBits:number;truncated:boolean;cutFrame:number;rate:number}
/** Main-thread conversion; trim and cut positions are original PCM frames.
 * Start level off encodes against neutral 64; playback later preserves the DAC. */
export async function encodeDpcm(client:EngineClient,entry:number,sound:number,hash:string,settings:DpcmSettings):Promise<DpcmResult> {
    if(!hash||![entry,sound,settings.trimStart,settings.trimEnd,settings.gainCentiDb,settings.quality].every(Number.isSafeInteger)||[entry,sound,settings.trimStart,settings.trimEnd].some(n=>n>0xffffffff)||entry<0||sound<0||settings.trimStart<0||settings.trimEnd<settings.trimStart||settings.quality<0||settings.quality>15||settings.gainCentiDb < -1200||settings.gainCentiDb>1200||(settings.startLevel!==undefined&&(!Number.isInteger(settings.startLevel)||settings.startLevel<0||settings.startLevel>127)))throw Error('Invalid DPCM settings');
    await client.ready;
    const internal=client as unknown as {_exports:any;_handle:number};
    const e=internal._exports, bytes=new TextEncoder().encode(hash),p=e.alloc(bytes.length);
    new Uint8Array(e.memory.buffer,p,bytes.length).set(bytes);
    let result=0;
    try {
        result=e.dpcm_encode(internal._handle,entry,sound,p,bytes.length,settings.trimStart,settings.trimEnd,settings.gainCentiDb,settings.quality,settings.startLevel??-1,Number(settings.loop));
        if(!result)throw Error('Invalid DPCM settings or missing PCM');
        const length=e.dpcm_length(result),info=(key:number)=>e.dpcm_info(result,key);
        return {bytes:new Uint8Array(e.memory.buffer,e.dpcm_bytes(result),length).slice(),overlay:new Uint8Array(e.memory.buffer,e.dpcm_overlay(result),length*8).slice(),initialLevel:info(0),finalLevel:info(1),sourceFrames:info(2),encodedBits:info(3),truncated:!!info(4),cutFrame:info(5),rate:info(6)};
    } finally {if(result)e.dpcm_free(result);e.free(p,bytes.length);}
}
