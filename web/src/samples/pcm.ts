import type {SampleEntry} from '../model/samples';
import type {DecodedSample} from './loader';
export interface PcmSound extends DecodedSample {entry:number;sound:number}
// Memory only. File hashes allow independent export/offline instances to use the
// very same decode. Empty legacy hashes use the URL until the bank accepts a hash.
const files=new Map<string,Map<number,DecodedSample>>();
const listeners=new Set<()=>void>();
export function subscribePcm(listener:()=>void):()=>void {
    listeners.add(listener);return ()=>listeners.delete(listener);
}
const key=(entry:SampleEntry)=>entry.hash ? 'hash:'+entry.hash : 'url:'+entry.url;
export function rememberPcm(entry:SampleEntry,sound:number,audio:DecodedSample):void {
    if (!entry.url) return;
    let sounds=files.get(key(entry));if(!sounds)files.set(key(entry),sounds=new Map());sounds.set(sound,audio);
    for(const listener of listeners)listener();
}
export function samplesForSong(entries:readonly SampleEntry[]):PcmSound[] {
    return entries.flatMap(entry=>!entry.url ? (local.get(entry) ? [{entry:entry.id,sound:0,...local.get(entry)!.audio}] : []) : Array.from(files.get(key(entry))??[],([sound,audio])=>({entry:entry.id,sound,...audio})));
}

// Object identity deliberately prevents a serialized placeholder recovering audio.
const local = new WeakMap<SampleEntry, {audio: DecodedSample; name: string; bytes: number}>();
export function rememberLocalSample(entry: SampleEntry, name: string, bytes: number, audio: DecodedSample): void {
    local.set(entry, {audio, name, bytes});
}
export function localSample(entry: SampleEntry) { return local.get(entry); }
