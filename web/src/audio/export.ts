import {Song} from '../model';
import {samplesForSong} from '../samples/pcm';
import ExportWorker from './export-worker?worker&inline';
export function renderExport(song: string, intro: boolean, outro: boolean, loops: number, loopStart: number, signal?: AbortSignal, onProgress?: (fraction: number) => void): Promise<{left: Float32Array; right: Float32Array; sampleRate: number}> {
 const worker = new ExportWorker();
 return new Promise((resolve,reject) => {
  const finish = () => { signal?.removeEventListener('abort', onAbort); worker.terminate(); };
  const fail = (error: unknown) => { finish(); reject(error); };
  const onAbort = () => fail(new DOMException('Export cancelled', 'AbortError'));
  if (signal?.aborted) { onAbort(); return; }
  signal?.addEventListener('abort', onAbort, {once:true});
  worker.onerror = event => fail(new Error(event.message));
  worker.onmessage = event => { if (typeof event.data.progress === 'number') { onProgress?.(event.data.progress); return; } finish(); event.data.error ? reject(new Error(event.data.error)) : resolve(event.data); };
  worker.postMessage({url:(globalThis as unknown as {__chippedboxAssets?: Record<string,string>}).__chippedboxAssets?.['chippedbox_export.wasm'] || new URL('chippedbox_export.wasm',document.baseURI).href,song,intro,outro,loops,loopStart,samples:samplesForSong(new Song(song).samples)});
 });
}
