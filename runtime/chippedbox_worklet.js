/* Plain C ABI AudioWorklet host. All engine renders retain the legacy 2048-frame boundary. */
class ChippedBoxProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super();
        this.visualEnabled = false;
        this.visual = {type: 'visual', left: new Float32Array(4096), right: new Float32Array(4096), peakLeft: 0, peakRight: 0};
        this.visualTransfers = [this.visual.left.buffer, this.visual.right.buffer];
        this.visualElapsed = 0;
        this.scopeLeft = new Float32Array(4096);
        this.scopeRight = new Float32Array(4096);
        this.scopeWrite = 0;
        this.engine = null;
        this.hasSong = false;
        this.left = new Float32Array(2048);
        this.right = new Float32Array(2048);
        this.read = 0;
        this.started = false;
        this.rendering = false;
        this.commands = [];
        this.seekRevision = 0;
        this.blockSeekRevision = 0;
        this.nextBlock = { blockHead: 0, blockPlaying: false, blockPreview: false, blockIntro: true, blockOutro: false, blockLoops: -1, blockSeekRevision: 0 };
        this.buffered = false;
        this.elapsed = 0;
        this.changed = true;
        this.blockHead = 0;
        this.blockPlaying = false;
        this.blockIntro = true;
        this.blockOutro = false;
        this.blockPreview = false;
        this.state = { type: 'state', playhead: 0, bar: 0, beat: 0, playing: false, ended: false, previewActive: false, time: 0, sampleRate: sampleRate, secondsPerBar: 1, enableIntro: true, enableOutro: false, loopCount: -1 };
        this.port.onmessage = event => this.command(event.data);
        if (options && options.processorOptions && options.processorOptions.wasm) this.init(options.processorOptions.wasm);
    }
    init(bytes) {
        if (this.engine) throw new Error('WASM already initialized');
        this.engine = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
        this.handle = this.engine.engine_new(sampleRate);
        if (!this.handle) throw new Error('Unsupported sample rate');
        this.pitchBuffer = this.engine.alloc(16);
        this.refresh();
        this.port.postMessage({ type: 'ready' });
    }
    refresh() {
        const e = this.engine;
        this.wasmPitches = new Int32Array(e.memory.buffer, this.pitchBuffer, 4);
        this.wasmLeft = new Float32Array(e.memory.buffer, e.left_ptr(this.handle), 2048);
        this.wasmRight = new Float32Array(e.memory.buffer, e.right_ptr(this.handle), 2048);
    }
    command(m) {
        if (m.type === 'visualEnabled') { this.visualEnabled = m.enabled; return; }
        if (m.type === 'visualRecycle') {
            this.visual.left = m.left; this.visual.right = m.right;
            this.visualTransfers[0] = m.left.buffer; this.visualTransfers[1] = m.right.buffer;
            return;
        }
        // Upload was decoded/prepared on the main thread. Copy in bounded chunks
        // between render quanta; only the metadata swap waits for a block boundary.
        if (m.type === 'dpcmData') {
            const e=this.engine,k=e.alloc(m.key.length),b=e.alloc(m.data.length);
            const text=new Uint8Array(e.memory.buffer,k,m.key.length);
            for(let i=0;i<text.length;i++)text[i]=m.key.charCodeAt(i);
            new Uint8Array(e.memory.buffer,b,m.data.length).set(m.data);
            e.dpcm_install(this.handle,k,m.key.length,b,m.data.length);
            e.free(k,m.key.length);e.free(b,m.data.length);this.refresh();return;
        }
        if (m.type === 'sampleBegin') {
            const e=this.engine, token=e.sample_prepare(this.handle,m.entry,m.sound,m.rate,m.channels,m.frames);
            // prepare can grow memory outside process(); rebuild detached views.
            this.refresh();
            this.port.postMessage({type:'samplePrepared',request:m.request,token});return;
        }
        if(m.type==='sampleDiscard'){this.engine.sample_discard(this.handle,m.token);return;}
        if (m.type === 'sampleChunk') {
            const e=this.engine,p=e.sample_ptr(this.handle,m.token);
            if(p && m.offset>=0 && m.data.length<=4096 && m.offset+m.data.length<=e.sample_len(this.handle,m.token))
                new Float32Array(e.memory.buffer,p+m.offset*4,m.data.length).set(m.data);
            this.port.postMessage({type:"sampleChunked",request:m.request});
            return;
        }

        if (this.started && m.type !== 'dispose') {
            if (m.type === 'song') {
                const e = this.engine, p = e.alloc(m.song.length);
                const bytes = new Uint8Array(e.memory.buffer, p, m.song.length);
                for (let i = 0; i < bytes.length; i++) bytes[i] = m.song.charCodeAt(i);
                m.prepared = e.prepare_song(p, bytes.length);
                e.free(p, bytes.length);
                this.refresh();
            }
            this.commands.push(m); return;
        }
        if (m.type === 'init') { this.init(m.wasm); return; }
        const e = this.engine, h = this.handle;
        if (!e) throw new Error('Command before initialization');
        if (m.type === 'song') {
            // URL fragments are ASCII. No TextEncoder is needed in AudioWorkletGlobalScope.
            if (m.prepared) e.commit_song(h, m.prepared);
            else {
            const p = e.alloc(m.song.length);
            const b = new Uint8Array(e.memory.buffer, p, m.song.length);
            for (let i = 0; i < b.length; i++) b[i] = m.song.charCodeAt(i);
            e.set_song(h, p, b.length); e.free(p, b.length);
            }
            if (!m.prepared) this.refresh();
            this.hasSong = true;
            this.beatsPerBar = m.beatsPerBar;
            this.ticksPerBeat = m.ticksPerBeat || m.partsPerBeat * 4;
            this.bpm = m.bpm;
            this.loopStart = m.loopStart;
            this.loopLength = m.loopLength;
            this.barCount = m.barCount;
        } else if (m.type === 'property') e.set_property(h, m.key, +m.value);
        else if (m.type === 'transport') e.transport(h, m.command, m.value || 0);
        else if (m.type === 'piano' || m.type === 'preview') {
            const notes = this.wasmPitches;
            notes.fill(0);
            for (let i = 0; i < Math.min(4, m.pitches.length); i++) notes[i] = m.pitches[i];
            if (m.type === 'piano') e.live_input(h, m.channel, m.instrument, this.pitchBuffer, Math.min(4, m.pitches.length), +m.pressed);
            else e.preview(h, m.channel, m.instrument, this.pitchBuffer, Math.min(4, m.pitches.length), m.duration);
        } else if(m.type==='sampleCommit') {const ok=e.sample_commit(h,m.token);this.port.postMessage({type:'sampleCommitted',request:m.request,ok:!!ok});}
        else if(m.type==='sampleRemove') e.sample_remove(h,m.entry);
        else if(m.type==='samplesClear') e.samples_clear(h);
        else if (m.type === 'stopPreview') e.stop_preview(h);
        else if (m.type === 'dispose') { for (const command of this.commands) if (command.prepared) e.discard_song(command.prepared); this.commands.length = 0; this.rendering = false; this.left.fill(0); this.right.fill(0); e.free(this.pitchBuffer, 16); e.engine_free(h); this.engine = null; }
        if (m.seekRevision !== undefined) this.seekRevision = m.seekRevision;
        this.pendingChange = true;

    }
    process(inputs, outputs) {
        const out = outputs[0];
        if (!out || !out.length) return true;
        const n = out[0].length;
        if (!this.started && this.engine && this.hasSong) this.read = 0;
        // One block of startup silence buys sixteen quanta to prepare the next
        // exact legacy callback. Commands are committed only at begin boundaries.
        if (this.engine && this.hasSong && this.read === 0) {
            if (this.rendering) throw new Error('Incremental block missed its deadline');
            if (this.buffered) {
                this.left.set(this.wasmLeft); this.right.set(this.wasmRight);
                Object.assign(this, this.nextBlock);
            }
            this.started = false;
            for (let i = 0; i < this.commands.length; i++) this.command(this.commands[i]);
            this.commands.length = 0;
            this.started = true;
            const e = this.engine, h = this.handle;
            const next = this.nextBlock;
            next.blockSeekRevision = this.seekRevision;
            next.blockHead = e.get_property(h, 4); next.blockPlaying = !!e.get_property(h, 5);
            next.blockPreview = !!e.get_property(h, 10); next.blockIntro = !!e.get_property(h, 2);
            next.blockOutro = !!e.get_property(h, 3); next.blockLoops = e.get_property(h, 1);
            next.blockBpm = this.bpm; next.blockTicksPerBeat = this.ticksPerBeat;
            next.blockBeatsPerBar = this.beatsPerBar; next.blockLoopStart = this.loopStart;
            next.blockLoopLength = this.loopLength; next.blockBarCount = this.barCount;
            this.buffered = true;
            this.changed = this.changed || this.pendingChange;
            this.pendingChange = false;
            e.process_begin(h);
            this.rendering = true;
        }
        if (this.rendering) {
            this.rendering = !this.engine.process_step(this.handle);
            if (!this.rendering) this.nextBlock.blockEnded = !!this.engine.get_property(this.handle, 12);
        }
        for (let i = 0; i < n; i++) {
            out[0][i] = this.left[this.read];
            if (out.length > 1) out[1][i] = this.right[this.read];
            this.scopeLeft[this.scopeWrite] = out[0][i];
            this.scopeRight[this.scopeWrite] = out.length > 1 ? out[1][i] : out[0][i];
            this.scopeWrite = (this.scopeWrite + 1) & 4095;
            this.read = (this.read + 1) % 2048;
        }
        if (this.visualEnabled && this.visual.left.length) {
            const v = this.visual;
            for (let i = 0; i < n; i++) {
                v.peakLeft = Math.max(v.peakLeft, Math.abs(out[0][i]));
                v.peakRight = Math.max(v.peakRight, Math.abs(out.length > 1 ? out[1][i] : out[0][i]));
            }
            this.visualElapsed += n;
            if (this.visualElapsed >= sampleRate / 60) {
                this.visualElapsed = 0;
                for (let i = 0; i < 4096; i++) {
                    const index = (this.scopeWrite + i) & 4095;
                    v.left[i] = this.scopeLeft[index]; v.right[i] = this.scopeRight[index];
                }
                this.port.postMessage(v, this.visualTransfers);
                v.peakLeft = v.peakRight = 0;
            }
        }
        this.elapsed += n;
        if (this.engine && this.hasSong && (this.changed || this.elapsed >= sampleRate / 60)) {
            this.elapsed = 0; this.changed = false;
            const s = this.state;
            const beats = this.blockBeatsPerBar || this.beatsPerBar;
            const ticksPerBeat = this.blockTicksPerBeat || this.ticksPerBeat;
            const bpm = this.blockBpm || this.bpm;
            const loopStart = this.blockLoopStart ?? this.loopStart;
            const loopLength = this.blockLoopLength ?? this.loopLength;
            const bars = this.blockBarCount || this.barCount;
            // Precise-BPM tick grid (transport.rs): tick k starts at floor(k*hz*6000/(centiBpm*ticksPerBeat)).
            const centi = Math.round(bpm * 100), ticks = beats * ticksPerBeat, bar0 = Math.max(0, Math.floor(this.blockHead));
            const tickStart = (k) => Math.floor(k * sampleRate * 6000.0 / (centi * ticksPerBeat));
            // Acknowledge the seek belonging to the audible buffered block.
            s.seekRevision = this.blockSeekRevision;
            s.secondsPerBar = (tickStart((bar0 + 1) * ticks) - tickStart(bar0 * ticks)) / sampleRate;
            s.playhead = this.blockHead + (this.blockPlaying ? (this.read || 2048) / sampleRate / s.secondsPerBar : 0);
            const looping = !this.blockOutro || this.blockLoops > 1;
            const end = looping ? Math.max(loopStart + loopLength, Math.floor(this.blockHead) + 1) : bars;
            if (this.blockHead < end && s.playhead >= end) s.playhead = looping ? s.playhead - end + loopStart : 0;
            s.bar = Math.floor(s.playhead); s.beat = Math.floor((s.playhead - s.bar) * beats);
            s.playing = this.blockPlaying; s.ended = !this.blockPlaying && !!this.blockEnded;
            s.previewActive = this.blockPreview;
            s.time = currentTime + n / sampleRate;
            s.enableIntro = this.blockIntro; s.enableOutro = this.blockOutro; s.loopCount = this.blockLoops;
            this.port.postMessage(s);
        }
        return true;
    }
}
registerProcessor('chippedbox-engine', ChippedBoxProcessor);

