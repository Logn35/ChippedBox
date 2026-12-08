use crate::{
    devices::{DeviceKind, RenderCtx},
    drums,
    effects::{insert_table, InsertTable},
    post::Post,
    tone::Tone,
};
use cb_model::Song;
/// A song view built off the audio thread: the legacy projection the devices
/// read, plus the resolved post-mix insert parameters (from DeviceState).
pub struct PreparedSong {
    pub source_channels: Vec<(usize, bool)>,
    pub song: cb_model::legacy::Song,
    pub inserts: InsertTable,
    pub sequences: crate::modulators::sequences::SequenceTable,
    /// Precise tempo in centi-BPM (the legacy projection only carries a tempo index).
    pub bpm: u32,
    /// Voice-update cadence, independent of the future 24-part note store.
    pub ticks_per_beat: u32,
    /// Per channel/instrument 2A03 sweep settings.
    pub dpcm_kits: Vec<Vec<Vec<Option<cb_model::DpcmKey>>>>,
    pub sweeps: crate::devices::ricoh_2a03::sweep::SweepTable,
    pub pitches: crate::effects::pitch::PitchTable,
}
impl PreparedSong {
    pub fn new(song: &Song) -> Self {
        let mut expanded=song.clone();let mut source_channels=vec![];
        for c in &mut expanded.channels {for p in &mut c.patterns {for n in &mut p.notes {n.instrument=if song.instrument_mode==4 {Some(n.instrument.unwrap_or(p.instrument).clamp(0,c.instruments.len() as i32-1))} else {None};}}}
        if song.instrument_mode==0 {for c in &mut expanded.channels {for p in &mut c.patterns {p.instrument=0;}}}
        if matches!(song.instrument_mode,2|3) {
            expanded.channels.clear();let mut pitches=0;
            for (ci,c) in song.channels.iter().enumerate() {
                // Stable instrument voices preserve phase and release across subset changes.
                let layers=if song.instrument_mode==3 {c.instruments.len().min(4)} else {c.instruments.len()};
                for layer in 0..layers {
                    let mut voice=c.clone();
                    for p in &mut voice.patterns {
                        let list=if song.instrument_mode==3 {(0..c.instruments.len() as i32).collect()} else {p.instrument_list()};
                        p.instrument=layer as i32;
                        if !list.contains(&(layer as i32)) {p.notes.clear();}
                    }
                    expanded.channels.push(voice);source_channels.push((ci,layer==0));
                    if ci<song.pitch_channel_count as usize {pitches+=1;}
                }
            }
            expanded.pitch_channel_count=pitches;expanded.drum_channel_count=expanded.channels.len() as i32-pitches;
        } else {source_channels=(0..song.channel_count()).map(|i|(i,true)).collect();}
        let song=&expanded;
        let mut legacy = song.to_legacy();
        for (c,source) in legacy.channels.iter_mut().zip(song.wire_song().channels) {c.patterns=source.patterns;}
        for (c,source) in legacy.channels.iter_mut().zip(&song.channels) {for (i,source) in c.instruments.iter_mut().zip(&source.instruments) {i.volume=source.volume;i.pan=source.pan;}}
        let sequences = crate::modulators::sequences::table(song);
        Self {
            source_channels,
            song: legacy,
            inserts: insert_table(song),
            sequences,
            bpm: song.bpm,
            ticks_per_beat: (song.wire_song().parts_per_beat * 4) as u32,
            dpcm_kits: song.channels.iter().map(|c|c.instruments.iter().map(|i|match i.state.get("dpcm_kit") {Some(cb_model::ParamValue::DpcmKit(k))=>k.clone(),_=>vec![]}).collect()).collect(),
            sweeps: crate::devices::ricoh_2a03::sweep::table(song),
            pitches: crate::effects::pitch::table(song),
        }
    }
}
fn adjacent_notes_have_matching_pitches(first:&cb_model::Note,second:&cb_model::Note)->bool {
    first.pitches.len()==second.pitches.len() && first.pins.last().is_some_and(|pin|first.pitches.iter().all(|pitch|second.pitches.contains(&(pitch+pin.interval))))
}
/// Whether the first note of `next` starts where the last note of `previous` ends, at a bar
/// line, on an instrument whose transition is "continue".
fn continues_by_transition(channel:&cb_model::legacy::Channel,previous:Option<&cb_model::Pattern>,next:Option<&cb_model::Pattern>,bar_parts:i32)->bool {
    let (Some(last),Some(pattern))=(previous.and_then(|p|p.notes.last()),next) else {return false;};
    pattern.notes.first().is_some_and(|note|last.end==bar_parts && note.start==0
        && channel.instruments[(note.instrument.unwrap_or(pattern.instrument) as usize).min(channel.instruments.len()-1)].transition==crate::modulators::transition::CONTINUE)
}
struct RenderBlock {
    spa: usize,
    n: usize,
    offset: usize,
    channel: usize,
    live_only: bool,
    saved: (i32, usize, f64),
    ended: bool,
}
pub struct Synth {
    pub samples: crate::samples::SampleStore,
    #[cfg(feature = "profile")]
    pub profile_ns: [u128; 11],
    block: Option<RenderBlock>,
    source_channels: Vec<(usize,bool)>,
    pub piano_pressed: bool,
    pub piano_pitches: Vec<i32>,
    pub piano_channel: usize,
    pub piano_instrument: usize,
    pub live_input_serial: i32,
    pub preview_active: bool,
    preview_pitches: Vec<i32>,
    preview_channel: usize,
    preview_instrument: usize,
    preview_remaining: usize,
    live_arpeggio: i32,
    live_countdown: usize,
    live_effect_phase: f64,
    pub rate: crate::rate::Rate,
    pub song: cb_model::legacy::Song,
    /// Tempo in centi-BPM.
    pub bpm: u32,
    /// Voice-update cadence, independent of the future 24-part note store.
    pub ticks_per_beat: u32,
    inserts: InsertTable,
    sequences: crate::modulators::sequences::SequenceTable,
    dpcm_kits: Vec<Vec<Vec<Option<cb_model::DpcmKey>>>>,
    sweeps: crate::devices::ricoh_2a03::sweep::SweepTable,
    pitches: crate::effects::pitch::PitchTable,
    sequence_generation: u64,
    pub enable_intro: bool,
    pub enable_outro: bool,
    pub loop_count: i32,
    pub volume: f64,
    pub bar: i32,
    pub beat: i32,
    pub part: i32,
    pub arpeggio: i32,
    pub countdown: usize,
    pub playhead: f64,
    pub paused: bool,
    pub ended: bool,
    pub tones: Vec<Tone>,
    pub effect_phase: f64,
    drums: &'static [Vec<f32>; 5],
    scratch: Vec<f32>,
    /// 2A03 bus: per-channel taps, residual filter state, this run's voices.
    bus_u: Vec<Vec<f32>>,
    bus_uf: Vec<Vec<f32>>,
    bus_hp: Vec<[f64; 2]>,
    bus_held_triangle: f64,
    bus_held_dmc: f64,
    bus_voices: Vec<crate::bus2a03::Voice>,
    /// The 2A03 bus (dry L/R, reverb send L/R) and its output filter.
    bus_out: [Vec<f32>; 4],
    bus_filter: crate::bus2a03::BusFilter,
    rev_l: Vec<f32>,
    rev_r: Vec<f32>,
    #[cfg(not(feature = "test-fixture"))]
    post: Post,
    #[cfg(feature = "test-fixture")]
    pub post: Post,
}
/// `floor-ticks` (implied by `legacy-mix`) restores the legacy constant tick length.
const FLOOR_TICKS: bool = cfg!(feature = "floor-ticks");
impl Synth {
    pub fn new(song: &Song) -> Self {
        if !cfg!(feature = "pre-e") {
            crate::devices::ricoh_2a03::noise::prepare_clock();
        }
        // Reserve every URL-valid channel before entering an audio callback.
        let prepared = PreparedSong::new(song);
        let mut tones = Vec::with_capacity(16.max(song.channel_count()));
        tones.resize_with(prepared.song.channel_count(), Tone::default);
        Self {
            samples: crate::samples::SampleStore::default(),
            #[cfg(feature = "profile")]
            profile_ns: [0; 11],
            block: None,
            source_channels: prepared.source_channels,
            piano_pressed: false,
            piano_pitches: {
                let mut v = Vec::with_capacity(4);
                v.push(0);
                v
            },
            piano_channel: 0,
            piano_instrument: 0,
            live_input_serial: 0,
            preview_active: false,
            preview_pitches: {
                let mut v = Vec::with_capacity(4);
                v.push(0);
                v
            },
            preview_channel: 0,
            preview_instrument: 0,
            preview_remaining: 0,
            live_arpeggio: 0,
            live_countdown: 0,
            live_effect_phase: 0.0,
            rate: crate::rate::Rate::default(),
            song: prepared.song,
            bpm: prepared.bpm,
            ticks_per_beat: prepared.ticks_per_beat,
            sequence_generation: 1,
            sequences: prepared.sequences,
            sweeps: prepared.sweeps,
            pitches: prepared.pitches,
            dpcm_kits: prepared.dpcm_kits,
            inserts: prepared.inserts,
            enable_intro: true,
            enable_outro: false,
            loop_count: -1,
            volume: 1.0,
            bar: 0,
            beat: 0,
            part: 0,
            arpeggio: 0,
            countdown: 0,
            playhead: 0.0,
            paused: true,
            ended: false,
            tones,
            effect_phase: 0.0,
            drums: drums::cached(),
            scratch: vec![0.0; 4096],
            bus_u: vec![vec![0.0; 4096]; 16],
            bus_uf: vec![vec![0.0; 4096]; 16],
            bus_hp: vec![[0.0; 2]; 16],
            // NESdev CPU power up state: reset phase 0 outputs DAC 15.
            bus_held_dmc: 0.0,
            bus_held_triangle: crate::bus2a03::RESET_TRIANGLE_DAC,
            bus_out: std::array::from_fn(|_| vec![0.0; 4096]),
            bus_filter: crate::bus2a03::BusFilter::new(44100.0),
            bus_voices: Vec::with_capacity(16),
            rev_l: vec![0.0; 4096],
            rev_r: vec![0.0; 4096],
            post: Post::default(),
        }
    }
    /// Swap only model data. Tone, transport, limiter and reverb state survive edits.
    pub fn set_song(&mut self, song: Song) {
        self.set_prepared(PreparedSong::new(&song));
    }
    /// Prepare native derived sample forms outside synthesis.
    pub fn prepare_samples(&mut self) {for c in &self.dpcm_kits {for k in c {self.samples.prepare_dpcm(k);}}}
    /// Commit a view built by `PreparedSong::new`, outside the audio callback.
    pub fn set_prepared(&mut self, p: PreparedSong) {
        self.source_channels=p.source_channels;
        self.commit_legacy_song(p.song);
        self.bpm = p.bpm;
        self.ticks_per_beat = p.ticks_per_beat;
        self.inserts = p.inserts;
        self.sequences = p.sequences;
        self.sweeps = p.sweeps;
        self.pitches = p.pitches;
        self.dpcm_kits = p.dpcm_kits;
    }
    /// Commit a view already built by prepare_song, outside the audio callback.
    pub fn set_legacy_song(&mut self, mut song: cb_model::legacy::Song) {
        for c in &mut song.channels {for i in &mut c.instruments {i.volume=cb_model::mixer::migrate_volume(i.volume);i.pan=cb_model::mixer::migrate_pan(i.pan);}}
        for c in &mut song.channels {for p in &mut c.patterns {for n in &mut p.notes {for pin in &mut n.pins {pin.volume*=5;}}}}
        let sequences = crate::modulators::sequences::legacy_table(&song);
        self.bpm = cb_devices::song::legacy_tempo_centi(song.tempo);
        self.ticks_per_beat = (song.parts_per_beat * 4) as u32;
        self.source_channels=(0..song.channel_count()).map(|i|(i,true)).collect();
        self.commit_legacy_song(song);
        self.sequences = sequences;
        self.sweeps = vec![];
        self.pitches = vec![];
        self.dpcm_kits = vec![];
    }
    fn commit_legacy_song(&mut self, song: cb_model::legacy::Song) {
        // Defer logical resizing until rendering, just like legacy _prepareBuffers.
        // Two edits before the next callback must not discard intervening tones.
        self.tones
            .reserve(song.channel_count().saturating_sub(self.tones.len()));
        self.clear_modulator_voices();
        self.sequence_generation = self.sequence_generation.wrapping_add(1);
        self.song = song;
        // A bare legacy view carries no insert params: all inserts off.
        self.inserts = InsertTable::new();
    }
    pub fn play(&mut self) {
        if self.paused {
            self.restart_chip();
        }
        self.paused = false;
        self.ended = false;
    }
    pub fn pause(&mut self) {
        self.clear_modulator_voices();
        self.paused = true;
    }
    // Transport discontinuities must not turn held sequence voices into release tails.
    fn clear_modulator_voices(&mut self) {
        let mut cleared = false;
        for tone in &mut self.tones {
            if tone.has_mod_release {
                cleared |= tone.active;
                tone.reset();
                tone.active = false;
            }
        }
        if cleared {
            self.clear_bus_tails();
        }
    }
    /// A hard voice reset at a transport discontinuity must not leave its
    /// tail in the 2A03 bus filter or residual high-pass (they would sound in the
    /// next bar). Only called when such a voice was actually reset.
    fn clear_bus_tails(&mut self) {
        self.bus_filter.clear();
        self.bus_held_triangle = crate::bus2a03::RESET_TRIANGLE_DAC;
        self.bus_held_dmc=0.0;
        for h in &mut self.bus_hp {
            *h = [0.0; 2];
        }
    }
    fn has_release_voice(&self) -> bool {
        // A halted DAC still participates in the bus, but is not an audible
        // release voice that should keep ended/paused transport rendering.
        self.tones
            .iter()
            .any(|t| t.active && t.has_mod_release && !t.triangle_halted)
    }
    pub fn playing(&self) -> bool {
        !self.paused
    }
    pub fn total_bars(&self) -> i32 {
        self.song.bar_count
    }
    pub fn total_seconds(&self) -> f64 {
        self.total_samples() as f64 / self.rate.hz
    }
    pub fn samples_per_second(&self) -> f64 {
        self.rate.hz
    }
    pub fn seek(&mut self, value: f64) {
        self.clear_modulator_voices();
        self.ended = false;
        self.playhead = value.clamp(0.0, self.song.bar_count as f64);
        self.bar = self.playhead.floor() as i32;
        let mut rem = self.song.beats_per_bar as f64 * (self.playhead - self.bar as f64);
        self.beat = rem.floor() as i32;
        rem = self.song.parts_per_beat as f64 * (rem - self.beat as f64);
        self.part = rem.floor() as i32;
        rem = 4.0 * (rem - self.part as f64);
        self.arpeggio = rem.floor() as i32;
        let spa = self.tick_len();
        self.countdown = (spa as f64 - spa as f64 * (rem - self.arpeggio as f64)).floor() as usize;
        self.restart_chip();
        if self.bar < self.song.loop_start {
            self.enable_intro = true;
        }
        if self.bar > self.song.loop_start + self.song.loop_length {
            self.enable_outro = true;
        }
    }
    pub fn snap_to_bar(&mut self, bar: i32) {
        self.clear_modulator_voices();
        self.ended = false;
        self.bar = bar;
        self.playhead = bar as f64;
        self.beat = 0;
        self.part = 0;
        self.arpeggio = 0;
        self.countdown = 0;
        self.effect_phase = 0.0;
        for tone in &mut self.tones {
            tone.reset();
            tone.noise_lfsr = 1;
        }
        self.restart_chip();
        self.post.reset_reverb();
    }
    /// Fresh chip state at playback starts and explicit jumps only. Natural loop
    /// wraps and live note triggers never call this. Cost is independent of position.
    fn restart_chip(&mut self) -> bool {
        for tone in &mut self.tones {tone.continuation_parts=0;}
        if cfg!(feature = "pre-e") {
            return false;
        }
        // Song commits reserve capacity but defer the logical channel count.
        // A seek can arrive before the next render (including client startup).
        self.tones
            .resize_with(self.song.channel_count(), Tone::default);
        let mut chip_host = false;
        for (ch, tone) in self.tones.iter_mut().enumerate() {
            // Every channel's dormant hardware clock starts identically too, in
            // case the next pattern switches into 2A03 noise after a silent gap.
            tone.noise_clock = Default::default();
            tone.noise_lfsr = tone.noise_clock.state;
            let channel = &self.song.channels[ch];
            let pattern = channel
                .bars
                .get(self.bar.max(0) as usize)
                .copied()
                .unwrap_or(0);
            let index = if pattern > 0 {
                {
                    let p=&channel.patterns[pattern as usize-1];
                    let time=self.part+self.beat*self.song.parts_per_beat;
                    p.notes.iter().find(|n|n.start<=time&&n.end>time).and_then(|n|n.instrument).unwrap_or(p.instrument) as usize
                }
            } else {
                0
            };
            let ins = &channel.instruments[index.min(channel.instruments.len() - 1)];
            chip_host |= DeviceKind::resolve(ch >= self.song.pitch_channel_count as usize, ins)
                .restart_chip(tone);
        }
        self.clear_bus_tails();
        if chip_host {
            // No old mix tail or gain envelope should color a fresh chip render.
            // Pure software/basic-noise songs retain their historical seek behavior.
            self.post.reset_reverb();
            self.post.limit = 0.0;
            self.effect_phase = 0.0;
        }
        chip_host
    }
    pub fn snap_to_start(&mut self) {
        self.enable_intro = true;
        self.snap_to_bar(0);
    }
    pub fn next_bar(&mut self) {
        self.clear_modulator_voices();
        let old = self.bar;
        self.bar += 1;
        if self.enable_outro {
            if self.bar >= self.song.bar_count {
                self.bar = if self.enable_intro {
                    0
                } else {
                    self.song.loop_start
                };
            }
        } else if self.bar >= self.song.loop_start + self.song.loop_length
            || self.bar >= self.song.bar_count
        {
            self.bar = self.song.loop_start;
        }
        self.playhead += (self.bar - old) as f64;
        if self.restart_chip() {
            self.seek(self.playhead);
        }
    }
    pub fn prev_bar(&mut self) {
        self.clear_modulator_voices();
        let old = self.bar;
        self.bar -= 1;
        if self.bar < 0 {
            self.bar = self.song.loop_start + self.song.loop_length - 1;
        }
        if self.bar >= self.song.bar_count {
            self.bar = self.song.bar_count - 1;
        }
        if self.bar < self.song.loop_start {
            self.enable_intro = true;
        }
        if !self.enable_outro && self.bar >= self.song.loop_start + self.song.loop_length {
            self.bar = self.song.loop_start + self.song.loop_length - 1;
        }
        self.playhead += (self.bar - old) as f64;
        if self.restart_chip() {
            self.seek(self.playhead);
        }
    }
    pub fn beats_per_minute(&self) -> f64 {
        self.bpm as f64 / 100.0
    }
    /// Legacy constant tick length `floor(hz / ((bpm/60*ppb)*4))`. Used for every tick by
    /// `floor-ticks` (and `legacy-mix`), and for live-only (paused piano/preview) ticks.
    pub fn nominal_spa(&self) -> usize {
        let bpm = self.beats_per_minute();
        (self.rate.hz / ((bpm / 60.0 * (self.ticks_per_beat / 4) as f64) * 4.0)).floor() as usize
    }
    /// Closed-form tick grid: tick `k` (counted from song start) starts at
    /// `floor(k*hz*6000 / (centiBpm*ticksPerBeat))`. Integer operands below 2^53 keep this
    /// exact in f64, and JS (worklet/client/reference) evaluates the same expression.
    pub fn tick_start(&self, tick: u64) -> u64 {
        (tick as f64 * self.rate.hz * 6000.0
            / (self.bpm as f64 * self.ticks_per_beat as f64))
            .floor() as u64
    }
    fn tick_index(&self, bar: i32, beat: i32, part: i32, arpeggio: i32) -> u64 {
        let s = &self.song;
        (((bar.max(0) as i64 * s.beats_per_bar as i64 + beat.max(0) as i64)
            * s.parts_per_beat as i64
            + part.max(0) as i64)
            * 4
            + arpeggio.max(0) as i64) as u64
    }
    fn tick_len_at(&self, tick: u64) -> usize {
        if FLOOR_TICKS {
            self.nominal_spa()
        } else {
            (self.tick_start(tick + 1) - self.tick_start(tick)) as usize
        }
    }
    /// Length of the tick at the current song position.
    pub fn tick_len(&self) -> usize {
        self.tick_len_at(self.tick_index(self.bar, self.beat, self.part, self.arpeggio))
    }
    /// Samples per tick (arpeggio step) at the current position.
    pub fn samples_per_arpeggio(&self) -> usize {
        self.tick_len()
    }
    /// Samples per tick as an exact ratio, for tick-synced modulator clocks.
    pub fn tick_rate(&self) -> crate::modulators::clock::TickRate {
        if FLOOR_TICKS {
            (self.nominal_spa() as u32).into()
        } else {
            crate::modulators::clock::TickRate {
                num: self.rate.hz as i64 * 6000,
                den: self.bpm as i64 * self.ticks_per_beat as i64,
            }
        }
    }
    /// First sample of `bar` on the tick grid.
    pub fn bar_start(&self, bar: i32) -> u64 {
        self.tick_start(self.tick_index(bar, 0, 0, 0))
    }
    pub fn total_samples(&self) -> u64 {
        let s = &self.song;
        if !FLOOR_TICKS {
            let loops = if self.loop_count < 0 {
                1
            } else {
                self.loop_count
            } as u64;
            let (ls, le) = (s.loop_start, s.loop_start + s.loop_length);
            let mut total = loops * (self.bar_start(le) - self.bar_start(ls));
            if self.enable_intro {
                total += self.bar_start(ls) - self.bar_start(0);
            }
            if self.enable_outro {
                total += self.bar_start(s.bar_count) - self.bar_start(le);
            }
            return total;
        }
        let bars = s.loop_length
            * if self.loop_count < 0 {
                1
            } else {
                self.loop_count
            }
            + if self.enable_intro { s.loop_start } else { 0 }
            + if self.enable_outro {
                s.bar_count - s.loop_start - s.loop_length
            } else {
                0
            };
        bars as u64
            * self.samples_per_arpeggio() as u64
            * 4
            * s.parts_per_beat as u64
            * s.beats_per_bar as u64
    }
    pub fn set_piano_pressed(&mut self, value: bool) {
        if value && !self.piano_pressed {
            self.live_input_serial += 1;
        }
        self.piano_pressed = value;
    }
    pub fn preview(
        &mut self,
        channel: usize,
        pitches: &[i32],
        instrument: usize,
        duration_parts: i32,
    ) {
        if pitches.is_empty() {
            return;
        }
        self.preview_channel = channel;
        self.preview_instrument = instrument;
        self.preview_pitches.clear();
        self.preview_pitches.extend_from_slice(pitches);
        self.preview_active = true;
        self.live_input_serial += 1;
        let duration = duration_parts.clamp(1, self.song.beats_per_bar * self.song.parts_per_beat);
        let bpm = self.beats_per_minute();
        self.preview_remaining = ((duration as f64 / self.song.parts_per_beat as f64) * 60.0 / bpm
            * self.rate.hz)
            .floor()
            .max(1.0) as usize;
    }
    pub fn stop_preview(&mut self) {
        self.preview_active = false;
        self.preview_remaining = 0;
    }
    /// Audio callback semantics; synthesize itself deliberately ignores paused.
    pub fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if !self.paused {
            self.synthesize(l, r);
        } else if self.piano_pressed || self.preview_active || self.has_release_voice() {
            self.synthesize_impl(l, r, true);
        } else {
            l.fill(0.0);
            r.fill(0.0);
        }
        if self.preview_active {
            self.preview_remaining = self.preview_remaining.saturating_sub(l.len());
            if self.preview_remaining == 0 {
                self.stop_preview();
            }
        }
    }
    pub fn synthesize(&mut self, l: &mut [f32], r: &mut [f32]) {
        self.synthesize_impl(l, r, false);
    }
    fn synthesize_impl(&mut self, l: &mut [f32], r: &mut [f32], live_only: bool) {
        self.begin_block(l, r, live_only);
        while !self.step_block(l, r, usize::MAX) {}
    }
    /// Begin a legacy-sized callback. Commands must not mutate this synth until completion.
    pub fn begin_process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.paused && !self.piano_pressed && !self.preview_active && !self.has_release_voice() {
            l.fill(0.0);
            r.fill(0.0);
            self.block = Some(RenderBlock {
                spa: 0,
                n: l.len(),
                offset: l.len(),
                channel: 0,
                live_only: true,
                saved: (self.arpeggio, self.countdown, self.effect_phase),
                ended: false,
            });
            return;
        }
        let live_only = self.paused;
        self.begin_block(l, r, live_only);
    }
    fn begin_block(&mut self, l: &mut [f32], r: &mut [f32], live_only: bool) {
        assert!(self.block.is_none(), "unfinished render block");
        self.tones
            .resize_with(self.song.channel_count(), Tone::default);
        assert_eq!(l.len(), r.len());
        let n = l.len();
        let saved = (self.arpeggio, self.countdown, self.effect_phase);
        if live_only {
            self.arpeggio = self.live_arpeggio;
            self.countdown = self.live_countdown;
            self.effect_phase = self.live_effect_phase;
        }
        let s = &self.song;
        let mut ended = false;
        // Normalize the position first, then size the countdown from the tick it lands on.
        // With constant ticks this equals the legacy order (check, then reset to spa).
        let mut restart = false;
        if !live_only && self.part >= s.parts_per_beat {
            self.beat += 1;
            self.part = 0;
            self.arpeggio = 0;
            restart = true;
        }
        if !live_only && self.beat >= s.beats_per_bar {
            self.bar += 1;
            self.beat = 0;
            self.part = 0;
            self.arpeggio = 0;
            restart = true;
            if self.loop_count == -1 {
                if self.bar < s.loop_start && !self.enable_intro {
                    self.bar = s.loop_start;
                }
                if self.bar >= s.loop_start + s.loop_length && !self.enable_outro {
                    self.bar = s.loop_start;
                }
            }
        }
        if !live_only && self.bar >= s.bar_count {
            if self.enable_outro {
                self.bar = 0;
                self.enable_intro = true;
                ended = true;
                self.paused = true;
            } else {
                self.bar = s.loop_start;
            }
        }
        if !live_only && self.bar >= s.loop_start {
            self.enable_intro = false;
        }
        let spa = if live_only {
            self.nominal_spa()
        } else {
            self.tick_len()
        };
        if restart || self.countdown == 0 || self.countdown > spa {
            self.countdown = spa;
        }
        if self.scratch.len() < n {
            self.scratch.resize(n, 0.0);
            self.rev_l.resize(n, 0.0);
            self.rev_r.resize(n, 0.0);
        }
        l.fill(0.0);
        r.fill(0.0);
        self.bus_voices.clear();
        self.rev_l[..n].fill(0.0);
        self.rev_r[..n].fill(0.0);
        self.block = Some(RenderBlock {
            spa,
            n,
            offset: 0,
            channel: 0,
            live_only,
            saved,
            ended,
        });
    }
    #[cfg(test)]
    pub(crate) fn bus_residual_state(&self) -> &[[f64; 2]] {
        &self.bus_hp
    }
    /// Yield only between whole channel runs; inner-loop lengths and rounding are unchanged.
    pub fn step_block(&mut self, l: &mut [f32], r: &mut [f32], budget: usize) -> bool {
        let block = self.block.take().expect("begin a block first");
        let RenderBlock {
            mut spa,
            n,
            mut offset,
            mut channel,
            live_only,
            saved,
            mut ended,
        } = block;
        if offset == n {
            return true;
        }
        let tick_rate = if live_only {
            (spa as u32).into()
        } else {
            self.tick_rate()
        };
        let s = &self.song;
        let mut work = 0usize;
        while offset < n && (!ended || self.has_release_voice()) {
            let run = self.countdown.min(n - offset);
            let end = offset + run;
            for ch in channel..s.channel_count() {
                if work >= budget {
                    self.block = Some(RenderBlock {
                        spa,
                        n,
                        offset,
                        channel: ch,
                        live_only,
                        saved,
                        ended,
                    });
                    return false;
                }
                work = work.saturating_add(run);
                let channel = &s.channels[ch];
                let pat_index = channel.bars.get(self.bar as usize).copied().unwrap_or(0);
                let pattern = if pat_index > 0 && !ended {
                    channel.patterns.get(pat_index as usize - 1)
                } else {
                    None
                };
                let (source,first)=self.source_channels.get(ch).copied().unwrap_or((ch,true));
                let piano = self.piano_pressed && source == self.piano_channel && first;
                let preview = self.preview_active && source == self.preview_channel && first;
                let is_live = piano || preview;
                if live_only
                    && !is_live
                    && !(self.tones[ch].active && self.tones[ch].has_mod_release)
                {
                    if !cfg!(feature = "pre-e") {
                        self.tones[ch].noise_clock.advance(run, self.rate.hz);
                        self.tones[ch].noise_lfsr = self.tones[ch].noise_clock.state;
                    }
                    continue;
                }
                let tail = self.tones[ch].active
                    && self.tones[ch].has_mod_release
                    && !is_live
                    && (live_only
                        || !pattern.is_some_and(|p| {
                            p.notes.iter().any(|n| {
                                n.start <= self.part + self.beat * s.parts_per_beat
                                    && n.end > self.part + self.beat * s.parts_per_beat
                            })
                        }));
                let index = if tail {
                    self.tones[ch].sequence_instrument
                } else if piano {
                    self.piano_instrument
                } else if preview {
                    self.preview_instrument
                } else {
                    pattern.map_or(0, |p| p.notes.iter().find(|n| n.start<=self.part+self.beat*s.parts_per_beat && n.end>self.part+self.beat*s.parts_per_beat).and_then(|n|n.instrument).unwrap_or(p.instrument)) as usize
                };
                let ins = &channel.instruments[index.min(channel.instruments.len() - 1)];
                let live = if is_live {
                    Some((
                        if piano {
                            &self.piano_pitches[..]
                        } else {
                            &self.preview_pitches[..]
                        },
                        self.live_input_serial,
                    ))
                } else {
                    None
                };
                let device = DeviceKind::resolve(ch >= s.pitch_channel_count as usize, ins);
                let tone = &mut self.tones[ch];
                tone.rate = self.rate;
                tone.sequence_tick = tick_rate;
                if !tail
                    && (tone.sequence_generation != self.sequence_generation
                        || tone.sequence_instrument != index)
                {
                    tone.sequence_generation = self.sequence_generation;
                    tone.sequence_instrument = index;
                    tone.sequences = self.sequences[ch][index.min(channel.instruments.len() - 1)];
                    tone.sweep = self
                        .sweeps
                        .get(ch)
                        .and_then(|c| c.get(index.min(channel.instruments.len() - 1)))
                        .copied()
                        .unwrap_or_default();
                    tone.pitch_offset = self
                        .pitches
                        .get(ch)
                        .and_then(|c| c.get(index.min(channel.instruments.len() - 1)))
                        .copied()
                        .unwrap_or_default();
                    tone.has_mod_release = tone.sequences.has_release();
                }
                #[cfg(feature = "profile")]
                let started = std::time::Instant::now();
                device.compute(
                    tone,
                    s,
                    ins,
                    if live_only && !is_live { None } else { pattern },
                    self.part + self.beat * s.parts_per_beat,
                    self.arpeggio,
                    self.countdown,
                    spa,
                    run,
                    live,
                );
                #[cfg(feature = "profile")]
                {
                    self.profile_ns[0] += started.elapsed().as_nanos();
                }
                if !tone.active || (ins.muted && !is_live) {
                    if !cfg!(feature = "pre-e") {
                        if tone.active && device.bus_group(ins) == crate::bus2a03::NOISE {
                            tone.noise_clock.period = tone.noise_period;
                            tone.noise_clock.tap = tone.noise_tap;
                        }
                        tone.noise_clock.advance(run, self.rate.hz);
                        tone.noise_lfsr = tone.noise_clock.state;
                    }
                    continue;
                }
                let out = &mut self.scratch[offset..end];
                out.fill(0.0);
                #[cfg(feature = "profile")]
                let started = std::time::Instant::now();
                let ctx = RenderCtx {
                    effect_phase: self.effect_phase,
                    drums: self.drums,
                    kit: self.dpcm_kits.get(ch).and_then(|c|c.get(index)).map_or(&[], |k|k.as_slice()),
                    samples: &self.samples,
                };
                let group = device.bus_group(ins);
                if group != crate::bus2a03::NONE && self.bus_out[0].len() < end {
                    for b in &mut self.bus_out {
                        b.resize(n.max(end), 0.0);
                    }
                }
                if group == crate::bus2a03::NONE || group == crate::bus2a03::EXPANSION {
                    device.render(tone, ins, out, &ctx);
                } else {
                    let channels = s.channel_count();
                    if self.bus_u.len() < channels {
                        self.bus_u.resize(channels, vec![]);
                        self.bus_uf.resize(channels, vec![]);
                        self.bus_hp.resize(channels, [0.0; 2]);
                    }
                    for buf in [&mut self.bus_u[ch], &mut self.bus_uf[ch]] {
                        if buf.len() < end {
                            buf.resize(n, 0.0);
                        }
                        buf[offset..end].fill(0.0);
                    }
                    device.render_tap(
                        tone,
                        ins,
                        out,
                        &ctx,
                        &mut self.bus_u[ch][offset..end],
                        &mut self.bus_uf[ch][offset..end],
                    );
                    let (gl,gr) = crate::mixer::pan(ins.pan);
                    self.bus_voices.push(crate::bus2a03::Voice {
                        ch,
                        group,
                        gl,
                        gr,
                        dry: device.dry_bus(),
                    });
                }
                #[cfg(feature = "profile")]
                {
                    self.profile_ns[device.profile_bucket(ins)] += started.elapsed().as_nanos();
                }
                if !cfg!(feature = "pre-e") && group != crate::bus2a03::NOISE {
                    tone.noise_clock.advance(run, self.rate.hz);
                    tone.noise_lfsr = tone.noise_clock.state;
                }
                // Post-mix inserts, in canonical order (none in production).
                if let Some(p) = self
                    .inserts
                    .get(ch)
                    .and_then(|c| c.get(index.min(c.len().max(1) - 1)))
                {
                    p.process(&mut tone.inserts, out);
                }
                let (gl,gr) = crate::mixer::pan(ins.pan);
                let (mix_l, mix_r) = if group != crate::bus2a03::NONE {
                    // 2A03 voices sum into the bus, filtered once below.
                    let [bl, br, sl, sr] = &mut self.bus_out;
                    if device.dry_bus() {
                        (&mut bl[offset..end], &mut br[offset..end])
                    } else {
                        (&mut sl[offset..end], &mut sr[offset..end])
                    }
                } else if device.dry_bus() {
                    (&mut l[offset..end], &mut r[offset..end])
                } else {
                    (&mut self.rev_l[offset..end], &mut self.rev_r[offset..end])
                };
                for ((left, right), &sample) in
                    mix_l.iter_mut().zip(mix_r).zip(&self.scratch[offset..end])
                {
                    let x = sample as f64;
                    *left = (*left as f64 + x * gl) as f32;
                    *right = (*right as f64 + x * gr) as f32;
                }
            }
            #[cfg(feature = "profile")]
            let started = std::time::Instant::now();
            if !self.bus_voices.is_empty() && !cfg!(feature = "no-2a03-bus") {
                let [bl, br, sl, sr] = &mut self.bus_out;
                crate::bus2a03::mix_dmc(
                    &self.bus_voices,
                    &self.bus_u,
                    &self.bus_uf,
                    &mut self.bus_hp,
                    &mut self.bus_held_triangle,
                    &mut self.bus_held_dmc,
                    crate::bus2a03::hp_coefficient(self.rate.hz),
                    offset..end,
                    (&mut bl[..], &mut br[..]),
                    (&mut sl[..], &mut sr[..]),
                );
            }
            #[cfg(feature = "profile")]
            {
                self.profile_ns[9] += started.elapsed().as_nanos();
            }
            #[cfg(feature = "profile")]
            let started = std::time::Instant::now();
            if !cfg!(feature = "pre-e") && self.bus_out[0].len() >= end {
                // One fixed output filter on the whole 2A03 bus.
                self.bus_filter.configure(self.rate.hz);
                let [bl, br, sl, sr] = &mut self.bus_out;
                self.bus_filter.process_pair(
                    0,
                    1,
                    [&bl[offset..end], &br[offset..end]],
                    [&mut l[offset..end], &mut r[offset..end]],
                );
                self.bus_filter.process_pair(
                    2,
                    3,
                    [&sl[offset..end], &sr[offset..end]],
                    [&mut self.rev_l[offset..end], &mut self.rev_r[offset..end]],
                );
                for b in &mut self.bus_out {
                    b[offset..end].fill(0.0);
                }
            }
            #[cfg(feature = "profile")]
            {
                self.profile_ns[10] += started.elapsed().as_nanos();
            }
            self.bus_voices.clear();
            channel = 0;
            offset = end;
            self.effect_phase = (self.effect_phase + self.rate.fixed[0] * run as f64)
                % (std::f64::consts::PI * 2.0);
            self.countdown -= run;
            if self.countdown == 0 {
                self.arpeggio += 1;
                self.countdown = spa;
                if live_only {
                    self.arpeggio %= 4;
                } else if self.arpeggio == 4 {
                    self.arpeggio = 0;
                    self.part += 1;
                    if self.part == s.parts_per_beat {
                        self.part = 0;
                        self.beat += 1;
                        if self.beat == s.beats_per_bar {
                            self.beat = 0;
                            let previous_bar=self.bar;
                            self.bar += 1;
                            self.effect_phase = 0.0;
                            if self.bar < s.loop_start {
                                if !self.enable_intro {
                                    self.bar = s.loop_start;
                                }
                            } else {
                                self.enable_intro = false;
                            }
                            if self.bar >= s.loop_start + s.loop_length {
                                if self.loop_count > 0 {
                                    self.loop_count -= 1;
                                }
                                if self.loop_count > 0 || !self.enable_outro {
                                    self.bar = s.loop_start;
                                    // Loop wrap is a transport discontinuity. Marker-bearing
                                    // voices must not leak a held frame into the next pass.
                                    // Keep their prepared sequence flags for the next note.
                                    let mut cleared = false;
                                    for (ch, tone) in self.tones.iter_mut().enumerate() {
                                        let live = (self.piano_pressed && self.source_channels.get(ch).copied().unwrap_or((ch,true)) == (self.piano_channel,true))
                                            || (self.preview_active && self.source_channels.get(ch).copied().unwrap_or((ch,true)) == (self.preview_channel,true));
                                        let pattern_at=|bar:i32|s.channels[ch].bars.get(bar as usize).and_then(|i|if *i>0{s.channels[ch].patterns.get(*i as usize-1)}else{None});
                                        let continuation=pattern_at(self.bar).and_then(|p|p.notes.first()).is_some_and(|n|n.start==0 && n.continues_last_pattern)
                                            || continues_by_transition(&s.channels[ch],pattern_at(previous_bar),pattern_at(self.bar),s.beats_per_bar*s.parts_per_beat);
                                        if tone.has_mod_release && !live && !continuation {
                                            cleared |= tone.active;
                                            tone.reset();
                                            tone.active = false;
                                        }
                                    }
                                    if cleared {
                                        // clear_bus_tails, inlined: `s` borrows self.song.
                                        self.bus_filter.clear();
                                        self.bus_held_triangle = crate::bus2a03::RESET_TRIANGLE_DAC;
        self.bus_held_dmc=0.0;
                                        for h in &mut self.bus_hp {
                                            *h = [0.0; 2];
                                        }
                                    }
                                }
                            }
                            if !live_only && self.bar >= s.bar_count {
                                self.bar = 0;
                                self.enable_intro = true;
                                ended = true;
                                self.paused = true;
                            }
                            for (ch,tone) in self.tones.iter_mut().enumerate() {
                                let channel=&s.channels[ch];
                                let pattern_at=|bar:i32|channel.bars.get(bar as usize).and_then(|i| if *i>0 {channel.patterns.get(*i as usize-1)} else {None});
                                let previous=pattern_at(previous_bar).and_then(|p|p.notes.last());
                                let next=pattern_at(self.bar).and_then(|p|p.notes.first());
                                let continues=!ended && tone.active && (matches!((previous,next),(Some(a),Some(b)) if a.end==s.beats_per_bar*s.parts_per_beat && b.start==0 && b.continues_last_pattern && adjacent_notes_have_matching_pitches(a,b))
                                    || continues_by_transition(channel,pattern_at(previous_bar),pattern_at(self.bar),s.beats_per_bar*s.parts_per_beat));
                                tone.continuation_parts=if continues {tone.continuation_parts+previous.unwrap().end-previous.unwrap().start} else {0};
                            }
                        }
                    }
                }
                if !live_only && !FLOOR_TICKS {
                    spa = self.tick_len();
                    self.countdown = spa;
                }
            }
        }
        if ended {
            self.ended = true;
        }
        self.post.sample_rate = self.rate.hz;
        #[cfg(feature = "profile")]
        let started = std::time::Instant::now();
        self.post.process(
            l,
            r,
            &self.rev_l[..n],
            &self.rev_r[..n],
            s.reverb,
            self.volume,
        );
        #[cfg(feature = "profile")]
        {
            self.profile_ns[if s.reverb > 0 { 7 } else { 8 }] += started.elapsed().as_nanos();
        }
        if live_only {
            self.live_arpeggio = self.arpeggio;
            self.live_countdown = self.countdown;
            self.live_effect_phase = self.effect_phase;
            (self.arpeggio, self.countdown, self.effect_phase) = saved;
            return true;
        }
        self.playhead = (((self.arpeggio as f64 + 1.0 - self.countdown as f64 / spa as f64) / 4.0
            + self.part as f64)
            / s.parts_per_beat as f64
            + self.beat as f64)
            / s.beats_per_bar as f64
            + self.bar as f64;
        true
    }
    pub fn finish_process(&mut self, frames: usize) {
        if self.preview_active {
            self.preview_remaining = self.preview_remaining.saturating_sub(frames);
            if self.preview_remaining == 0 {
                self.stop_preview();
            }
        }
    }
    pub fn block_budget(&self, quanta: usize) -> usize {
        let b = self.block.as_ref().unwrap();
        (b.n * self.song.channel_count()).div_ceil(quanta)
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod idle_triangle_tests {
    #[test]
    fn every_seek_resets_the_idle_triangle_slot() {
        let song = cb_model::Song::default();
        let mut synth = super::Synth::new(&song);
        assert_eq!(synth.bus_held_triangle, 15.0);
        synth.bus_held_triangle = 2.0;
        synth.seek(0.5);
        assert_eq!(synth.bus_held_triangle, 15.0);
        synth.bus_held_triangle = 4.0;
        synth.snap_to_start();
        assert_eq!(synth.bus_held_triangle, 15.0);
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod fresh_chip_tests {
    use super::*;
    use cb_model::{Note, ParamValue};
    fn fixture(device: u16, triangle: bool) -> Song {
        let mut s = Song::default();
        s.parts_per_beat=4;
        let ch = if device == 3 {
            s.pitch_channel_count as usize
        } else {
            0
        };
        let i = &mut s.channels[ch].instruments[0];
        i.switch_device(device).unwrap();
        if device == 3 {
            i.state.set("noise_type", ParamValue::Int(1)).unwrap();
            i.state.set("noise_mode", ParamValue::Int(0)).unwrap();
        } else {
            i.state
                .set("pulse_waveform", ParamValue::Int(triangle as i32))
                .unwrap();
            i.state.set("sweep_enable", ParamValue::Bool(true)).unwrap();
        }
        s.channels[ch].patterns[0].notes =
            vec![Note::new(if device == 3 { 8 } else { 24 }, 0, 32, 15, false)];
        s.channels[ch].bars.fill(1);
        s
    }
    fn render(s: &mut Synth, n: usize) -> Vec<u32> {
        let (mut l, mut r) = (vec![0.; n], vec![0.; n]);
        s.synthesize(&mut l, &mut r);
        l.iter().chain(&r).map(|x| x.to_bits()).collect()
    }
    // Independent reference: untouched constructor state, positioned using the
    // tick-grid definition, without calling any seek/snap/restart/play method.
    fn fresh(s: &Song, position: f64) -> Synth {
        let mut f = Synth::new(s);
        f.bar = position.floor() as i32;
        let ticks =
            (position - f.bar as f64) * s.beats_per_bar as f64 * s.parts_per_beat as f64 * 4.0;
        let tick = ticks.floor() as i32;
        f.beat = tick / (s.parts_per_beat as i32 * 4);
        f.part = tick / 4 % s.parts_per_beat as i32;
        f.arpeggio = tick % 4;
        f.countdown = (f.tick_len() as f64 * (1.0 - (ticks - tick as f64))).floor() as usize;
        f.playhead = position;
        f.paused = false;
        f
    }
    #[test]
    fn seeks_equal_independent_fresh_start_bit_for_bit_without_preroll() {
        for (device, triangle) in [(3, false), (4, false), (4, true)] {
            let song = fixture(device, triangle);
            for position in [0.0, 1.0, 2.0, 3.0, 7.375] {
                let mut reused = Synth::new(&song);
                render(&mut reused, 12345);
                reused.seek(position);
                let ch = if device == 3 {
                    song.pitch_channel_count as usize
                } else {
                    0
                };
                assert_eq!(
                    reused.tones[ch].noise_clock.state,
                    crate::devices::ricoh_2a03::noise::STARTUP_STATE
                );
                assert_eq!(reused.tones[ch].noise_clock.timer, 4.0);
                assert_eq!(reused.tones[ch].period_high, -1);
                assert_eq!(reused.tones[ch].sweep_state.reg, None);
                let mut independent = fresh(&song, position);
                let got = render(&mut reused, 8192);
                assert!(got.iter().any(|&x| x & 0x7fff_ffff != 0), "no start delay");
                assert_eq!(
                    got,
                    render(&mut independent, 8192),
                    "device {device}, triangle {triangle}, bar {position}"
                );
            }
        }
    }
    #[test]
    fn seek_before_render_after_channel_count_change() {
        let mut s = Synth::new(&Song::default());
        let mut smaller = fixture(3, false);
        smaller.pitch_channel_count = 1;
        smaller.channels.drain(1..3);
        s.set_prepared(PreparedSong::new(&smaller));
        s.seek(1.0);
        assert_eq!(s.tones.len(), smaller.channel_count());
        let larger = fixture(3, false);
        s.set_prepared(PreparedSong::new(&larger));
        s.seek(1.0);
        assert_eq!(s.tones.len(), larger.channel_count());
        assert_eq!(render(&mut s, 4096), render(&mut fresh(&larger, 1.0), 4096));
    }
    #[test]
    fn snap_play_and_navigation_restart_but_loop_wrap_does_not() {
        let song = fixture(3, false);
        let ch = song.pitch_channel_count as usize;
        for command in 0..4 {
            let mut s = Synth::new(&song);
            render(&mut s, 12345);
            s.seek(2.0);
            render(&mut s, 777);
            let position = match command {
                0 => {
                    s.snap_to_bar(3);
                    3.0
                }
                1 => {
                    s.pause();
                    let p = s.playhead;
                    s.play();
                    p
                }
                2 => {
                    s.next_bar();
                    s.playhead
                }
                _ => {
                    s.prev_bar();
                    s.playhead
                }
            };
            assert_eq!(
                s.tones[ch].noise_clock.state,
                crate::devices::ricoh_2a03::noise::STARTUP_STATE
            );
            assert_eq!(
                render(&mut s, 4096),
                render(&mut fresh(&song, position), 4096),
                "command {command}"
            );
        }
        let mut s = Synth::new(&song);
        render(&mut s, 12345);
        let before = s.tones[ch].noise_clock.clone();
        s.bar = s.song.loop_start + s.song.loop_length - 1;
        s.beat = s.song.beats_per_bar;
        s.countdown = 0;
        s.begin_block(&mut [0.; 1], &mut [0.; 1], false);
        assert_eq!(s.bar, s.song.loop_start);
        assert_eq!(
            s.tones[ch].noise_clock.state, before.state,
            "loop preserves LFSR"
        );
        assert_eq!(
            s.tones[ch].noise_clock.timer, before.timer,
            "loop preserves timer"
        );
    }
}

#[cfg(test)]
mod instrument_mode_tests {
    use super::*;
    #[cfg(not(feature="pre-e"))]
    #[test]
    fn per_note_seek_resolves_chip_host_from_note() {
        let mut song=Song::default();song.instrument_mode=4;
        song.channels[0].instruments.push(cb_model::Instrument::default());
        song.channels[0].instruments[1].switch_device(4).unwrap();
        let mut note=cb_model::Note::new(24,0,4,15,false);note.instrument=Some(1);
        song.channels[0].patterns[0].notes=vec![note];song.channels[0].bars[0]=1;
        let mut synth=Synth::new(&song);synth.effect_phase=123.0;synth.snap_to_bar(0);
        assert_eq!(synth.effect_phase,0.0);
    }
    #[test]
    fn per_note_selects_instruments_and_restarts_legato() {
        let mut song=Song::default();song.channels.truncate(1);song.pitch_channel_count=1;song.drum_channel_count=0;song.instrument_mode=4;
        song.channels[0].instruments.resize(2,cb_model::Instrument::default());
        song.channels[0].instruments[1].state.set("wave",cb_model::ParamValue::Int(2)).unwrap();
        for ins in &mut song.channels[0].instruments {ins.state.set("transition",cb_model::ParamValue::Int(0)).unwrap();}
        let mut a=cb_model::Note::new(24,0,4,15,false);a.instrument=Some(0);
        let mut b=cb_model::Note::new(30,4,8,15,false);b.instrument=Some(1);
        song.channels[0].patterns[0].notes=vec![a,b];song.channels[0].bars[0]=1;
        let mut synth=Synth::new(&song);synth.play();
        // Render whole ticks to inspect the second note's attack and selection.
        let mut l=vec![0.;44100];let mut r=vec![0.;44100];synth.synthesize(&mut l,&mut r);
        assert!(l.iter().any(|x|*x!=0.));
        song.channels[0].patterns[0].notes[1].instrument=Some(0);
        let mut other=Synth::new(&song);other.play();let mut a=vec![0.;44100];let mut b=vec![0.;44100];other.synthesize(&mut a,&mut b);
        assert_ne!(l,a);
        // Non-per-note playback ignores note metadata entirely.
        song.instrument_mode=1;let prepared=PreparedSong::new(&song);assert!(prepared.song.channels[0].patterns[0].notes.iter().all(|n|n.instrument.is_none()));
    }
    #[test]
    fn layered_playback_matches_independent_channels() {
        let mut song=Song::default();song.channels.truncate(1);song.pitch_channel_count=1;song.drum_channel_count=0;
        song.instrument_mode=2;song.channels[0].instruments.resize(4,cb_model::Instrument::default());
        for (i,ins) in song.channels[0].instruments.iter_mut().enumerate() {ins.state.set("wave",cb_model::ParamValue::Int(i as i32)).unwrap();}
        song.channels[0].patterns[0].instruments=vec![3,1,2,0];
        song.channels[0].patterns[0].notes=vec![cb_model::Note::new(24,0,4,15,false)];song.channels[0].bars.fill(1);
        let mut reference=song.clone();reference.instrument_mode=1;reference.channels.clear();reference.pitch_channel_count=4;
        for index in [0,1,2,3] {let mut c=song.channels[0].clone();c.patterns[0].instrument=index;c.patterns[0].instruments.clear();reference.channels.push(c);}
        let render=|s:&Song| {let mut synth=Synth::new(s);synth.play();let mut l=vec![0.;16384];let mut r=vec![0.;16384];synth.synthesize(&mut l,&mut r);l.iter().chain(&r).map(|x|x.to_bits()).collect::<Vec<_>>()};
        assert_eq!(render(&song),render(&reference));
        song.instrument_mode=3;for (ci,c) in reference.channels.iter_mut().enumerate() {c.patterns[0].instrument=ci as i32;}
        assert_eq!(render(&song),render(&reference));
    }
    #[test]
    fn one_bpm_tick_grid_and_export_length() {
        let mut song = Song::default();
        song.bpm = 100;
        song.bar_count = 1024;
        song.loop_start = 0;
        song.loop_length = 1024;
        song.beats_per_bar = 16;
        let mut synth = Synth::new(&song);
        synth.loop_count = 1;
        for hz in [44100.0, 48000.0, 96000.0] {
            synth.rate = crate::rate::Rate::new(hz);
            assert_eq!(synth.tick_start(synth.ticks_per_beat as u64), (hz * 60.0) as u64);
            assert!(synth.tick_len_at(0) > 0);
            assert!(synth.tick_rate().den > 0);
            assert_eq!(synth.total_samples() as u64, (hz * 60.0 * 16.0 * 1024.0) as u64);
        }
    }
    #[test]
    fn legacy_voice_cadence_is_exact() {
        for parts in [3, 4, 6, 8] {
            let mut song = Song::default();
            song.parts_per_beat = parts;
            song.rhythm=parts;song.voice_parts_per_beat=parts;
            song.bpm = 23226;
            let mut synth = Synth::new(&song);
            assert_eq!(synth.ticks_per_beat, (parts * 4) as u32);
            for hz in [44100.0, 48000.0, 96000.0] {
                synth.rate = crate::rate::Rate::new(hz);
                for tick in [0, 1, 13, 999, 65537, 1000000] {
                    let expected = (tick as f64 * hz * 6000.0
                        / (song.bpm as f64 * parts as f64 * 4.0)).floor() as u64;
                    assert_eq!(synth.tick_start(tick), expected);
                }
            }
            // Both commit paths must replace cadence when the rhythm changes.
            song.parts_per_beat = 3;
            song.rhythm=3;song.voice_parts_per_beat=3;
            synth.set_song(song.clone());
            assert_eq!(synth.ticks_per_beat, 12);
            song.parts_per_beat = 8;
            song.rhythm=8;song.voice_parts_per_beat=8;
            synth.set_legacy_song(song.to_legacy());
            assert_eq!(synth.ticks_per_beat, 32);
        }
    }

}

#[cfg(test)]
mod continuation_tests {
    use super::*;
    #[test]
    fn forced_join_matches_one_held_note_and_mismatch_attacks() {
        let mut held=Song::default();held.channels.truncate(1);held.pitch_channel_count=1;held.drum_channel_count=0;
        held.beats_per_bar=4;held.channels[0].bars.fill(0);held.channels[0].bars[0]=1;
        held.channels[0].patterns[0].notes=vec![cb_model::Note::new(24,0,96,15,false)];
        held.channels[0].instruments[0].state.set("transition",cb_model::ParamValue::Int(2)).unwrap();
        let mut split=held.clone();split.beats_per_bar=2;split.channels[0].bars[1]=2;
        split.channels[0].patterns[0].notes[0].end=48;split.channels[0].patterns[0].notes[0].pins[1].time=48;
        let mut next=split.channels[0].patterns[0].notes[0].clone();next.continues_last_pattern=true;
        split.channels[0].patterns[1].notes=vec![next];
        let render=|song:&Song| {let mut synth=Synth::new(song);synth.play();let n=60000;let mut l=vec![0.;n];let mut r=vec![0.;n];synth.synthesize(&mut l,&mut r);l};
        let a=render(&held);let b=render(&split);assert_eq!(a,b,"joined note has no attack or phase reset");
        split.channels[0].patterns[1].notes[0].continues_last_pattern=false;assert_ne!(a,render(&split));
        let mut first=cb_model::Note::new(24,0,48,15,false);first.pitches.push(28);first.pins[1].interval=2;
        let mut next=cb_model::Note::new(30,0,48,15,false);next.pitches.push(26);
        assert!(adjacent_notes_have_matching_pitches(&first,&next));next.pitches[0]=31;assert!(!adjacent_notes_have_matching_pitches(&first,&next));
    }
}
