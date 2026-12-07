import Client from './client.js';
import type { Song } from '../model';
export interface EngineClient {
 visualization: {left: Float32Array; right: Float32Array; peakLeft: number; peakRight: number};
 setVisualizationEnabled(enabled: boolean): void;
 uploadSample(entry:number,sound:number,audio:import('../samples/loader').DecodedSample):Promise<void>;
 removeSample(entry:number):void; copySamplesTo(other:EngineClient):Promise<void>;
 song: Song; ready: Promise<void>; volume: number; loopCount: number; enableIntro: boolean; enableOutro: boolean;
 readonly playing: boolean; playhead: number; readonly samplesPerSecond: number; readonly totalSamples: number; readonly totalBars: number; readonly totalSeconds: number;
 pianoPressed: boolean; pianoPitch: number[]; pianoChannel: number; pianoInstrument: number; liveInputSerial: number;
 readonly previewActive: boolean; readonly audioSuspended: boolean;
 play(): void; pause(): void; syncSong(): void; setSong(song: Song | string): void; snapToStart(): void; snapToBar(bar?: number): void; nextBar(): void; prevBar(): void;
 maintainLiveInput(): void; previewAddedNotes(channel: number, pitches: number[], instrument: number, duration: number): void; stopNotePreview(): void;
 synthesize(left: Float32Array, right: Float32Array, frames: number): void; getSamplesPerArpeggio(): number; dispose(): void;
}
export const EngineClient = Client as unknown as { new(song: Song | string, offline?: boolean): EngineClient };
