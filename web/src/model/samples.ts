/** Song entries are files; references select a sound (or a future SF2 preset). */
export interface SampleEntry { id: number; url: string; hash: string }
export type SampleReference = {entry: number; sound: number} | {entry: number; preset: number};
export const SAMPLE_BANK_KEY = 2;
export function validateSamples(value: unknown): SampleEntry[] {
    if (!Array.isArray(value) || value.length > 64) throw new Error("Invalid sample bank");
    const ids = new Set<number>();
    return value.map(e => {
        if (!e || !Number.isInteger(e.id) || e.id < 0 || e.id > 0xffffffff || ids.has(e.id) || typeof e.url !== "string" || new TextEncoder().encode(e.url).length > 8192 || typeof e.hash !== "string" || new TextEncoder().encode(e.hash).length > 64) throw new Error("Invalid sample entry");
        ids.add(e.id); return {id:e.id, url:e.url, hash:e.hash};
    });
}
/** Imported sample options have no playback consumer yet: preserve only the file link. */
export function importSampleList(input: string[], losses: string[]): SampleEntry[] {
    const result: SampleEntry[] = [];
    for (let item of input) {
        try { item = decodeURIComponent(item); } catch { /* retain malformed escaping */ }
        let url = item, options = false;
        if (url.startsWith("!")) { const end=url.indexOf("!",1); if(end>=0){url=url.slice(end+1);options=true;} }
        const start=url.search(/https?:\/\//i);
        if(start<0){losses.push(`sample pack ${item} skipped (bundled packs are unsupported)`);continue;}
        if(start>0){url=url.slice(start);options=true;}
        let previous:string;
        do {previous=url;url=url.replace(/(?:,\d+(?:\.\d+)?|![-\d]+|@.*)$/,()=>{options=true;return "";});}while(previous!==url);
        if(result.length===64){losses.push("sample bank limit exceeded; additional files skipped");break;}
        result.push({id:result.length,url,hash:""});
        if(options)losses.push(`sample ${result.length}: playback options skipped (not supported yet)`);
    }
    return result;
}
