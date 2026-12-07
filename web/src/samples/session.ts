import {SampleLoader, browserDecoder, type LoaderDependencies} from './loader';
import {localSample} from './pcm';
import type {SampleEntry} from '../model/samples';
import type {SongDocument} from '../document/SongDocument';

/** One session loader shared by the bank window and the non-blocking notice. */
export class SampleSession {
    public readonly loader: SampleLoader;
    private context?: AudioContext;
    private source?: AudioBufferSourceNode;
    private previewRevision=0;
    private signature = '';
    private entries: readonly SampleEntry[] = [];
    private ids = new Set<number>();
    public constructor(private doc: SongDocument) {
        const hook = new URLSearchParams(location.search).has('shellcase') ? (window as unknown as {__sampleTestDependencies?: LoaderDependencies}).__sampleTestDependencies : undefined;
        this.loader = new SampleLoader(hook ?? {fetch: (...args) => fetch(...args), decode: bytes => browserDecoder(this.audioContext())(bytes)});
        doc.notifier.watch(this.sync);
        this.sync();
    }
    private audioContext(): AudioContext {return this.context ??= new AudioContext();}
    public sync = (): void => {
        const entries = this.doc.song.samples;
        const signature = JSON.stringify(entries);
        if (signature === this.signature && entries.every((e,i)=>e===this.entries[i])) return;
        this.entries=entries.slice();
        this.signature = signature;
        for (const id of this.ids) if (!entries.some(e => e.id === id)) this.loader.forget(id);
        this.ids = new Set(entries.map(e => e.id));
        for (const entry of entries) {
            const previous = this.loader.get(entry.id);
            if (!previous || (!entry.url && previous.entry!==entry) || previous.entry.url !== entry.url || previous.entry.hash !== entry.hash) void this.loader.load(entry);
        }
    };
    public stop(): void {this.previewRevision++;this.source?.stop();this.source = undefined;}
    public async preview(id: number): Promise<void> {
        this.stop();const revision=this.previewRevision;
        const audio = this.loader.get(id)?.audio;
        if (!audio) return;
        const context = this.audioContext();await context.resume();
        if(revision!==this.previewRevision)return;
        const buffer = context.createBuffer(audio.channels.length, audio.channels[0].length, audio.rate);
        audio.channels.forEach((channel, i) => buffer.copyToChannel(new Float32Array(channel), i));
        const source = context.createBufferSource();source.buffer = buffer;source.connect(context.destination);source.start();this.source = source;source.onended=()=>{source.disconnect();if(this.source===source)this.source=undefined;};
    }
    public dispose(): void {this.doc.notifier.unwatch(this.sync);this.stop();void this.context?.close();}
}
export function sampleName(value: string | SampleEntry): string {
    const url = typeof value === "string" ? value : value.url;
    if (typeof value !== "string" && !url) return localSample(value)?.name ?? "Sample";
    try {return decodeURIComponent(new URL(url).pathname.split('/').pop() || 'Sample');} catch {return 'Sample';}
}
