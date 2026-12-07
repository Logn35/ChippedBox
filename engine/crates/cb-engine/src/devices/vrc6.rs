// VRC6 (pulse with 8 duties, or sawtooth). Pulse and saw: NESdev VRC6 hardware
// models outside `pre-e` (see `pulse_hw`, `saw_hw`); `pre-e` stays bit-exact legacy.
use super::{pulse_common, Device, NoteCtx, RenderCtx};
use crate::tone::Tone;
use cb_model::config as c;
use cb_model::legacy::Instrument;

/// VRC6 pulse hardware (NESdev VRC6 audio): 12-bit timer, sixteen descending
/// duty phases, linear 4-bit output, no sweep/length/envelope or minimum-period mute.
pub mod pulse_hw {
    use cb_model::config::nes_cpu_frequency_hz as CPU;
    pub const MAX_PERIOD: i32 = 0xFFF;
    /// Time-ordered duty masks (value minus its mean, so the shared voice path is
    /// DC-free). A disable/enable resets the 4-bit phase counter to 0 and it then
    /// advances one step per divider expiry; step s is high when counter <= D, so a
    /// cycle begins with its minority high block. The minority level is high,
    /// opposing the 2A03 sense (measured: waveform SNR 0 -> 25 dB; starting on the
    /// high block rather than at the cycle's end also fits the stems' spectra best).
    pub const MASKS: [[f64; 16]; 8] = [
        [0.9375, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625, -0.0625],
        [0.875, 0.875, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125, -0.125],
        [0.8125, 0.8125, 0.8125, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875, -0.1875],
        [0.75, 0.75, 0.75, 0.75, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25],
        [0.6875, 0.6875, 0.6875, 0.6875, 0.6875, -0.3125, -0.3125, -0.3125, -0.3125, -0.3125, -0.3125, -0.3125, -0.3125, -0.3125, -0.3125, -0.3125],
        [0.625, 0.625, 0.625, 0.625, 0.625, 0.625, -0.375, -0.375, -0.375, -0.375, -0.375, -0.375, -0.375, -0.375, -0.375, -0.375],
        [0.5625, 0.5625, 0.5625, 0.5625, 0.5625, 0.5625, 0.5625, -0.4375, -0.4375, -0.4375, -0.4375, -0.4375, -0.4375, -0.4375, -0.4375, -0.4375],
        [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5],
    ];
    /// Nearest timer period for `f` Hz: f = CPU / (16 (t+1)), t in 0..=4095.
    #[inline]
    pub fn period(f: f64) -> i32 {
        if !(f > 0.0) { return MAX_PERIOD; }
        (CPU / (16.0 * f) - 0.5).floor().clamp(0.0, MAX_PERIOD as f64) as i32
    }
    #[inline]
    pub fn frequency(t: i32) -> f64 { CPU / (16.0 * (t + 1) as f64) }
    /// $9003 bits 1/2: shift the period right 4 (bit 1) or 8 (bit 2, overriding) before +1.
    #[inline]
    pub fn scaled(t: i32, shift_bits: u8) -> i32 {
        if shift_bits & 4 != 0 { t >> 8 } else if shift_bits & 2 != 0 { t >> 4 } else { t }
    }
    /// Phase delta (cycles per sample) and timer register for a continuous pitch.
    /// Every period is audible; None is only returned for silence (delta == 0).
    #[inline]
    pub fn register(delta: f64, hz: f64, semitones: i32) -> (f64, Option<i32>) { register_shift(delta, hz, semitones, 0) }
    /// `register` plus FT-native period offset (positive = longer period), clamped to 0..=4095.
    #[inline]
    pub fn register_shift(delta: f64, hz: f64, semitones: i32, shift: i32) -> (f64, Option<i32>) {
        if delta == 0.0 { return (0.0, None); }
        let f = if semitones == 0 { delta * hz } else { delta * hz * crate::jsmath::pow(2.0, semitones as f64 / 12.0) };
        let t = (period(f) + shift).clamp(0, MAX_PERIOD);
        (frequency(t) / hz, Some(t))
    }

    /// Cycle-level register model of one pulse channel plus the $9003 control,
    /// used to pin the semantics the render path implements.
    #[derive(Clone, Debug)]
    pub struct Regs {
        pub ctrl: u8,
        pub period: i32,
        pub enabled: bool,
        pub counter: u8,
        divider: i32,
    }
    impl Default for Regs {
        fn default() -> Self { Self { ctrl: 0, period: 0, enabled: false, counter: 0, divider: 0 } }
    }
    impl Regs {
        pub fn write_ctrl(&mut self, v: u8) { self.ctrl = v; }
        pub fn write_lo(&mut self, v: u8) { self.period = (self.period & 0xF00) | v as i32; }
        /// Bit 7 enables, bits 0-3 are the period high nibble. Disabling resets the
        /// duty phase; re-enabling starts at the beginning of the cycle.
        pub fn write_hi(&mut self, v: u8, nine_k3: u8) {
            self.period = (self.period & 0xFF) | (((v & 0xF) as i32) << 8);
            let on = v & 0x80 != 0;
            if on && !self.enabled { self.divider = scaled(self.period, nine_k3); }
            if !on { self.counter = 0; self.divider = scaled(self.period, nine_k3); }
            self.enabled = on;
        }
        pub fn output(&self) -> u8 {
            if !self.enabled { return 0; }
            let (v, d) = (self.ctrl & 15, (self.ctrl >> 4) & 7);
            if self.ctrl & 0x80 != 0 || self.counter <= d { v } else { 0 }
        }
        /// One CPU cycle. $9003 bit 0 halts (state held), bits 1/2 scale the reload.
        pub fn clock(&mut self, nine_k3: u8) -> u8 {
            if !self.enabled || nine_k3 & 1 != 0 { return self.output(); }
            if self.divider <= 0 {
                self.divider = scaled(self.period, nine_k3);
                self.counter = (self.counter + 1) & 15;
            } else {
                self.divider -= 1;
            }
            self.output()
        }
    }
}

/// VRC6 sawtooth hardware (NESdev VRC6 audio): 12-bit timer, 14 divider events per
/// cycle (seven two-event plateaus), 8-bit accumulator advanced by the six-bit rate
/// on every second event for six steps and cleared on the seventh, five-bit DAC
/// output (the accumulator's top five bits). Rates above 42 overflow the byte.
pub mod saw_hw {
    use cb_model::config::nes_cpu_frequency_hz as CPU;
    use std::sync::OnceLock;
    pub const MAX_PERIOD: i32 = 0xFFF;
    pub const EVENTS: i32 = 14;
    /// FT volume 0-15 to accumulator rate: rate = 2 * level (levels 1/2/3 show two, four
    /// and five stem plateau levels; see the plan's V2 results), so level 15 is rate 30
    /// and never wraps. The wrap above 42 stays reachable through the register model.
    pub const RATE_PER_LEVEL: i32 = 2;
    /// One saw DAC unit has the same gain as one pulse DAC unit (V4).
    pub const DAC_GAIN: f64 = 0.97;
    #[inline]
    pub fn rate_for_level(level: i32) -> i32 { (level.clamp(0, 15) * RATE_PER_LEVEL).min(63) }
    /// FamiTracker's saw "volume high bit" (V01, or an odd duty-sequence step) adds 32
    /// to the rate, so level 0 is rate 32 and levels above 5 wrap the accumulator.
    pub const HIGH_BIT: i32 = 32;
    #[inline]
    pub fn rate(level: i32, high: bool) -> i32 { rate_for_level(level) + if high { HIGH_BIT } else { 0 } }
    /// Five-bit DAC value of each of the seven plateaus for a six-bit rate.
    pub fn steps(rate: i32) -> [u8; 7] {
        let r = (rate & 63) as u32;
        let mut out = [0u8; 7];
        for (j, o) in out.iter_mut().enumerate() { *o = (((j as u32 * r) & 0xFF) >> 3) as u8; }
        out
    }
    /// Time-ordered wave for a rate: 14 events (each plateau twice), mean minus value
    /// (the stems' saw falls: measured polarity, same as every VRC6 stem), so the shared
    /// voice path stays DC-free, in pulse DAC units (one unit = 1/15).
    pub fn wave(rate: i32) -> &'static [f64] {
        static TABLES: OnceLock<Vec<[f64; 14]>> = OnceLock::new();
        let t = TABLES.get_or_init(|| (0..64).map(|r| {
            let s = steps(r);
            let mean: f64 = s.iter().map(|&v| v as f64).sum::<f64>() / 7.0;
            let mut w = [0.0; 14];
            for k in 0..14 { w[k] = (mean - s[k / 2] as f64) / 15.0; }
            w
        }).collect());
        &t[(rate & 63) as usize]
    }
    /// Nearest timer period for `f` Hz: f = CPU / (14 (t+1)), t in 0..=4095.
    #[inline]
    pub fn period(f: f64) -> i32 {
        if !(f > 0.0) { return MAX_PERIOD; }
        (CPU / (14.0 * f) - 0.5).floor().clamp(0.0, MAX_PERIOD as f64) as i32
    }
    #[inline]
    pub fn frequency(t: i32) -> f64 { CPU / (14.0 * (t + 1) as f64) }
    /// Phase delta (cycles per sample) and timer register for a continuous pitch.
    #[inline]
    pub fn register(delta: f64, hz: f64, semitones: i32) -> (f64, Option<i32>) { register_shift(delta, hz, semitones, 0) }
    /// `register` plus FT-native period offset (positive = longer period), clamped to 0..=4095.
    #[inline]
    pub fn register_shift(delta: f64, hz: f64, semitones: i32, shift: i32) -> (f64, Option<i32>) {
        if delta == 0.0 { return (0.0, None); }
        let f = if semitones == 0 { delta * hz } else { delta * hz * crate::jsmath::pow(2.0, semitones as f64 / 12.0) };
        let t = (period(f) + shift).clamp(0, MAX_PERIOD);
        (frequency(t) / hz, Some(t))
    }

    /// Cycle-level register model of the saw channel (tests only, no control).
    /// Disable clears the accumulator and step counter but the divider keeps
    /// running, so a re-enable's first plateau can be short.
    #[derive(Clone, Debug)]
    pub struct Regs {
        pub rate: u8,
        pub period: i32,
        pub enabled: bool,
        pub acc: u8,
        pub step: u8,
        pub divider: i32,
    }
    impl Default for Regs {
        fn default() -> Self { Self { rate: 0, period: 0, enabled: false, acc: 0, step: 0, divider: 0 } }
    }
    impl Regs {
        pub fn write_rate(&mut self, v: u8) { self.rate = v & 63; }
        pub fn write_lo(&mut self, v: u8) { self.period = (self.period & 0xF00) | v as i32; }
        pub fn write_hi(&mut self, v: u8) {
            self.period = (self.period & 0xFF) | (((v & 0xF) as i32) << 8);
            let on = v & 0x80 != 0;
            if !on { self.acc = 0; self.step = 0; }
            self.enabled = on;
        }
        pub fn output(&self) -> u8 { if self.enabled { (self.acc >> 3) & 31 } else { 0 } }
        /// One CPU cycle. `halt` ($9003 bit 0) freezes everything; `shift_bits` as the pulse.
        pub fn clock(&mut self, nine_k3: u8) -> u8 {
            if nine_k3 & 1 != 0 { return self.output(); }
            if self.divider <= 0 {
                self.divider = super::pulse_hw::scaled(self.period, nine_k3);
                if self.enabled {
                    self.step = (self.step + 1) % 14;
                    if self.step == 0 { self.acc = 0; }
                    else if self.step % 2 == 0 { self.acc = self.acc.wrapping_add(self.rate); }
                }
            } else {
                self.divider -= 1;
            }
            self.output()
        }
    }
}

#[inline(always)]
fn pulse_hardware(_ins: &Instrument) -> bool {
    !cfg!(feature = "pre-e")
}

#[inline(always)]
fn waves(alt: bool, duty: i32) -> &'static [f64] {
    // `duty` selects the pulse mask, or outside `pre-e` the saw's accumulator rate.
    if alt {
        if cfg!(feature = "pre-e") { c::vrc6_saw_wave } else { saw_hw::wave(duty) }
    } else if cfg!(feature = "pre-e") {
        c::vrc6_pulse_waves[duty.clamp(0, 7) as usize]
    } else {
        &pulse_hw::MASKS[duty.clamp(0, 7) as usize]
    }
}

pub struct Vrc6;
impl Device for Vrc6 {
    const CHORD_ARP: bool = !cfg!(feature = "pre-e");
    fn restart_chip(t: &mut Tone) -> bool {
        if cfg!(feature = "pre-e") { return false; }
        t.restart_chip();
        true
    }
    fn frequencies(ctx: &NoteCtx, _: f64, sp: f64, ep: f64, pvs: &mut f64, pve: &mut f64) -> (f64, f64) {
        if !cfg!(feature = "legacy-mix") { *pvs = 1.0; *pve = 1.0; }
        (crate::devices::freq(ctx.frame.base + sp), crate::devices::freq(ctx.frame.base + ep))
    }
    fn silent(t: &mut Tone, ins: &Instrument, was_active: bool, prev_delta: f64, n: usize) {
        if pulse_hardware(ins) {
            // Disable zeroes the output and resets the duty phase: no held tail.
            t.reset();
        } else {
            pulse_common::silent(t, ins, was_active, prev_delta, n, false);
        }
    }
    fn note_on(t: &mut Tone, ctx: &NoteCtx, retrigger: bool) {
        pulse_common::note_on(t, ctx.ins, retrigger, pulse_hardware(ctx.ins));
    }
    fn envelope(t: &mut Tone, ctx: &NoteCtx, start: f64, end: f64) -> (f64, f64) {
        if !pulse_hardware(ctx.ins) { return (start, end); }
        // Linear 4-bit pulse volume.
        t.ft_volume = crate::jsmath::js_round(15.0 * ctx.linear_volume).clamp(0.0, 15.0) as i32;
        (1.0, 1.0)
    }
    fn source_volume(t: &mut Tone, ctx: &NoteCtx, _: f64, _: f64) -> f64 {
        let gain = if cfg!(feature = "pre-e") {
            if !cfg!(feature = "legacy-mix") && ctx.ins.pulse_waveform == 1 { 2.07 } else { 1.0 }
        } else {
            crate::bus2a03::EXPANSION_GAIN * if ctx.ins.pulse_waveform == 1 { saw_hw::DAC_GAIN } else { 1.0 }
        };
        pulse_common::source_volume(t, ctx) * gain
    }
    fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx) {
        let hw = pulse_hardware(ins);
        pulse_common::render(t, ins, out, r.effect_phase, waves, |alt, duty| { if cfg!(feature = "legacy-mix") { 1.0 } else if hw { 2.0 } else { if alt { 2.0 / (c::vrc6_saw_wave.iter().copied().fold(f64::NEG_INFINITY, f64::max) - c::vrc6_saw_wave.iter().copied().fold(f64::INFINITY, f64::min)) } else { 2.0 * (1.0 - [0.0625, 0.125, 0.1875, 0.25, 0.3125, 0.375, 0.4375, 0.5][duty.clamp(0, 7) as usize]) } } }, false, hw, None);
    }
    fn bus_group(_: &Instrument) -> u8 {
        if cfg!(feature = "pre-e") { crate::bus2a03::NONE } else { crate::bus2a03::EXPANSION }
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(ins: &Instrument) -> usize {
        pulse_common::profile_bucket(ins, 5)
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod hardware_tests {
    use super::pulse_hw::*;
    use super::*;
    const CPU: f64 = 1_789_773.0;

    #[test]
    fn calibrated_output_starts_seeks_and_loops_without_stale_filter_state() {
        use crate::{PreparedSong, Synth};
        use cb_model::{DeviceState, Note, ParamValue, Song};
        for waveform in [0, 1] {
            let mut song = Song::default();
            song.bpm = 50000;
            song.bar_count = 2;
            song.loop_start = 0;
            song.loop_length = 2;
            let channel = &mut song.channels[0];
            channel.instruments[0].state = DeviceState::new(5);
            channel.instruments[0].state.set("pulse_waveform", ParamValue::Int(waveform)).unwrap();
            channel.bars[0] = 1;
            channel.bars[1] = 1;
            channel.patterns[0].notes = vec![Note::new(40, 0, 96, 15, false)];
            let make = || {
                let mut s = Synth::new(&song);
                s.set_prepared(PreparedSong::new(&song));
                s.loop_count = -1;
                s.enable_outro = false;
                s
            };
            let render = |s: &mut Synth, n: usize| {
                let mut left = vec![0.0; n];
                let mut right = left.clone();
                s.synthesize(&mut left, &mut right);
                assert!(left.iter().all(|v| v.is_finite() && v.abs() < 1.0));
                left
            };
            let mut continuous = make();
            let startup = render(&mut continuous, 2048);
            let mut fresh = make();
            fresh.seek(0.0);
            assert_eq!(startup, render(&mut fresh, 2048));
            continuous.seek(1.0);
            let first = render(&mut continuous, 2048);
            // Seek after real filter history must equal a fresh seek.
            fresh.seek(1.0);
            assert_eq!(first, render(&mut fresh, 2048));
            continuous.seek(1.0);
            assert_eq!(first, render(&mut continuous, 2048));
            let n = (continuous.bar_start(2)-continuous.bar_start(1)) as usize;
            let across_loop = render(&mut continuous, n+4096);
            assert!(across_loop[n..].iter().any(|v| v.abs() > 0.001));
        }
    }

    fn run(r: &mut Regs, cycles: usize, k3: u8) -> Vec<u8> {
        (0..cycles).map(|_| r.clock(k3)).collect()
    }
    fn enabled(ctrl: u8, period: i32) -> Regs {
        let mut r = Regs::default();
        r.write_ctrl(ctrl);
        r.write_lo(period as u8);
        r.write_hi(0x80 | (period >> 8) as u8, 0);
        r
    }

    #[test]
    fn period_conversion_covers_the_twelve_bit_range_and_byte_boundaries() {
        assert_eq!(period(CPU / 16.0), 0);
        assert_eq!(period(1.0), 4095);
        assert_eq!(period(0.0), 4095);
        for t in [0, 1, 254, 255, 256, 257, 511, 512, 2047, 2048, 4094, 4095] {
            assert_eq!(period(frequency(t)), t, "period {t}");
            assert!((frequency(t) - CPU / (16.0 * (t + 1) as f64)).abs() < 1e-9);
        }
        // Not muted at small periods, unlike the 2A03 (period < 8).
        assert!(register(frequency(0) / 44100.0, 44100.0, 0).1 == Some(0));
        assert_eq!(register(0.0, 44100.0, 0), (0.0, None));
        // Arpeggio semitones scale the pitch before conversion.
        assert_eq!(register(frequency(300) / 44100.0, 44100.0, 12).1, Some(period(frequency(300) * 2.0)));
    }

    #[test]
    fn all_eight_duty_masks_match_the_register_model() {
        for d in 0..8u8 {
            let mask = &MASKS[d as usize];
            let mean: f64 = mask.iter().sum::<f64>() / 16.0;
            assert!(mask[0] > 0.0, "phase starts on the high level");
            assert!(mean.abs() < 1e-15);
            let high = mask.iter().filter(|&&x| x > 0.0).count();
            assert_eq!(high, d as usize + 1, "duty {d}");
            // Minority level is positive and last in the cycle (opposite sense to the 2A03).
            assert!(mask[d as usize] > 0.0 && mask[d as usize + 1] < 0.0);
            let mut r = enabled((d << 4) | 15, 3);
            let out = run(&mut r, 16 * 4 * 4, 0);
            // First 16*4 cycles = divider step 0..: sample once per step of 4 cycles after first expiry.
            let steps: Vec<u8> = out.chunks(4).map(|c| c[3]).collect();
            for (s, v) in steps.iter().enumerate() {
                // After the first expiry the counter is 1: chunk s ends on mask step s + 1.
                let m = &mask[(s + 1) % 16];
                assert_eq!(*v == 15, *m > 0.0, "duty {d} step {s}");
            }
        }
    }

    #[test]
    fn timer_frequency_is_cpu_over_sixteen_times_period_plus_one() {
        for t in [0, 1, 7, 255, 256, 700] {
            let mut r = enabled(0x7F, t);
            let cycles = 16 * (t as usize + 1) * 8;
            let out = run(&mut r, cycles, 0);
            let rises = out.windows(2).filter(|w| w[0] == 0 && w[1] == 15).count();
            assert_eq!(rises, 8, "period {t}");
        }
    }

    #[test]
    fn mode_bit_outputs_constant_volume_and_ignores_duty() {
        let mut r = enabled(0x80 | (3 << 4) | 9, 5);
        assert!(run(&mut r, 400, 0).iter().all(|&v| v == 9));
        r.write_ctrl(0x80 | 4);
        assert!(run(&mut r, 400, 0).iter().all(|&v| v == 4));
        r.write_ctrl(0x80);
        assert!(run(&mut r, 50, 0).iter().all(|&v| v == 0));
    }

    #[test]
    fn disable_zeroes_and_resets_phase_and_reenable_starts_at_the_beginning() {
        let mut r = enabled(0x7F, 2);
        let a = run(&mut r, 100, 0);
        r.write_hi(0x00, 0);
        assert!(run(&mut r, 100, 0).iter().all(|&v| v == 0));
        assert_eq!(r.counter, 0);
        r.write_hi(0x80, 0);
        // Same sequence as a fresh enable.
        let mut fresh = enabled(0x7F, 2);
        fresh.write_lo(2);
        assert_eq!(run(&mut r, 100, 0), run(&mut fresh, 100, 0));
        assert!(a.contains(&15));
    }

    #[test]
    fn period_writes_preserve_phase_and_apply_at_the_next_reload() {
        let mut r = enabled(0x7F, 3);
        run(&mut r, 37, 0);
        let counter = r.counter;
        r.write_lo(40);
        assert_eq!(r.counter, counter, "low byte write keeps the duty phase");
        r.write_hi(0x81, 0);
        assert_eq!(r.counter, counter, "high byte write while enabled keeps it too");
        assert_eq!(r.period, 0x128);
        // Divider keeps running; the new reload applies after it expires.
        let out = run(&mut r, 16 * 297 * 2, 0);
        let rises = out.windows(2).filter(|w| w[0] == 0 && w[1] == 15).count();
        assert!((1..=3).contains(&rises));
    }

    #[test]
    fn halt_freezes_and_resume_continues_in_place() {
        let mut r = enabled(0x7F, 1);
        run(&mut r, 21, 0);
        let (counter, out) = (r.counter, r.output());
        assert!(run(&mut r, 500, 1).iter().all(|&v| v == out));
        assert_eq!(r.counter, counter);
        run(&mut r, 8, 0);
        assert_ne!(r.counter, counter);
    }

    #[test]
    fn nine_k3_shifts_apply_before_plus_one_and_bit_two_overrides_bit_one() {
        assert_eq!(scaled(0xABC, 0), 0xABC);
        assert_eq!(scaled(0xABC, 2), 0xAB);
        assert_eq!(scaled(0xABC, 4), 0xA);
        assert_eq!(scaled(0xABC, 6), 0xA);
        for (k3, t, steps) in [(2u8, 0x50, 0x5), (4, 0x500, 0x5), (6, 0x500, 0x5)] {
            let mut r = Regs::default();
            r.write_ctrl(0x7F);
            r.write_lo(t as u8);
            r.write_hi(0x80 | (t >> 8) as u8, k3);
            let cycles = 16 * (steps as usize + 1) * 4;
            let rises = run(&mut r, cycles, k3).windows(2).filter(|w| w[0] == 0 && w[1] == 15).count();
            assert_eq!(rises, 4, "9003={k3} period {t:#x}");
        }
        // Small periods are not exact multiples: 0x3 >> 4 = 0, so 16x the rate at 0x3 vs 0x0.
        assert_eq!(scaled(3, 2) + 1, 1);
    }

    #[test]
    fn rendered_pulse_uses_the_period_frequency_and_hardware_polarity() {
        use crate::modulators::sequences::Sequences;
        let mut ins = Instrument::default();
        ins.pulse_waveform = 0;
        ins.chorus = 0;
        let mut t = Tone::default();
        t.sequences = Sequences::neutral(true);
        pulse_common::note_on(&mut t, &ins, true, true);
        t.phase_deltas[0] = 440.0 / 44100.0;
        t.phase_delta_scale = 1.0;
        t.volume_starts[0] = 1.0;
        t.ft_volume = 15;
        t.filter = 1.0;
        t.filter_scale = 1.0;
        t.harmony_mult = 1.0;
        let mut out = vec![0.0f32; 44100];
        pulse_common::render(&mut t, &ins, &mut out, 0.0, waves, |_, _| 2.0, false, true, None);
        let tuned = frequency(period(440.0));
        let rises = out.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count() as f64;
        assert!((rises - tuned).abs() <= 2.0, "{rises} vs {tuned}");
        // Minority (high) level is positive: peak above, long-run level below the mean.
        let (hi, lo) = out.iter().fold((0.0f32, 0.0f32), |(h, l), &x| (h.max(x), l.min(x)));
        assert!(hi > 0.0 && lo < 0.0);
        let above = out.iter().filter(|&&x| x > 0.0).count() as f64 / out.len() as f64;
        assert!(above < 0.25, "duty 0 high fraction {above}");
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod saw_hardware_tests {
    use super::saw_hw::*;
    use super::*;
    const CPU: f64 = 1_789_773.0;

    fn enabled(rate: u8, period: i32) -> Regs {
        let mut r = Regs::default();
        r.write_rate(rate);
        r.write_lo(period as u8);
        r.write_hi(0x80 | (period >> 8) as u8);
        r
    }

    #[test]
    fn plateau_values_for_the_reference_rates() {
        assert_eq!(steps(0), [0; 7]);
        assert_eq!(steps(1), [0; 7]);
        assert_eq!(steps(7), [0, 0, 1, 2, 3, 4, 5]);
        assert_eq!(steps(8), [0, 1, 2, 3, 4, 5, 6]);
        assert_eq!(steps(42), [0, 5, 10, 15, 21, 26, 31]);
        // Above 42 the eight-bit accumulator overflows inside the cycle.
        assert_eq!(steps(43), [0, 5, 10, 16, 21, 26, 0]);
        assert_eq!(steps(63), [0, 7, 15, 23, 31, 7, 15]);
        assert_eq!(steps(64), steps(0), "six-bit register");
        assert!(steps(42).iter().all(|&v| v <= 31) && steps(63).iter().all(|&v| v <= 31));
    }

    #[test]
    fn register_model_walks_fourteen_events_per_cycle_through_the_plateaus() {
        for rate in [0u8, 1, 7, 8, 42, 43, 63] {
            let mut r = enabled(rate, 0);
            // Period 0 expires the divider on every CPU clock: one event per clock.
            let mut trace = Vec::new();
            for _ in 0..14 * 3 { r.clock(0); trace.push(r.output()); }
            // After a full 14 events the cycle repeats; plateaus are two events long.
            let s = steps(rate as i32);
            let cycle: Vec<u8> = (0..14).map(|k| s[k / 2]).collect();
            // The first clock is event 1: the trace starts one event into the cycle.
            let first: Vec<u8> = trace[..14].to_vec();
            let mut rot = cycle.clone();
            rot.rotate_left(1);
            assert_eq!(first, rot, "rate {rate}");
            assert_eq!(trace[14..28], trace[..14], "rate {rate} cycles");
        }
    }

    #[test]
    fn frequency_is_cpu_over_fourteen_times_period_plus_one() {
        for t in [0, 1, 7, 255, 256, 700] {
            assert!((frequency(t) - CPU / (14.0 * (t + 1) as f64)).abs() < 1e-9);
            assert_eq!(period(frequency(t)), t, "period {t}");
            let mut r = enabled(8, t);
            // Count cycle restarts (acc cleared after the seventh slot) over many cycles.
            let events = 14 * 6;
            let cycles_clk = events * (t as usize + 1);
            let mut wraps = 0;
            let mut last = r.step;
            for _ in 0..cycles_clk + t as usize + 2 {
                r.clock(0);
                if r.step < last { wraps += 1; }
                last = r.step;
            }
            assert!((5..=6).contains(&wraps), "period {t}: {wraps} cycles");
        }
        assert_eq!(period(CPU / 14.0), 0);
        assert_eq!(period(1.0), 4095);
        assert_eq!(register(0.0, 44100.0, 0), (0.0, None));
        assert_eq!(register(frequency(300) / 44100.0, 44100.0, 12).1, Some(period(frequency(300) * 2.0)));
    }

    #[test]
    fn disable_clears_the_accumulator_but_keeps_the_divider_running() {
        let mut r = enabled(8, 9);
        for _ in 0..100 { r.clock(0); }
        assert!(r.acc > 0 || r.step > 0);
        let divider = r.divider;
        r.write_hi(0x00);
        assert_eq!((r.acc, r.step, r.output()), (0, 0, 0));
        // The divider keeps counting while disabled, independent of the held steps.
        for _ in 0..3 { r.clock(0); }
        assert_ne!(r.divider, divider);
        assert!(r.output() == 0);
        // Re-enable resumes from the running divider: the first plateau is short.
        let mut cycles_to_first_expiry = 0;
        r.write_hi(0x80);
        let start_step = r.step;
        loop { r.clock(0); cycles_to_first_expiry += 1; if r.step != start_step { break; } }
        assert!(cycles_to_first_expiry <= r.divider.max(0) as usize + 10);
        assert!(cycles_to_first_expiry < 10 * 2, "short first step: {cycles_to_first_expiry} cycles vs a full 10");
        // A fresh channel (divider 0) would need only 1 clock; a held one needs the remaining divider.
        let mut held = enabled(8, 9);
        held.divider = 4;
        let mut n = 0;
        loop { held.clock(0); n += 1; if held.step != 0 { break; } }
        assert_eq!(n, 5);
    }

    #[test]
    fn halt_freezes_the_accumulator_and_shifts_apply() {
        let mut r = enabled(8, 0);
        for _ in 0..8 { r.clock(0); }
        let (acc, step) = (r.acc, r.step);
        for _ in 0..100 { r.clock(1); }
        assert_eq!((r.acc, r.step), (acc, step));
        let mut fast = enabled(8, 0x50);
        let mut slow = enabled(8, 0x50);
        let (mut a, mut b) = (0, 0);
        for _ in 0..4000 { fast.clock(2); slow.clock(0); a = a.max(fast.step); b = b.max(slow.step); }
        assert!(fast.acc != 0 || a > 0);
        let _ = b;
    }

    #[test]
    fn rate_selects_a_dc_free_falling_wave_of_the_right_height() {
        for rate in [0, 1, 7, 8, 42, 43, 63] {
            let w = wave(rate);
            assert_eq!(w.len(), 14);
            assert!(w.iter().sum::<f64>().abs() < 1e-12, "DC-free rate {rate}");
            let s = steps(rate);
            let span = *s.iter().max().unwrap() as f64 - *s.iter().min().unwrap() as f64;
            let ptp = w.iter().copied().fold(f64::NEG_INFINITY, f64::max) - w.iter().copied().fold(f64::INFINITY, f64::min);
            assert!((ptp * 15.0 - span).abs() < 1e-9, "rate {rate}");
        }
        // Stem polarity: a rising accumulator is a falling wave (first plateau highest).
        let w = wave(8);
        assert!(w[0] > w[13] && w.windows(2).all(|p| p[0] >= p[1]));
        assert_eq!(rate_for_level(0), 0);
        assert_eq!(rate_for_level(1), 2);
        assert_eq!(rate_for_level(4), 8);
        assert_eq!(rate_for_level(15), 30);
        // Different levels give different waveforms.
        assert_ne!(wave(rate_for_level(1)), wave(rate_for_level(2)));
    }

    #[test]
    fn high_bit_adds_thirty_two_and_wraps_above_level_five() {
        assert_eq!(rate(0, false), 0);
        assert_eq!(rate(0, true), 32);
        assert_eq!(rate(5, true), 42);
        assert_eq!(rate(6, true), 44);
        assert_eq!(rate(15, true), 62);
        assert_eq!(*steps(rate(5, true)).last().unwrap(), 31);
        assert!(*steps(rate(6, true)).last().unwrap() < 5, "wraps");
    }

    #[test]
    fn high_bit_sequence_is_frame_clocked_and_muted_volume_stays_silent() {
        use crate::modulators::sequences::Sequences;
        use cb_model::{DeviceState, ModClock, ModShape, Modulator, ParamValue};
        let render = |values: Option<Vec<i32>>, volume: i32| {
            let mut state = DeviceState::new(5);
            if let Some(values) = values {
                state.set("modulators", ParamValue::Mods(vec![Modulator {
                    target: 13, clock: ModClock::Time(16667),
                    shape: ModShape::Drawn { values, loop_start: None, release: None },
                }])).unwrap();
            }
            let mut ins = Instrument::default();
            ins.pulse_waveform = 1;
            ins.chorus = 0;
            let mut t = Tone::default();
            t.sequences = Sequences::from_state(&state);
            pulse_common::note_on(&mut t, &ins, true, true);
            t.phase_deltas[0] = 220.0 / 44100.0;
            t.phase_delta_scale = 1.0;
            t.volume_starts[0] = 1.0;
            t.ft_volume = volume;
            t.filter = 1.0;
            t.filter_scale = 1.0;
            t.harmony_mult = 1.0;
            let mut out = vec![0.0f32; 2205];
            pulse_common::render(&mut t, &ins, &mut out, 0.0, waves, |_, _| 2.0, false, true, None);
            out
        };
        let peak = |x: &[f32]| x.iter().fold(0.0f32, |p, v| p.max(v.abs()));
        let normal = render(None, 5);
        assert_eq!(normal, render(Some(vec![0]), 5), "V00 equals no lane");
        let high = render(Some(vec![1]), 5);
        assert!(peak(&high) > 2.0 * peak(&normal), "rate 42 against 10");
        // One high frame, then normal: the first 735 samples match V01 only.
        let step = render(Some(vec![1, 0]), 5);
        assert_eq!(step[..735], high[..735]);
        assert!(peak(&step[1500..]) < 0.6 * peak(&high[1500..]));
        assert_eq!(peak(&render(Some(vec![1]), 0)), 0.0);
    }

    #[test]
    fn rendered_saw_uses_the_fourteen_event_frequency_and_level_rate() {
        use crate::modulators::sequences::Sequences;
        let mut ins = Instrument::default();
        ins.pulse_waveform = 1;
        ins.chorus = 0;
        let mut t = Tone::default();
        t.sequences = Sequences::neutral(true);
        pulse_common::note_on(&mut t, &ins, true, true);
        t.phase_deltas[0] = 220.0 / 44100.0;
        t.phase_delta_scale = 1.0;
        t.volume_starts[0] = 1.0;
        t.ft_volume = 15;
        t.filter = 1.0;
        t.filter_scale = 1.0;
        t.harmony_mult = 1.0;
        let mut out = vec![0.0f32; 44100];
        pulse_common::render(&mut t, &ins, &mut out, 0.0, waves, |_, _| 2.0, false, true, None);
        let tuned = frequency(period(220.0));
        // Falling saw: count upward resets.
        let ptp0 = out.iter().cloned().fold(f32::MIN, f32::max) - out.iter().cloned().fold(f32::MAX, f32::min);
        // Reset edges: the largest upward step, merged when the filter spreads it.
        let mut jumps = 0.0;
        let mut last_edge = 0usize;
        for k in 1..out.len() {
            if out[k] - out[k - 1] > 0.12 * ptp0 && k > last_edge + 20 { jumps += 1.0; last_edge = k; }
        }
        assert!((jumps - tuned).abs() <= 2.0, "{jumps} vs {tuned}");
        let ptp = out.iter().cloned().fold(f32::MIN, f32::max) - out.iter().cloned().fold(f32::MAX, f32::min);
        // Rate 30 (level 15): top plateau 22 DAC units of 15, scale 2.0, two identical
        // voices (chorus off sums the shared phase twice).
        // The NES output stage (always on for VRC6 hardware) adds a few percent of ringing.
        assert!((ptp as f64 - 2.0 * 2.0 * 22.0 / 15.0).abs() < 0.25, "{ptp}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modulators::sequences::{Sequences, ARPEGGIO};
    use cb_model::{DeviceState, ModClock, ModShape, Modulator, ParamValue};

    #[test]
    fn pulse_and_saw_consume_arpeggio_on_frame_boundaries() {
        for waveform in [0, 1] {
            let mut state = DeviceState::new(5);
            state.set("modulators", ParamValue::Mods(vec![Modulator {
                target: 7, clock: ModClock::Time(16667),
                shape: ModShape::Drawn { values: vec![0, 12], loop_start: Some(0), release: None },
            }])).unwrap();
            let mut t = Tone::default();
            t.sequences = Sequences::from_state(&state);
            let mut ins = Instrument::default();
            ins.pulse_waveform = waveform;
            ins.chorus = 0;
            pulse_common::note_on(&mut t, &ins, true, false);
            t.phase_deltas[0] = 0.0001;
            t.phase_delta_scale = 1.0;
            let frames = t.runners[ARPEGGIO].clock.remaining() as usize;
            let mut first = vec![0.0; frames];
            pulse_common::render(&mut t, &ins, &mut first, 0.0, waves, |_, _| 1.0, false, false, None);
            let start = t.phases[0];
            let mut next = [0.0; 10];
            pulse_common::render(&mut t, &ins, &mut next, 0.0, waves, |_, _| 1.0, false, false, None);
            let expected = if cfg!(feature = "pre-e") { 0.001 } else { 0.002 };
            assert!((t.phases[0] - start - expected).abs() < 1e-12);
            assert_eq!(t.runners[ARPEGGIO].step, if cfg!(feature = "pre-e") { 0 } else { 1 });
        }
    }

    #[cfg(not(feature = "pre-e"))]
    #[test]
    fn fixed_arpeggio_sounds_its_own_pitch_then_the_written_note_and_relative_accumulates() {
        // Written pitch 36: Fixed 48 is one octave up for one frame, then the written note returns.
        let run = |target: u16, values: Vec<i32>, frames: usize| {
            let mut state = DeviceState::new(5);
            state.set("modulators", ParamValue::Mods(vec![Modulator {
                target, clock: ModClock::Time(16667),
                shape: ModShape::Drawn { values, loop_start: None, release: None },
            }])).unwrap();
            let mut t = Tone::default();
            t.sequences = Sequences::from_state(&state);
            t.note_pitch = 36.0;
            let mut ins = Instrument::default();
            ins.chorus = 0;
            pulse_common::note_on(&mut t, &ins, true, false);
            t.phase_deltas[0] = 0.0001;
            t.phase_delta_scale = 1.0;
            let mut advance = vec![];
            for _ in 0..frames {
                let n = t.runners.iter().zip(&t.sequences.0).filter(|(_, q)| q.moving()).map(|(r, _)| r.clock.remaining()).min().unwrap_or(500) as usize;
                let start = t.phases[0];
                pulse_common::render(&mut t, &ins, &mut vec![0.0; n], 0.0, waves, |_, _| 1.0, false, false, None);
                advance.push(((t.phases[0] - start + 1.0) % 1.0) / n as f64);
            }
            advance
        };
        let fixed = run(11, vec![48], 3);
        assert!((fixed[0] / 0.0001 - 2.0).abs() < 1e-6, "{fixed:?}");
        assert!((fixed[1] / 0.0001 - 1.0).abs() < 1e-6 && (fixed[2] / 0.0001 - 1.0).abs() < 1e-6, "{fixed:?}");
        // Relative +12 per frame, reset per note: x2, x4, x8 ...
        let relative = run(12, vec![12], 1);
        assert!((relative[0] / 0.0001 - 2.0).abs() < 1e-6, "{relative:?}");
    }
}
