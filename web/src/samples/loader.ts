import {rememberPcm} from './pcm';
import {localSample} from './pcm';
import type {SampleEntry} from '../model/samples';
export type SampleStatus = 'loading' | 'ready' | 'not found' | 'blocked' | 'not audio' | 'changed' | 'invalid link';
export interface DecodedSample {rate: number; channels: Float32Array[]}
export interface SampleState {entry: SampleEntry; status: SampleStatus; reason?: string; bytes?: number; hash?: string; audio?: DecodedSample}
export interface LinkResult {url?: string; reason?: string}
const hosts: [string[], string][] = [
    [['drive.google.com','docs.google.com'],'Google Drive links cannot be loaded by other sites.'],
    [['onedrive.live.com','1drv.ms','sharepoint.com'],'OneDrive links serve a sharing page or require authentication.'],
    [['discord.com','discordapp.com','discordapp.net'],'Discord attachment links expire.'],
    [['mega.nz','mega.io'],'Mega links require its download application.'],
    [['mediafire.com','gofile.io'],'This host serves download pages instead of direct audio.'],
    [['imgur.com'],'Imgur serves images and sharing pages, not direct audio.'],
    [['soundcloud.com'],'SoundCloud links are player pages, not audio files.'],
    [['pixeldrain.com'],'Pixeldrain hotlinking requires a paid account.'],
    [['litterbox.catbox.moe','uguu.se','tmpfiles.org','0x0.st','transfer.sh'],'This host uses temporary links.'],
    [['gitlab.com'],'GitLab raw files do not allow cross-site audio loading.'],
];
export function normalizeSampleLink(input: string): LinkResult {
    let u: URL;try {u=new URL(input.trim());}catch{return {reason:'Enter a direct HTTP or HTTPS audio link.'};}
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return {reason:'Use a public HTTP or HTTPS link without login details.'};
    let host=u.hostname.toLowerCase();
    if(host==='github.com'||host==='www.github.com') {
        const parts=u.pathname.split('/');
        if(parts.length>=6&&['blob','raw'].includes(parts[3])) {u.hostname='raw.githubusercontent.com';parts.splice(3,1);u.pathname=parts.join('/');u.search='';}
        else return {reason:'Use a GitHub file link; release assets and repository pages cannot be loaded directly.'};
    }
    if(host==='dropbox.com'||host==='www.dropbox.com') {
        if(!/^\/(s|scl\/fi)\//.test(u.pathname))return {reason:'Dropbox sharing pages are not direct file links.'};
        u.hostname='dl.dropboxusercontent.com';u.searchParams.delete('dl');u.searchParams.delete('raw');
    }
    host=u.hostname.toLowerCase();
    for(const [names,reason] of hosts)if(names.some(h=>host===h||host.endsWith('.'+h)))return {reason};
    u.hash='';return {url:u.href};
}
export async function contentHash(bytes: ArrayBuffer): Promise<string> {
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest).slice(0,12),n=>n.toString(16).padStart(2,'0')).join('');
}
export function downmix(audio: DecodedSample): Float32Array {
    const mono=new Float32Array(audio.channels[0]?.length??0);
    for(const channel of audio.channels)for(let i=0;i<mono.length;i++)mono[i]+=channel[i]/audio.channels.length;
    return mono;
}
export interface LoaderDependencies {
    fetch: typeof fetch;
    decode(bytes: ArrayBuffer): Promise<DecodedSample>;
    hash?(bytes: ArrayBuffer): Promise<string>;
}
/** No persistence: repeat visits use the browser HTTP cache. Decode is injected so
 * the owner can reuse its AudioContext and tests need no browser. */
export class SampleLoader {
    private states=new Map<number,SampleState>();
    private revisions=new Map<number,number>();
    private listeners=new Set<(state: SampleState)=>void>();
    constructor(private deps: LoaderDependencies) {}
    public subscribe(listener: (state: SampleState)=>void): ()=>void {this.listeners.add(listener);return ()=>this.listeners.delete(listener);}
    public get(id: number): SampleState|undefined {return this.states.get(id);}
    private publish(state: SampleState): SampleState {if(state.status==='ready'&&state.audio){rememberPcm(state.entry,0,state.audio);if(state.hash)rememberPcm({...state.entry,hash:state.hash},0,state.audio);}this.states.set(state.entry.id,state);for(const listener of this.listeners)listener(state);return state;}
    public async load(entry: SampleEntry, acceptHash=false): Promise<SampleState> {
        const revision=(this.revisions.get(entry.id)??0)+1;this.revisions.set(entry.id,revision);
        const publish=(state:SampleState)=>this.revisions.get(entry.id)===revision?this.publish(state):state;
        if (!entry.url) { const memory=localSample(entry); return publish({entry,status:memory?'ready':'not found',reason:'No link. Add a link in Samples before sharing.',audio:memory?.audio,bytes:memory?.bytes}); }
        const link=normalizeSampleLink(entry.url);
        if(!link.url)return publish({entry,status:'invalid link',reason:link.reason});
        entry={...entry,url:link.url};publish({entry,status:'loading'});
        let response: Response;
        try {response=await this.deps.fetch(entry.url);}catch{return publish({entry,status:'blocked',reason:'The host blocked the request, or the network is unavailable.'});}
        if(!response.ok)return publish({entry,status:response.status===404||response.status===410?'not found':'blocked',reason:`HTTP ${response.status}`});
        let bytes:ArrayBuffer;
        try {bytes=await response.arrayBuffer();}catch{return publish({entry,status:'blocked',reason:'The download was interrupted.'});}
        let audio:DecodedSample;
        try {audio=await this.deps.decode(bytes.slice(0));if(!Number.isInteger(audio.rate)||audio.rate<=0||audio.rate>0xffffffff||!audio.channels.length||!audio.channels[0].length||audio.channels.some(c=>c.length!==audio.channels[0].length||c.some(n=>!Number.isFinite(n))))throw Error();}
        catch{return publish({entry,status:'not audio',reason:'The file could not be decoded as audio.'});}
        const hash=await (this.deps.hash??contentHash)(bytes);
        return publish({entry:acceptHash?{...entry,hash}:entry,status:!acceptHash&&entry.hash&&entry.hash!==hash?'changed':'ready',bytes:bytes.byteLength,hash,audio});
    }
    /** Audition first; only a ready result should be passed to ChangeAddSample. */
    public async audition(id:number,url:string):Promise<SampleState>{return this.load({id,url,hash:''},true);}
    public loadBank(entries:readonly SampleEntry[]):Promise<SampleState[]> {return Promise.all(entries.map(entry=>this.load(entry)));}
    public retry(id:number):Promise<SampleState>{const state=this.states.get(id);if(!state)throw Error('Unknown sample');return this.load(state.entry);}
    public updateUrl(id:number,url:string):Promise<SampleState>{const state=this.states.get(id);if(!state)throw Error('Unknown sample');return this.load({...state.entry,url});}
    /** Returns the new bank entry; record it with ChangeUpdateSample for undo. */
    public keepNew(id:number):SampleEntry {const s=this.states.get(id);if(!s?.hash||!s.audio)throw Error('No decoded replacement');const entry={...s.entry,hash:s.hash};this.publish({...s,entry,status:'ready'});return entry;}
    public forget(id:number):void{this.revisions.set(id,(this.revisions.get(id)??0)+1);this.states.delete(id);}
}
export function browserDecoder(context: BaseAudioContext): LoaderDependencies['decode'] {
    return async bytes=>{const b=await context.decodeAudioData(bytes);return {rate:b.sampleRate,channels:Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i).slice())};};
}
