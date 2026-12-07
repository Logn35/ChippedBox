import {rememberPcm, samplesForSong, subscribePcm} from '../samples/pcm';
/* ES5-style EngineClient: drives the WASM engine in an AudioWorklet (playback) or synchronously (export). */
import { Song } from "../model/index";
const beepbox = { Song };
(function (ns) {
    var bytesPromise, modulePromise, wasmModule;
    var base = new URL(import.meta.env?.BASE_URL ?? "/", location.href).href;
    function load() {
        if (!modulePromise) {
            bytesPromise = fetch(globalThis.__chippedboxAssets?.['chippedbox_engine.wasm'] || base + 'chippedbox_engine.wasm').then(function (r) { if (!r.ok) throw new Error('WASM fetch: ' + r.status); return r.arrayBuffer(); });
            modulePromise = bytesPromise.then(function (bytes) { wasmModule = new WebAssembly.Module(bytes); return wasmModule; });
        }
        return modulePromise;
    }
    function EngineClient(song, offline) {
        var self = this;
        this._song = typeof song === 'string' || !song ? new ns.Song(song) : song;
        this._offline = !!offline;
        this._values = [1, -1, true, false, 0, false];
        this._pitches = [0]; this._channel = 0; this._instrument = 0; this._pressed = false;
        this.liveInputSerial = 0;
        this.visualization = {left: new Float32Array(4096), right: new Float32Array(4096), peakLeft: 0, peakRight: 0};
        this._visualEnabled = false;
        this._preview = false;
        this._queue = [];
        this._samples = new Map(); this._sampleRequests = new Map(); this._sampleSerial=0; this._sampleRevisions=new Map();
        this._seekRevision = 0;
        this._state = { playhead: 0, playing: false, previewActive: false, time: 0, secondsPerBar: 1 };
        this._ctx = null; this._node = null; this._pendingSong = false; this._disposed = false;
        // Decodes complete independently of song edits, including during playback.
        this._unsubscribePcm = subscribePcm(function () { self._syncSamples(); });
        this.ready = load().then(function () {
            if (self._disposed) return;
            self._exports = new WebAssembly.Instance(wasmModule).exports;
            self._handle = self._exports.engine_new(44100);
            self._syncMainSong();
            for (var k = 0; k < 6; k++) self._exports.set_property(self._handle, k, +self._values[k]);
        });
        // Keep initialization errors visible without an unhandled rejection before play.
        this.ready.catch(function (error) { console.error('ChippedBox WASM initialization failed', error); });
    }
    EngineClient.prototype.setVisualizationEnabled = function(enabled) {
        this._visualEnabled = enabled;
        if(this._node)this._node.port.postMessage({type:'visualEnabled',enabled:enabled});
    };
    EngineClient.load = load;
    EngineClient.prototype._syncMainSong = function () {
        if (!this._exports || !this._song) return;
        var text = this._song.toBase64String(), e = this._exports, p = e.alloc(text.length);
        var bytes = new Uint8Array(e.memory.buffer, p, text.length);
        for (var i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
        e.set_song(this._handle, p, text.length); e.free(p, text.length);
        this._syncSamples();
        this._prepareDpcm();
    };
    EngineClient.prototype._syncSamples = function () {
        if (!this._exports || this._disposed) return;
        var wanted=samplesForSong(this._song.samples||[]), keys=new Set(wanted.map(function(s){return s.entry+':'+s.sound;}));
        for(var previous of this._samples.values())if(!keys.has(previous.entry+':'+previous.sound))this.removeSample(previous.entry);
        for(var sample of wanted) {
            var previous=this._samples.get(sample.entry+':'+sample.sound);
            if(previous && previous.channels===sample.channels)continue;
            this._installSample(sample);this._samples.set(sample.entry+':'+sample.sound,sample);
            if(this._node)this._uploadWorkletSample(sample).catch(function(error){console.error('Sample upload failed',error);});
        }
    };
    EngineClient.prototype._songMessage = function () {
        var s = this._song;
        return { type: 'song', song: s.toBase64String(), bpm: s.getBeatsPerMinute(), beatsPerBar: s.beatsPerBar, partsPerBeat: s.partsPerBeat, ticksPerBeat: s.ticksPerBeat || s.partsPerBeat * 4, barCount: s.barCount, loopStart: s.loopStart, loopLength: s.loopLength };
    };
    EngineClient.prototype._send = function (message) {
        if (this._node) this._node.port.postMessage(message);
        else if (!this._offline) this._queue.push(message);
    };
    EngineClient.prototype.syncSong = function () {
        if (this._pendingSong || !this._song) return;
        var self = this;
        this._pendingSong = true;
        requestAnimationFrame(function () {
            self._pendingSong = false;
            if (self._disposed) return;
            self._syncMainSong();
            var m = self._songMessage();
            if (m.song !== self._lastSong) { self._lastSong = m.song; self._send(m); }
        });
    };
    EngineClient.prototype._flushSong = function () {
        if (!this._song) return;
        var m = this._songMessage();
        if (m.song !== this._lastSong) { this._lastSong = m.song; this._send(m); }
    };
    EngineClient.prototype._start = function () {
        if (this._offline || this._disposed) return;
        var self = this;
        if (!this._ctx) {
            var Audio = window.AudioContext || window.webkitAudioContext;
            this._ctx = new Audio();
            // resume is deliberately called synchronously in the user gesture.
            this._ctx.resume();
            this._starting = Promise.all([bytesPromise, this._ctx.audioWorklet.addModule(globalThis.__chippedboxAssets?.['chippedbox_worklet.js'] || base + 'chippedbox_worklet.js')]).then(function (values) {
                if (self._disposed) return;
                self._node = new AudioWorkletNode(self._ctx, 'chippedbox-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { wasm: values[0] } });
                self._node.port.onmessage = function (event) {
                    if (event.data.type === 'visual') {
                        var v = event.data;
                        self.visualization.left.set(v.left); self.visualization.right.set(v.right);
                        self.visualization.peakLeft = v.peakLeft; self.visualization.peakRight = v.peakRight;
                        self._node.port.postMessage({type:'visualRecycle',left:v.left,right:v.right},[v.left.buffer,v.right.buffer]);
                        return;
                    }
                    if (event.data.type !== 'state') {
                        var pending=self._sampleRequests.get(event.data.request);
                        if(pending){self._sampleRequests.delete(event.data.request);pending(event.data);}return;
                    }
                    // Audible blocks can predate an immediate main-thread seek.
                    // Keep that seek authoritative until its block is reported.
                    if ((event.data.seekRevision || 0) < self._seekRevision) return;
                    // The startup latency block predates queued seek/play commands.
                    // Do not briefly follow its zero head before audible playback starts.
                    if (self.playing && !event.data.playing && !event.data.ended) return;
                    self._state = event.data;
                    self._values[2] = event.data.enableIntro; self._values[3] = event.data.enableOutro;
                    self._values[1] = event.data.loopCount;
                    if (event.data.ended) self._values[5] = false;
                    self._preview = event.data.previewActive;
                };
                self._node.onprocessorerror = function () { self._values[5] = false; console.error('ChippedBox AudioWorklet failed'); };
                self._node.port.postMessage({type:'visualEnabled',enabled:self._visualEnabled});
                self._node.port.postMessage(self._songMessage());
                for (var i = 0; i < self._queue.length; i++) self._node.port.postMessage(self._queue[i]);
                self._queue.length = 0;
                self._node.connect(self._ctx.destination);
                for(var form of self._dpcmForms||[])self._node.port.postMessage(form);
                self._samples.forEach(function(sample){self._uploadWorkletSample(sample).catch(function(error){console.error('Sample upload failed',error);});});
            }).catch(function (error) { self._values[5] = false; console.error('ChippedBox audio failed', error); });
        } else this._ctx.resume();
    };
    EngineClient.prototype.play = function () { this._flushSong(); this._set(5, true); this._start(); };
    EngineClient.prototype.pause = function () { this._state.playhead = this.playhead; this._state.time = this._ctx ? this._ctx.currentTime : 0; this._set(5, false); };
    EngineClient.prototype.maintainLiveInput = function () { this._flushSong(); this._start(); };
    EngineClient.prototype.setSong = function (song) { this.song = typeof song === 'string' || !song ? new ns.Song(song) : song; };
    EngineClient.prototype._set = function (key, value) {
        this._values[key] = value;
        if (this._exports) this._exports.set_property(this._handle, key, +value);
        this._send({ type: 'property', key: key, value: value, seekRevision: key === 4 ? ++this._seekRevision : undefined });
    };
    EngineClient.prototype._transport = function (command, value) {
        if (this._exports) {
            if (!this._offline) this._exports.set_property(this._handle, 4, this.playhead);
            this._exports.transport(this._handle, command, value || 0);
        }
        this._send({ type: 'transport', command: command, value: value, seekRevision: ++this._seekRevision });
        if (this._exports) this._state.playhead = this._exports.get_property(this._handle, 4);
        this._state.time = this._ctx ? this._ctx.currentTime : 0;
    };
    EngineClient.prototype.snapToStart = function () { this._values[2] = true; this._transport(0, 0); };
    EngineClient.prototype.snapToBar = function (bar) { this._transport(1, bar === undefined ? Math.floor(this.playhead) : bar); };
    EngineClient.prototype.nextBar = function () { this._transport(2, 0); };
    EngineClient.prototype.prevBar = function () { this._transport(3, 0); };
    EngineClient.prototype._piano = function () { this._send({ type: 'piano', pitches: this._pitches.slice(), channel: this._channel, instrument: this._instrument, pressed: this._pressed }); };
    EngineClient.prototype.previewAddedNotes = function (channel, pitches, instrument, duration) {
        if (!pitches.length) return;
        this._flushSong(); this._preview = true; this.liveInputSerial++;
        this._send({ type: 'preview', channel: channel, pitches: Array.prototype.slice.call(pitches), instrument: instrument, duration: duration * ((this._song.ticksPerBeat || this._song.partsPerBeat * 4) / 4) / this._song.partsPerBeat }); this._start();
    };
    EngineClient.prototype.stopNotePreview = function () { this._preview = false; this._send({ type: 'stopPreview' }); };
    EngineClient.prototype._sampleRequest = function(message) {
        if(this._disposed||!this._node)return Promise.reject(new Error('Audio worklet is unavailable'));
        var self=this;message.request=++this._sampleSerial;
        return new Promise(function(resolve){self._sampleRequests.set(message.request,resolve);self._node.port.postMessage(message);});
    };
    EngineClient.prototype._uploadWorkletSample = async function(sample) {
        var key=sample.entry+':'+sample.sound,revision=(this._sampleRevisions.get(key)||0)+1;
        this._sampleRevisions.set(key,revision);
        var response=await this._sampleRequest({type:'sampleBegin',entry:sample.entry,sound:sample.sound,rate:sample.rate,channels:sample.channels.length,frames:sample.channels[0].length});
        if(!response.token)throw new Error(response.error||'Sample PCM capacity exceeded');
        var valid=()=>{if(this._disposed||this._sampleRevisions.get(key)!==revision){if(this._node&&!this._disposed)this._node.port.postMessage({type:'sampleDiscard',token:response.token});return false;}return true;};
        if(!valid())return;
        var offset=0;
        for(var channel of sample.channels)for(var start=0;start<channel.length;start+=4096){
            var data=channel.slice(start,start+4096);
            await this._sampleRequest({type:'sampleChunk',token:response.token,offset:offset,data:data});offset+=data.length;
            if(!valid())return;
        }
        var result=await this._sampleRequest({type:'sampleCommit',token:response.token});
        if(!result.ok)throw new Error('Sample commit failed');
    };
    EngineClient.prototype.uploadSample = async function(entry,sound,audio) {
        await this.ready;if(this._disposed)throw new Error('Engine disposed');
        if(!Number.isInteger(entry)||entry<0||entry>0xffffffff||!Number.isInteger(sound)||sound<0||sound>0xffffffff||!Number.isInteger(audio.rate)||audio.rate<=0||audio.rate>0xffffffff||!audio.channels.length||audio.channels.length>32||!audio.channels[0].length||audio.channels.some(function(c){return c.length!==audio.channels[0].length||c.some(function(n){return !Number.isFinite(n);});}))throw new Error('Invalid PCM');
        var sample={entry:entry,sound:sound,rate:audio.rate,channels:audio.channels.map(function(c){return c.slice();})};
        this._installSample(sample);
        this._samples.set(entry+':'+sound,sample);
        var bankEntry=this._song.samples.find(function(e){return e.id===entry;});
        if(bankEntry)rememberPcm(bankEntry,sound,sample);
        if(this._node)await this._uploadWorkletSample(sample);
    };
    EngineClient.prototype._installSample = function(sample) {
        var e=this._exports,h=this._handle,frames=sample.channels[0].length,token=e.sample_prepare(h,sample.entry,sample.sound,sample.rate,sample.channels.length,frames);
        if(!token)throw new Error('Sample PCM capacity exceeded');
        var pcm=new Float32Array(e.memory.buffer,e.sample_ptr(h,token),frames*sample.channels.length);
        sample.channels.forEach(function(c,i){pcm.set(c,i*frames);});
        if(!e.sample_commit(h,token)){e.sample_discard(h,token);throw new Error('Sample commit failed');}
        this._prepareDpcm();
    };
    // Encoding runs in this main-thread instance. The worklet receives at most
    // 4081 already-encoded bytes and installs them between process callbacks.
    EngineClient.prototype._prepareDpcm = function() {
        if(!this._exports)return;
        var e=this._exports,h=this._handle,self=this;
        this._dpcmForms=[];
        for(var channel of this._song.channels)for(var ins of channel.instruments)for(var key of ins.state.params.dpcm_kit||[]) {
            if(!key||!("sound" in key.sound))continue;
            var bank=this._song.samples.find(s=>s.id===key.sound.entry),hash=new TextEncoder().encode(bank?.hash||bank?.url||String(key.sound.entry)),hp=e.alloc(hash.length);
            new Uint8Array(e.memory.buffer,hp,hash.length).set(hash);
            var encoded=e.dpcm_encode(h,key.sound.entry,key.sound.sound,hp,hash.length,key.trim_start,key.trim_end===null?0xffffffff:key.trim_end,key.gain,key.quality,key.start===null?-1:key.start,+key.loop);
            e.free(hp,hash.length);
            if(!encoded)continue;
            var bytes=new Uint8Array(e.memory.buffer,e.dpcm_bytes(encoded),e.dpcm_length(encoded)).slice();
            e.dpcm_free(encoded);
            var text=JSON.stringify(key),kp=e.alloc(text.length),bp=e.alloc(bytes.length);
            for(var i=0;i<text.length;i++)new Uint8Array(e.memory.buffer,kp,text.length)[i]=text.charCodeAt(i);
            new Uint8Array(e.memory.buffer,bp,bytes.length).set(bytes);
            e.dpcm_install(h,kp,text.length,bp,bytes.length);e.free(kp,text.length);e.free(bp,bytes.length);
            var form={type:'dpcmData',key:text,data:bytes};this._dpcmForms.push(form);
            if(this._node)this._node.port.postMessage(form);
        }
    };
    EngineClient.prototype.removeSample = function(entry) {
        this._samples.forEach((sample,key)=>{if(sample.entry===entry){this._samples.delete(key);this._sampleRevisions.set(key,(this._sampleRevisions.get(key)||0)+1);}});
        if(this._exports)this._exports.sample_remove(this._handle,entry);this._send({type:'sampleRemove',entry:entry});
    };
    EngineClient.prototype.copySamplesTo = async function(other) {
        for(var sample of this._samples.values())await other.uploadSample(sample.entry,sample.sound,{rate:sample.rate,channels:sample.channels});
    };
    EngineClient.prototype.synthesize = function (l, r, frames) {
        if (!this._exports) throw new Error('Await EngineClient.ready before exporting');
        var e = this._exports, h = this._handle;
        for (var offset = 0; offset < frames; offset += 4096) {
            var n = Math.min(4096, frames - offset); e.render(h, n);
            l.set(new Float32Array(e.memory.buffer, e.left_ptr(h), n), offset);
            r.set(new Float32Array(e.memory.buffer, e.right_ptr(h), n), offset);
        }
    };
    EngineClient.prototype.dispose = function () {
        this._disposed = true;
        this._unsubscribePcm();
        this._sampleRequests.forEach(function(resolve){resolve({error:'Engine disposed'});});this._sampleRequests.clear();
        if (this._node) { this._node.port.postMessage({ type: 'dispose' }); this._node.disconnect(); }
        if (this._ctx) this._ctx.close();
        if (this._exports) { this._exports.engine_free(this._handle); this._exports = null; }
    };
    Object.defineProperty(EngineClient.prototype, 'song', { get: function () { return this._song; }, set: function (s) { this._song = s; this.syncSong(); } });
    ['volume', 'loopCount', 'enableIntro', 'enableOutro'].forEach(function (name, key) { Object.defineProperty(EngineClient.prototype, name, { get: function () { return this._values[key]; }, set: function (v) { this._set(key, v); } }); });
    Object.defineProperty(EngineClient.prototype, 'playing', { get: function () { return !!this._values[5]; } });
    Object.defineProperty(EngineClient.prototype, 'playhead', { get: function () {
        var s = this._state, head = s.playhead;
        if (this.playing && s.playing && this._ctx) head += Math.max(0, this._ctx.currentTime - s.time) / s.secondsPerBar;
        if (this._song) { var looping = !this.enableOutro || this.loopCount > 1; var end = looping ? Math.max(this._song.loopStart + this._song.loopLength, Math.floor(s.playhead) + 1) : this._song.barCount; if (s.playhead < end && head >= end) head = looping ? this._song.loopStart + (head - end) % this._song.loopLength : 0; head = Math.min(this._song.barCount, head); }
        return head;
    }, set: function (v) { this._state.playhead = v; this._state.time = this._ctx ? this._ctx.currentTime : 0; this._set(4, v); } });
    Object.defineProperty(EngineClient.prototype, 'samplesPerSecond', { get: function () { return this._offline || !this._ctx ? 44100 : this._ctx.sampleRate; } });
    EngineClient.prototype.getSamplesPerArpeggio = function () { // nominal (floor) tick length; actual ticks alternate floor/ceil of the exact length
         return Math.floor(this.samplesPerSecond / ((this._song.getBeatsPerMinute() / 60 * ((this._song.ticksPerBeat || this._song.partsPerBeat * 4) / 4)) * 4)); };
    Object.defineProperty(EngineClient.prototype, 'totalBars', { get: function () { return this._song ? this._song.barCount : 0; } });
    // Precise-BPM tick grid (engine transport.rs): tick k starts at floor(k*hz*6000/(centiBpm*ppb*4)).
    EngineClient.prototype._barStart = function (bar) { const s = this._song, ticks = s.ticksPerBeat || s.partsPerBeat * 4; return Math.floor(bar * s.beatsPerBar * ticks * this.samplesPerSecond * 6000.0 / (s.bpm * ticks)); };
    Object.defineProperty(EngineClient.prototype, 'totalSamples', { get: function () { const s = this._song; if (!s) return 0; const ls = s.loopStart, le = s.loopStart + s.loopLength; return (this.loopCount < 0 ? 1 : this.loopCount) * (this._barStart(le) - this._barStart(ls)) + (this.enableIntro ? this._barStart(ls) - this._barStart(0) : 0) + (this.enableOutro ? this._barStart(s.barCount) - this._barStart(le) : 0); } });
    Object.defineProperty(EngineClient.prototype, 'totalSeconds', { get: function () { return this.totalSamples / this.samplesPerSecond; } });
    Object.defineProperty(EngineClient.prototype, 'previewActive', { get: function () { return this._preview; } });
    Object.defineProperty(EngineClient.prototype, 'audioSuspended', { get: function () { return !!this._ctx && this._ctx.state === 'suspended'; } });
    Object.defineProperty(EngineClient.prototype, 'pianoPressed', { get: function () { return this._pressed; }, set: function (v) { if (v && !this._pressed) this.liveInputSerial++; this._pressed = v; this._piano(); if (v) this.maintainLiveInput(); } });
    Object.defineProperty(EngineClient.prototype, 'pianoPitch', { get: function () { return this._pitches; }, set: function (v) { this._pitches = v; this._piano(); } });
    Object.defineProperty(EngineClient.prototype, 'pianoChannel', { get: function () { return this._channel; }, set: function (v) { this._channel = v; this._piano(); } });
    Object.defineProperty(EngineClient.prototype, 'pianoInstrument', { get: function () { return this._instrument; }, set: function (v) { this._instrument = v; this._piano(); } });
    ns.EngineClient = EngineClient;
})(beepbox);
export default beepbox.EngineClient;
