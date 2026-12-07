// MIT. Prepared, allocation-free drawn sequence evaluation. Slot j holds the
// active targets: duty, volume4, coarse/fine pitch, arpeggio, noise mode.
// Stable keys 5/6 are retired; compact slots are independent of wire keys.
use super::clock::StepClock;
#[cfg(any(feature = "pre-e", feature = "floor-ticks"))]
use cb_model::config as c;
use cb_model::legacy::Instrument;
#[cfg(any(test, feature = "pre-e", feature = "floor-ticks"))]
use cb_model::ModClock;
use cb_model::{ModShape, ParamValue};

pub const SLOTS: usize = 11;
/// The legacy pulse slots (duty, volume, pitch, hi pitch).
pub const LEGACY_SLOTS: usize = 4;
pub const ARPEGGIO: usize = 4;
pub const NOISE_MODE: usize = 5;
/// FT-native accumulating period pitch (keys 9/10): 1 and 16 timer units per step.
pub const PERIOD_PITCH: usize = 6;
pub const PERIOD_HI_PITCH: usize = 7;
/// FT-native arpeggio modes besides the absolute lane (key 7): Fixed (key 11, absolute
/// note-editor pitch, independent of the played note) and Relative (key 12, accumulates
/// one semitone-offset per frame, reset per note).
pub const ARPEGGIO_FIXED: usize = 8;
pub const ARPEGGIO_REL: usize = 9;
/// VRC6 saw volume high bit (key 13): adds 32 to the accumulator rate.
pub const SAW_HIGH: usize = 10;
pub const NEUTRAL: [i32; SLOTS] = [3, 15, 0, 0, 0, 0, 0, 0, 0, 0, 0];
pub const LEGACY_CENTRE: [i32; LEGACY_SLOTS] = [0, 0, 8, 12];
#[derive(Clone, Copy, Debug)]
pub struct Sequence {
    values: [i32; 64],
    len: usize,
    clock: Clock,
    loop_start: Option<usize>,
    release: Option<usize>,
    /// A modulator for this target exists (neutral slots are not "present").
    pub present: bool,
    /// Timer units per accumulated step (0 = not an accumulating sequence).
    scale: i32,
    /// Fixed arpeggio: after its last step (no loop) the written note sounds again.
    fixed: bool,
}
#[derive(Clone, Copy, Debug)]
enum Clock {
    Time(u32),
    #[cfg(any(test, feature = "pre-e", feature = "floor-ticks"))]
    Tick(u8),
}
impl Sequence {
    fn neutral(value: i32) -> Self {
        Self {
            values: [value; 64],
            len: 1,
            clock: Clock::Time(16000),
            loop_start: None,
            release: None,
            present: false,
            scale: 0,
            fixed: false,
        }
    }
    /// More than one step (or an accumulating loop): its clock can change the value.
    #[inline(always)]
    pub fn moving(&self) -> bool {
        self.len > 1 || (self.scale != 0 && self.loop_start.is_some()) || (self.fixed && self.loop_start.is_none())
    }
}
#[derive(Clone, Copy, Debug)]
pub struct Sequences(pub [Sequence; SLOTS]);
impl Sequences {
    pub fn neutral(vrc6: bool) -> Self {
        let mut values = NEUTRAL;
        if vrc6 {
            values[0] = 0;
        }
        Self(values.map(Sequence::neutral))
    }
    pub fn legacy(ins: &Instrument) -> Self {
        let mut result = Self::neutral(false);
        let values = [
            &ins.pulse_sequence,
            &ins.pulse_volume_sequence,
            &ins.pulse_pitch_sequence,
            &ins.pulse_hi_pitch_sequence,
        ];
        let lengths = [
            ins.pulse_steps,
            ins.pulse_volume_steps,
            ins.pulse_pitch_steps,
            ins.pulse_hi_pitch_steps,
        ];
        #[cfg(any(feature = "pre-e", feature = "floor-ticks"))]
        let ticks = [
            ins.pulse_duty_tick,
            ins.pulse_volume_tick,
            ins.pulse_pitch_tick,
            ins.pulse_hi_pitch_tick,
        ];
        for j in 0..LEGACY_SLOTS {
            let seq = &mut result.0[j];
            seq.present = true;
            seq.len = lengths[j].clamp(1, 64) as usize;
            for i in 0..seq.len {
                seq.values[i] = values[j].get(i).copied().unwrap_or(0) - LEGACY_CENTRE[j];
            }
            #[cfg(any(feature = "pre-e", feature = "floor-ticks"))]
            { seq.clock = Clock::Time(
                c::pulse_tick_ms_options
                    [ticks[j].clamp(0, c::pulse_tick_ms_options.len() as i32 - 1) as usize]
                    as u32
                    * 1000,
            ); }
            #[cfg(not(any(feature = "pre-e", feature = "floor-ticks")))]
            { seq.clock = Clock::Time(16667); }
        }
        result
    }
    pub fn from_state(state: &cb_model::DeviceState) -> Self {
        let mods = match state.get("modulators") {
            Some(ParamValue::Mods(mods)) => mods.as_slice(),
            _ => &[],
        };
        let vrc6 = cb_devices::registry()
            .devices
            .iter()
            .any(|d| d.key == state.device && d.id == "vrc6");
        let mut result = Self::neutral(vrc6);
        for m in mods {
            let Some(j) = (match m.target { 1..=4 => Some(m.target as usize - 1), 7 => Some(ARPEGGIO), 8 => Some(NOISE_MODE), 9 => Some(PERIOD_PITCH), 10 => Some(PERIOD_HI_PITCH), 11 => Some(ARPEGGIO_FIXED), 12 => Some(ARPEGGIO_REL), 13 => Some(SAW_HIGH), _ => None }) else {
                continue;
            };
            let ModShape::Drawn {
                values,
                loop_start,
                release,
            } = &m.shape
            else {
                continue;
            };
            if values.is_empty() {
                continue;
            }
            let seq = &mut result.0[j];
            seq.len = values.len().min(64);
            seq.values[..seq.len].copy_from_slice(&values[..seq.len]);
            #[cfg(any(feature = "pre-e", feature = "floor-ticks"))]
            { seq.clock = match m.clock {
                ModClock::Time(us) => Clock::Time(us.max(1)),
                ModClock::Tick(n) => Clock::Tick(n.clamp(1, 16)),
            }; }
            // Outside pre-e a drawn sequence is frame-clocked: its stored time is the
            // module's engine frame (16667 us = NTSC 60 Hz, 20000 us = PAL 50 Hz);
            // tick clocks are canonicalized to one NTSC frame.
            #[cfg(not(any(feature = "pre-e", feature = "floor-ticks")))]
            { seq.clock = Clock::Time(cb_devices::mod_targets::honoured_frame_us(&m.clock)); }
            seq.loop_start = loop_start.map(usize::from).filter(|&i| i < seq.len);
            seq.release = release.map(usize::from).filter(|&i| i < seq.len);
            seq.present = true;
            seq.scale = match m.target { 9 | 12 => 1, 10 => 16, _ => 0 };
            seq.fixed = m.target == 11;
        }
        result
    }
    pub fn has_release(&self) -> bool {
        self.0.iter().any(|s| s.release.is_some())
    }
}
pub type SequenceTable = Vec<Vec<Sequences>>;
pub fn table(song: &cb_model::Song) -> SequenceTable {
    song.channels
        .iter()
        .map(|c| {
            c.instruments
                .iter()
                .map(|i| Sequences::from_state(&i.state))
                .collect()
        })
        .collect()
}
/// Frozen legacy-song render path only (`set_legacy_song`, parity harnesses).
pub fn legacy_table(song: &cb_model::legacy::Song) -> SequenceTable {
    song.channels
        .iter()
        .map(|c| c.instruments.iter().map(Sequences::legacy).collect())
        .collect()
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Runner {
    pub clock: StepClock,
    pub step: usize,
    pub done_release: bool,
    /// Accumulated period offset of the steps already left (accumulating sequences).
    pub acc: i32,
    /// Fixed arpeggio finished its last step: the written note sounds again.
    pub ended: bool,
    /// A sequence without a live loop has played its last step for its frame.
    pub finished: bool,
}
impl Runner {
    pub fn configure(&mut self, seq: &Sequence, hz: u32, tick: impl Into<super::clock::TickRate>, retrigger: bool) {
        #[cfg(not(any(test, feature = "pre-e", feature = "floor-ticks")))]
        let _ = tick;
        match seq.clock {
            Clock::Time(us) => self.clock.set_time_us(hz, us),
            #[cfg(any(test, feature = "pre-e", feature = "floor-ticks"))]
            Clock::Tick(n) => self.clock.set_ticks(tick.into(), n),
        }
        self.step = self.step.min(seq.len - 1);
        if retrigger {
            self.step = 0;
            self.acc = 0;
            self.ended = false;
            self.finished = false;
            self.done_release = false;
            self.clock.retrigger();
        }
    }
    pub fn reset(&mut self) {
        self.step = 0;
        self.acc = 0;
        self.ended = false;
        self.finished = false;
        self.done_release = false;
        self.clock.reset();
    }
    #[inline(always)]
    fn enter(&mut self, seq: &Sequence, step: usize) {
        if seq.scale != 0 {
            // Leaving a step adds its value; the offset is that sum plus the current step.
            self.acc = (self.acc + seq.values[self.step.min(seq.len - 1)] * seq.scale).clamp(-(1 << 20), 1 << 20);
        }
        self.step = step;
    }
    /// Timer-period offset of an accumulating sequence at this instant.
    #[inline(always)]
    pub fn period_offset(&self, seq: &Sequence) -> i32 {
        self.acc + seq.values[self.step.min(seq.len - 1)] * seq.scale
    }
    pub fn release(&mut self, seq: &Sequence) {
        if let Some(release) = seq.release {
            let next = (release + 1).min(seq.len - 1);
            if next != self.step {
                self.enter(seq, next);
                self.finished = false;
            }
            self.done_release = release + 1 >= seq.len;
            self.clock.retrigger();
        }
    }
    #[inline(always)]
    pub fn value(&self, seq: &Sequence) -> i32 {
        seq.values[self.step.min(seq.len - 1)]
    }
    pub fn holding(&self, seq: &Sequence, released: bool) -> bool {
        self.step == seq.len - 1
            && seq
                .loop_start
                .is_none_or(|l| released && seq.release.is_some_and(|r| l <= r))
    }
    #[inline(always)]
    pub fn advance(&mut self, seq: &Sequence, samples: usize, released: bool, duty_disabled: bool) {
        for _ in 0..self.clock.advance(samples) {
            if duty_disabled {
                self.step = 0;
                continue;
            }
            if self.step + 1 < seq.len {
                self.enter(seq, self.step + 1);
            } else if let Some(loop_start) = seq
                .loop_start
                .filter(|&l| !released || seq.release.is_none_or(|r| l > r))
            {
                self.enter(seq, loop_start);
            } else {
                if released {
                    self.done_release = true;
                }
                if seq.fixed {
                    self.ended = true;
                }
                self.finished = true;
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn seq(values: &[i32], looping: Option<usize>, release: Option<usize>) -> Sequence {
        let mut s = Sequence::neutral(0);
        s.len = values.len();
        s.values[..s.len].copy_from_slice(values);
        s.clock = Clock::Tick(2);
        s.loop_start = looping;
        s.release = release;
        s
    }
    #[test]
    fn saved_clocks_tick_and_legacy_steps_canonicalize_other_times_are_the_engine_frame() {
        use cb_model::Modulator;
        for device in [3, 4, 5] {
            for saved in [ModClock::Time(1000), ModClock::Time(123456), ModClock::Tick(3)] {
                let mut state = cb_model::DeviceState::new(device);
                state.set("modulators", ParamValue::Mods(vec![Modulator {
                    target: 2, clock: saved.clone(), shape: ModShape::Drawn {
                        values: vec![15, 0], loop_start: Some(0), release: Some(0),
                    },
                }])).unwrap();
                let prepared = Sequences::from_state(&state);
                let mut runner = Runner::default();
                runner.configure(&prepared.0[1], 48000, 100u32, true);
                let expected = if cfg!(any(feature = "pre-e", feature = "floor-ticks")) { match saved {
                    ModClock::Time(us) => (48000i64 * us as i64 / 1_000_000).max(1),
                    ModClock::Tick(n) => 100 * n as i64,
                }} else { (48000i64 * cb_devices::mod_targets::honoured_frame_us(&saved) as i64 / 1_000_000).max(1) };
                assert_eq!(runner.clock.remaining(), expected);
                assert_eq!(prepared.0[1].loop_start, Some(0));
                assert_eq!(prepared.0[1].release, Some(0));
            }
        }
        let legacy = Sequences::legacy(&Instrument::default());
        let mut runner = Runner::default();
        runner.configure(&legacy.0[0], 48000, 100u32, true);
        assert_eq!(runner.clock.remaining(), if cfg!(any(feature = "pre-e", feature = "floor-ticks")) {768} else {800});
    }
    #[test]
    fn period_sequences_accumulate_every_step() {
        // Hi Pitch [7] looping: +112 timer units each frame, the current step included.
        let mut s = seq(&[7], Some(0), None);
        s.scale = 16;
        assert!(s.moving());
        let mut r = Runner::default();
        r.configure(&s, 44100, 100u32, true);
        let mut offsets = vec![r.period_offset(&s)];
        for _ in 0..3 {
            r.advance(&s, 200, false, false);
            offsets.push(r.period_offset(&s));
        }
        assert_eq!(offsets, [112, 224, 336, 448]);
        // A finite sequence accumulates then holds; a new note starts again from zero.
        let mut f = seq(&[1, 2, -4], None, None);
        f.scale = 1;
        r.configure(&f, 44100, 100u32, true);
        let mut seen = vec![r.period_offset(&f)];
        for _ in 0..4 {
            r.advance(&f, 200, false, false);
            seen.push(r.period_offset(&f));
        }
        assert_eq!(seen, [1, 3, -1, -1, -1]);
        r.configure(&f, 44100, 100u32, true);
        assert_eq!(r.period_offset(&f), 1);
    }
    #[test]
    fn pal_engine_rate_clocks_frame_sequences_at_20ms() {
        use cb_model::Modulator;
        let mut state = cb_model::DeviceState::new(3);
        state.set("modulators", ParamValue::Mods(vec![Modulator {
            target: 2, clock: ModClock::Time(20001), shape: ModShape::Drawn { values: vec![15, 0], loop_start: None, release: None },
        }])).unwrap();
        let prepared = Sequences::from_state(&state);
        let mut r = Runner::default();
        r.configure(&prepared.0[1], 50000, 100u32, true);
        if !cfg!(any(feature = "pre-e", feature = "floor-ticks")) {
            assert_eq!(r.clock.remaining(), 1000, "50 Hz frame (stored 20001 us) at 50 kHz");
        }
    }
    #[test]
    fn fixed_arpeggio_ends_and_relative_accumulates() {
        let mut f = seq(&[56, 53], None, None);
        f.fixed = true;
        assert!(f.moving());
        let mut r = Runner::default();
        r.configure(&f, 44100, 100u32, true);
        assert!(!r.ended && r.value(&f) == 56);
        r.advance(&f, 200, false, false);
        assert!(!r.ended && r.value(&f) == 53);
        r.advance(&f, 200, false, false);
        assert!(r.ended);
        r.configure(&f, 44100, 100u32, true);
        assert!(!r.ended);
        // Relative: +2, +2, -1 accumulate per frame (current step included), held after the end.
        let mut a = seq(&[2, 2, -1], None, None);
        a.scale = 1;
        r.configure(&a, 44100, 100u32, true);
        let mut seen = vec![r.period_offset(&a)];
        for _ in 0..4 { r.advance(&a, 200, false, false); seen.push(r.period_offset(&a)); }
        assert_eq!(seen, [2, 4, 3, 3, 3]);
    }
    #[test]
    fn loop_hold_release_and_tick_counts() {
        let mut s = seq(&[15, 10, 5, 0], Some(1), Some(1));
        let mut r = Runner::default();
        r.configure(&s, 44100, 100u32, true);
        r.advance(&s, 199, false, false);
        assert_eq!(r.step, 0);
        r.advance(&s, 1, false, false);
        assert_eq!(r.step, 1);
        r.advance(&s, 600, false, false);
        assert_eq!(r.step, 1); // last -> loop
        r.release(&s);
        assert_eq!(r.step, 2);
        assert!(!r.done_release);
        r.advance(&s, 400, true, false);
        assert_eq!(r.step, 3);
        assert!(r.done_release);
        r.advance(&s, 2000, true, false);
        assert_eq!(r.value(&s), 0);
        assert!(r.holding(&s, true));
        r.configure(&s, 44100, 100u32, true);
        assert_eq!(r.step, 0);
        assert!(!r.done_release);
        s.loop_start = None;
        r.advance(&s, 4000, false, false);
        assert_eq!(r.step, 3);
        // A loop wholly after release remains legal; a final release marker holds.
        s.loop_start = Some(2);
        r.release(&s);
        r.advance(&s, 400, true, false);
        assert_eq!(r.step, 2);
        s.release = Some(3);
        r.release(&s);
        assert_eq!(r.step, 3);
        assert!(r.done_release);
    }
    #[test]
    #[cfg(any(feature = "pre-e", feature = "floor-ticks"))]
    fn legacy_reads_and_boundaries() {
        for hz in [44100, 48000, 96000] {
            for rate in 0..c::pulse_tick_ms_options.len() {
                let mut ins = Instrument::default();
                ins.pulse_steps = 64;
                ins.pulse_volume_steps = 64;
                ins.pulse_pitch_steps = 64;
                ins.pulse_hi_pitch_steps = 64;
                ins.pulse_duty_tick = rate as i32;
                ins.pulse_volume_tick = rate as i32;
                ins.pulse_pitch_tick = rate as i32;
                ins.pulse_hi_pitch_tick = rate as i32;
                ins.pulse_sequence = (0..64).map(|i| i % 4).collect();
                ins.pulse_volume_sequence = (0..64).map(|i| i % 16).collect();
                ins.pulse_pitch_sequence = (0..64).map(|i| i % 17).collect();
                ins.pulse_hi_pitch_sequence = (0..64).map(|i| i % 25).collect();
                let prepared = Sequences::legacy(&ins);
                let values = [
                    &ins.pulse_sequence,
                    &ins.pulse_volume_sequence,
                    &ins.pulse_pitch_sequence,
                    &ins.pulse_hi_pitch_sequence,
                ];
                let mut runners = [Runner::default(); 4];
                let num = hz as i32 * c::pulse_tick_ms_options[rate] as i32;
                let base = (num / 1000).max(1);
                let rem = num - base * 1000;
                let mut accum = 0;
                let mut countdown = base;
                for j in 0..4 {
                    runners[j].configure(&prepared.0[j], hz, 100u32, true);
                }
                for step in 0..1000 {
                    for j in 0..4 {
                        assert_eq!(
                            runners[j].value(&prepared.0[j]) + LEGACY_CENTRE[j],
                            values[j][step.min(63)]
                        );
                        assert_eq!(runners[j].clock.remaining(), countdown as i64);
                        runners[j].advance(&prepared.0[j], countdown as usize, false, false);
                    }
                    countdown = base;
                    accum += rem;
                    if accum >= 1000 {
                        accum -= 1000;
                        countdown += 1;
                    }
                }
            }
        }
    }
    #[test]
    fn neutral_equals_absent_and_explicit_legacy_neutral() {
        for vrc6 in [false, true] {
            let neutral = Sequences::neutral(vrc6);
            let mut ins = Instrument::default();
            ins.reset_legacy_type(if vrc6 { 4 } else { 3 });
            ins.pulse_sequence.fill(if vrc6 { 0 } else { 3 });
            let legacy = Sequences::legacy(&ins);
            for j in 0..4 {
                let r = Runner::default();
                assert_eq!(r.value(&neutral.0[j]), r.value(&legacy.0[j]));
            }
            assert!(!neutral.has_release());
        }
    }
    #[test]
    fn release_voice_stops_at_zero_or_cap_and_new_note_cuts() {
        use crate::{PreparedSong, Synth};
        use cb_model::{Note, Song};
        for zero in [false, true] {
            let mut song = Song::default();
            song.parts_per_beat=4;
            song.channels[0].instruments[0].state = cb_model::DeviceState::new(4);
            song.channels[0].bars[0] = 1;
            song.channels[0].patterns[0].notes = vec![Note::new(36, 0, 1, 15, false)];
            let mut p = PreparedSong::new(&song);
            let mut sequences = Sequences::neutral(false);
            sequences.0[1] = seq(&[15, 15, if zero { 0 } else { 15 }], Some(0), Some(0));
            sequences.0[1].clock = Clock::Time(1000);
            p.sequences[0][0] = sequences;
            let mut synth = Synth::new(&song);
            synth.set_prepared(p);
            let spa = synth.samples_per_arpeggio();
            let mut l = vec![0.; spa * 4];
            let mut r = l.clone();
            synth.synthesize(&mut l, &mut r);
            assert!(synth.tones[0].active);
            let mut l = vec![0.; 1];
            let mut r = l.clone();
            synth.synthesize(&mut l, &mut r);
            assert_eq!(synth.tones[0].release_age, Some(1));
            assert!(synth.tones[0].volume_starts[0] > 0.);
            // A new note, even during a tail, retriggers all clocks and exits release.
            synth.song.channels[0].patterns[0]
                .notes
                .push(Note::new(40, 1, 2, 15, false));
            synth.synthesize(&mut l, &mut r);
            assert_eq!(synth.tones[0].release_age, None);
            synth.song.channels[0].patterns[0].notes.pop();
            synth.synthesize(&mut l, &mut r);
            assert!(synth.tones[0].release_age.is_some());
            let mut remaining = if zero { 1000 } else { 88200 };
            while remaining > 0 {
                let n = remaining.min(127);
                let mut l = vec![0.; n];
                let mut r = l.clone();
                synth.synthesize(&mut l, &mut r);
                remaining -= n;
            }
            assert!(!synth.tones[0].active);
            assert!(synth.tones[0].release_age.is_none());
        }
    }

    #[test]
    fn live_release_renders_while_paused() {
        use crate::{PreparedSong, Synth};
        let mut song = cb_model::Song::default();
        song.parts_per_beat=4;
        song.channels[0].instruments[0].state = cb_model::DeviceState::new(4);
        let mut p = PreparedSong::new(&song);
        let mut sequences = Sequences::neutral(false);
        sequences.0[1] = seq(&[15, 15, 15, 0], Some(0), Some(1));
        sequences.0[1].clock = Clock::Time(1000);
        p.sequences[0][0] = sequences;
        let mut synth = Synth::new(&song);
        synth.set_prepared(p);
        synth.piano_pitches = vec![36];
        synth.set_piano_pressed(true);
        let (mut l, mut r) = (vec![0.; 1], vec![0.; 1]);
        synth.process(&mut l, &mut r);
        synth.set_piano_pressed(false);
        synth.process(&mut l, &mut r);
        assert_eq!(synth.tones[0].release_age, Some(1));
        assert!(l[0] != 0.);
        for _ in 0..200 {
            synth.process(&mut l, &mut r);
        }
        assert!(!synth.tones[0].active);
    }

    #[test]
    fn changing_clock_kind_discards_incompatible_fraction_units() {
        let mut s = seq(&[1, 2, 3], None, None);
        s.clock = Clock::Time(16667);
        let mut r = Runner::default();
        r.configure(&s, 44100, 100u32, true);
        r.advance(&s, r.clock.remaining() as usize, false, false);
        s.clock = Clock::Tick(2);
        r.configure(&s, 44100, 100u32, false);
        let remaining = r.clock.remaining() as usize;
        r.advance(&s, remaining, false, false);
        assert_eq!(r.clock.remaining(), 200);
    }

    #[test]
    fn release_starts_without_gap_at_song_end() {
        use crate::{PreparedSong, Synth};
        let mut song = cb_model::Song::default();
        song.parts_per_beat=4;
        song.bar_count = 1;
        song.beats_per_bar = 1;
        song.loop_length = 1;
        song.channels[0].instruments[0].state = cb_model::DeviceState::new(4);
        song.channels[0].bars[0] = 1;
        song.channels[0].patterns[0].notes = vec![cb_model::Note::new(36, 0, 4, 15, false)];
        let mut p = PreparedSong::new(&song);
        let mut sequences = Sequences::neutral(false);
        sequences.0[1] = seq(&[15, 15, 15, 0], Some(0), Some(1));
        sequences.0[1].clock = Clock::Time(1000);
        p.sequences[0][0] = sequences;
        let mut synth = Synth::new(&song);
        synth.set_prepared(p);
        synth.enable_outro = true;
        synth.loop_count = 1;
        let end = synth.total_samples() as usize;
        let (mut l, mut r) = (vec![0.; end + 100], vec![0.; end + 100]);
        synth.synthesize(&mut l, &mut r);
        assert!(synth.ended);
        assert!(l[end] != 0.);
        assert!(!synth.tones[0].active);
    }
}

#[cfg(all(test, feature = "test-fixture"))]
mod fixture_tests {
    use super::*;
    use crate::{PreparedSong, Synth};
    use cb_model::{Modulator, Note, Song};
    #[test]
    fn prepared_modulators_override_legacy_and_empty_means_neutral() {
        let mut song = Song::default();
            song.parts_per_beat=4;
        let i = &mut song.channels[0].instruments[0];
        i.state = cb_model::DeviceState::new(4);
        assert!(i
            .state
            .set("pulse_sequence", ParamValue::Seq(vec![1; 64]))
            .is_err());
        let p = PreparedSong::new(&song);
        assert_eq!(Runner::default().value(&p.sequences[0][0].0[0]), NEUTRAL[0]);
        i_advance(&mut song);
    }
    fn i_advance(song: &mut Song) {
        song.channels[0].instruments[0]
            .state
            .set(
                "modulators",
                ParamValue::Mods(vec![Modulator {
                    target: 2,
                    clock: ModClock::Tick(1),
                    shape: ModShape::Drawn {
                        values: vec![15, 0],
                        loop_start: None,
                        release: Some(0),
                    },
                }]),
            )
            .unwrap();
        song.channels[0].bars[0] = 1;
        song.channels[0].patterns[0].notes = vec![Note::new(36, 0, 1, 15, false)];
        let prepared = PreparedSong::new(song);
        assert!(prepared.sequences[0][0].has_release());
        let mut s = Synth::new(song);
        s.set_prepared(prepared);
        let spa = s.samples_per_arpeggio();
        let mut l = vec![0.; spa];
        let mut r = l.clone();
        s.synthesize(&mut l, &mut r);
        assert!(l.iter().any(|&x| x != 0.));
        assert_eq!(s.tones[0].runners[1].step, 1);
        s.synthesize(&mut l, &mut r);
        // The zero volume step gates the source, but the hardware reconstruction
        // and fixed bus high-pass retain a decaying tail from the preceding step.
        assert_eq!(s.tones[0].runners[1].value(&s.tones[0].sequences.0[1]), 0);
        assert!(l.iter().all(|x| x.is_finite()));
        let head: f64 = l[..32].iter().map(|x| (*x as f64).powi(2)).sum();
        let tail: f64 = l[l.len()-32..].iter().map(|x| (*x as f64).powi(2)).sum();
        assert!(tail < head, "the gated output tail must decay");
        // A direct legacy view still reads its old duty value and has no release.
        let p = Sequences::legacy(&song.to_legacy().channels[0].instruments[0]);
        assert_eq!(Runner::default().value(&p.0[0]), NEUTRAL[0]);
        assert!(!p.has_release());
    }
}

