import { Config as c } from '../model';
interface EngineExports extends WebAssembly.Exports {
 memory: WebAssembly.Memory;
 samples_prepare_dpcm(handle:number):void;
 sample_prepare(handle:number,entry:number,sound:number,rate:number,channels:number,frames:number):number;
 sample_ptr(handle:number,token:number):number;
 sample_commit(handle:number,token:number):number;
 engine_new(rate: number): number;
 engine_free(handle: number): void;
 alloc(length: number): number;
 free(ptr: number, length: number): void;
 set_song(handle: number, ptr: number, length: number): number;
 set_property(handle: number, key: number, value: number): void;
 get_property(handle: number, key: number): number;
 transport(handle: number, command: number, value: number): void;
 render(handle: number, frames: number): number;
 left_ptr(handle: number): number;
 right_ptr(handle: number): number;
}
self.onmessage = async event => {
 try {
  const {url, song, intro, outro, loops, loopStart, samples=[]} = event.data;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Export WASM fetch: ' + response.status);
  const module = await WebAssembly.compile(await response.arrayBuffer());
  const tables = [Array.from(c.sineWave), c.filterBases.map(x=>Math.pow(2,-x)),
   c.chorusOffsets.map((x,i)=>Math.pow(2,(x+c.chorusIntervals[i])/12)),
   c.chorusOffsets.map((x,i)=>Math.pow(2,(x-c.chorusIntervals[i])/12)),
   c.effectVibratos.map(x=>Math.pow(2,x/12)-1), c.volumeValues.map(x=>Math.pow(2,-x)),
   [0,1,2,3].map(x=>Math.pow(x/4,.667)*.425),
   Array.from({length:169},(_,i)=>Math.pow(2,(i-84)/12)),
   ...[24,48,60].map(d=>Array.from({length:169},(_,i)=>Math.pow(2,-(i-84)/d))),
   Array.from({length:425},(_,i)=>Math.pow(2,((Math.floor(i/25)-8)/8+(i%25)-12)/12)),
   Array.from({length:16},(_,i)=>(Math.pow(16,i/15)-1)/15)];
  const e = new WebAssembly.Instance(module, {math: {table:(kind: number,index: number)=>tables[kind][index], pow:(x: number,y: number)=>Math.pow(x,y), sin:(x: number)=>Math.sin(x), cos:(x: number)=>Math.cos(x), exp:(x: number)=>Math.exp(x), log:(x: number)=>Math.log(x), sqrt:(x: number)=>Math.sqrt(x)}}).exports as EngineExports;
  const h = e.engine_new(44100);
  try {
   const bytes = new TextEncoder().encode(song), p = e.alloc(bytes.length);
   new Uint8Array(e.memory.buffer,p,bytes.length).set(bytes);
   const loaded = e.set_song(h,p,bytes.length); e.free(p,bytes.length);
   if (!loaded) throw new Error('Export song decode failed');
   for(const sample of samples) {
    const frames=sample.channels[0].length, token=e.sample_prepare(h,sample.entry,sample.sound,sample.rate,sample.channels.length,frames);
    if(!token)throw new Error('Export sample PCM capacity exceeded');
    const pcm=new Float32Array(e.memory.buffer,e.sample_ptr(h,token),frames*sample.channels.length);
    sample.channels.forEach((channel:Float32Array,index:number)=>pcm.set(channel,index*frames));
    if(!e.sample_commit(h,token))throw new Error('Export sample commit failed');
   }
   e.samples_prepare_dpcm(h);
   e.set_property(h,2,+intro); e.set_property(h,3,+outro); e.set_property(h,1,loops);
   if (!intro) for(let i=0;i<loopStart;i++) e.transport(h,2,0);
   const frames=e.get_property(h,8), left=new Float32Array(frames), right=new Float32Array(frames);
   let lastPost=0;
   for(let offset=0;offset<frames;offset+=4096) {
    const n=Math.min(4096,frames-offset);
    if(!e.render(h,n)) throw new Error('Export render failed');
    left.set(new Float32Array(e.memory.buffer,e.left_ptr(h),n),offset);
    right.set(new Float32Array(e.memory.buffer,e.right_ptr(h),n),offset);
    const now=performance.now();
    if(now-lastPost>=50){lastPost=now;self.postMessage({progress:(offset+n)/frames});}
   }
   self.postMessage({left,right,sampleRate:44100}, {transfer:[left.buffer,right.buffer]});
  } finally { e.engine_free(h); }
 } catch(error) { self.postMessage({error:String(error)}); }
};
