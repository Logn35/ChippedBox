// 2A03 noise (the drum channel's "2A03" noise type): 15-bit LFSR with the
// short/long tap, NES period table, fixed bus output filter. Mix B uses
// the isolated DAC ratio; the legacy gain is test-only.
use crate::devices::ricoh_2a03::period::FRAME_US;
use crate::devices::{noise, Device, Frame, NoteCtx, RenderCtx};
use crate::{
    effects::filter,
    jsmath::{js_round, pow},
    tone::Tone,
};
use cb_model::config as c;
use crate::modulators::sequences::{ARPEGGIO, NOISE_MODE};
use cb_model::legacy::{Instrument, Song};

const VOLUME: usize = 1;

fn noise_index(p: f64) -> usize {
    (15.0 - js_round(p)).clamp(0.0, 15.0) as usize
}

pub struct Noise2A03;
impl Device for Noise2A03 {
    fn restart_chip(t: &mut Tone) -> bool {
        if cfg!(feature = "pre-e") { return false; }
        t.restart_chip();
        true
    }
    const DRY_BUS: bool = true;
    const CHORD_ARP: bool = HW;
    fn frame(_: &Song, ins: &Instrument) -> Frame {
        noise::drum_frame(ins)
    }
    fn silent(t: &mut Tone, ins: &Instrument, _: bool, _: f64, _: usize) {
        if HW { return; }
        t.noise_period = c::two_a03_noise_periods[0];
        t.noise_tap = if ins.noise_mode == 0 { 6 } else { 1 };
    }
    fn note_on(t: &mut Tone, ctx: &NoteCtx, retrigger: bool) {
        // A chord's base is its lowest pitch; the render steps up through the rest.
        let pitch = if HW { ctx.pitches.iter().copied().min().unwrap_or(0) } else { ctx.pitches[0] };
        t.noise_index = noise_index(pitch as f64 + ctx.interval_start) as i32;
        t.noise_period = c::two_a03_noise_periods[t.noise_index as usize];
        t.noise_tap = if ctx.ins.noise_mode == 0 { 6 } else { 1 };
        if retrigger {
            if !HW {
                t.noise_register = 1;
            }
            if !HW { t.noise_timer = t.noise_period; }
            t.release_age = None;
            if HW && ctx.pitches.len() > 1 {
                t.period_clock.set_time_us(t.rate.hz as u32, FRAME_US);
                t.period_clock.retrigger();
                t.chord_arp.retrigger();
            }
        }
        // volume / arpeggio / mode sequences on the 1-frame clock.
        for j in [VOLUME, ARPEGGIO, NOISE_MODE] {
            t.runners[j].configure(&t.sequences.0[j], t.rate.hz as u32, t.sequence_tick, retrigger);
        }
    }
    fn frequencies(
        ctx: &NoteCtx,
        pitch: f64,
        _: f64,
        _: f64,
        pvs: &mut f64,
        pve: &mut f64,
    ) -> (f64, f64) {
        *pvs = 1.0;
        *pve = 1.0;
        (
            c::nes_cpu_frequency_hz
                / c::two_a03_noise_periods[noise_index(pitch + ctx.interval_start)],
            c::nes_cpu_frequency_hz
                / c::two_a03_noise_periods[noise_index(pitch + ctx.interval_end)],
        )
    }
    fn source_volume(_: &mut Tone, _: &NoteCtx, _: f64, _: f64) -> f64 {
        // The unipolar source is centered to half its step: P * 1.17 peak.
        // This gain has no pitch, duty, filter-volume or chorus-volume factor.
        if cfg!(feature = "legacy-mix") { c::drum_volume_mult * c::drum_volumes[0] } else { 0.04725 * 1.17 * 2.0 }
    }
    fn on_reset(_: &mut Tone) {}
    fn phase_delta_scale(ctx: &NoteCtx, sf: f64, ef: f64) -> f64 {
        if HW {
            // the period index steps discretely; no glide between periods.
            return 1.0;
        }
        pow(ef.max(0.000001) / sf.max(0.000001), 1.0 / ctx.n as f64)
    }
    fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], _: &RenderCtx) {
        render(t, ins, out, None)
    }
    fn render_tap(t: &mut Tone, ins: &Instrument, out: &mut [f32], _: &RenderCtx, u: &mut [f32], uf: &mut [f32]) {
        render(t, ins, out, Some((u, uf)))
    }
    fn envelope(t: &mut Tone, ctx: &NoteCtx, start: f64, end: f64) -> (f64, f64) {
        if cfg!(feature = "pre-e") {
            return (start, end);
        }
        t.ft_volume = js_round(15.0 * ctx.linear_volume).clamp(0.0, 15.0) as i32;
        (1.0, 1.0)
    }
    fn bus_group(_: &Instrument) -> u8 {
        if cfg!(feature = "pre-e") {
            crate::bus2a03::NONE
        } else {
            crate::bus2a03::NOISE
        }
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(_: &Instrument) -> usize {
        3
    }
}

const HW: bool = !cfg!(feature = "pre-e");

/// One 2A03 noise shift: feedback = bit 0 XOR bit `tap` (1 = long mode, 6 = short
/// mode), shifted into bit 14 [NESdev APU Noise].
#[inline(always)]
pub fn lfsr_step(sr: i32, tap: i32) -> i32 {
    let fb = (sr & 1) ^ ((sr >> tap) & 1);
    (sr >> 1) | (fb << 14)
}

/// Hardware channel state, independent of voice resets and instrument changes.
#[derive(Clone, Debug)]
pub struct NoiseClock {
    pub state: i32,
    pub timer: f64,
    pub period: f64,
    pub tap: i32,
}
impl Default for NoiseClock {
    fn default() -> Self {
        // Measurement-selected canonical orbit representative, not a driver
        // preroll. The two best WAV-fitted cycles tie; choose the lower minimum
        // state deterministically. Full initial period is our timing convention.
        // NESdev documents the recurrence; cleanroom/cycles.json records the fit.
        Self { state: STARTUP_STATE, timer: 4.0, period: 4.0, tap: 1 }
    }
}
pub const STARTUP_STATE: i32 = 456;
struct LongCycle { states: Vec<u16>, positions: Vec<u16> }
static LONG: std::sync::OnceLock<LongCycle> = std::sync::OnceLock::new();
/// Called at Synth construction, never first allocated in a playback callback.
pub fn prepare_clock() {
    LONG.get_or_init(|| {
        let mut states = vec![0; 32767];
        let mut positions = vec![0; 32768];
        let mut state = 1;
        for (position, slot) in states.iter_mut().enumerate() {
            *slot = state as u16;
            positions[state as usize] = position as u16;
            state = lfsr_step(state, 1);
        }
        LongCycle { states, positions }
    });
}
pub fn advance_state(state: i32, tap: i32, steps: u64) -> i32 {
    if tap == 1 {
        let table = LONG.get().expect("noise clock prepared before playback");
        table.states[(table.positions[state as usize] as usize + (steps % 32767) as usize) % 32767] as i32
    } else {
        let mut state = state;
        for _ in 0..steps % 93 { state = lfsr_step(state, tap); }
        state
    }
}
impl NoiseClock {
    pub fn advance(&mut self, samples: usize, hz: f64) {
        self.timer -= samples as f64 * (c::nes_cpu_frequency_hz / hz);
        if self.timer <= 0.0 {
            let steps = (-self.timer / self.period).floor() as u64 + 1;
            self.timer += steps as f64 * self.period;
            self.state = advance_state(self.state, self.tap, steps);
        }
    }
}


/// Exact box integral of the zero-order-held 1-bit DAC in one output interval.
/// Every edge contributes its level change times the remaining interval.
/// This suppresses point-sampling aliases without a ring, allocation or trig.
/// Clock subtraction/addition order matches the old endpoint sampler exactly.
#[inline]
fn integrated_sample(sr: &mut i32, timer: &mut f64, period: f64, tap: i32, duration: f64) -> f64 {
    let mut area = if *sr & 1 == 0 { 1.0 } else { 0.0 };
    *timer -= duration;
    while *timer <= 0.0 {
        let before = if *sr & 1 == 0 { 1.0 } else { 0.0 };
        *sr = lfsr_step(*sr, tap);
        let after = if *sr & 1 == 0 { 1.0 } else { 0.0 };
        area += (after - before) * (-*timer / duration);
        *timer += period.max(1.0);
    }
    area.clamp(0.0, 1.0)
}


fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], mut tap: Option<(&mut [f32], &mut [f32])>) {
        let accurate = ins.pulse_nes_accurate;
        let mut vol = t.volume_starts[0];
        let vd = t.volume_deltas[0];
        let mut lp = filter::fixed(t);
        let mut timer = if HW { t.noise_clock.timer } else { t.noise_timer };
        let mut sr = if HW { t.noise_clock.state } else { t.noise_register };
        for j in [VOLUME, ARPEGGIO, NOISE_MODE] {
            t.runners[j].clock.ensure_started();
        }
        let moving = [VOLUME, ARPEGGIO, NOISE_MODE].map(|j| t.sequences.0[j].moving());
        let chord = HW && t.chord_arp.active();
        if chord {
            t.period_clock.set_time_us(t.rate.hz as u32, FRAME_US);
            t.period_clock.ensure_started();
        }
        let mut offset = 0;
        while offset < out.len() {
            let mut segment = out.len() - offset;
            if chord {
                segment = segment.min(t.period_clock.remaining().max(1) as usize);
            }
            for (k, j) in [VOLUME, ARPEGGIO, NOISE_MODE].into_iter().enumerate() {
                if moving[k] {
                    segment = segment.min(t.runners[j].clock.remaining().max(1) as usize);
                }
            }
            if let Some(age) = t.release_age {
                if age >= t.rate.hz as usize * 2
                    || (t.runners[VOLUME].value(&t.sequences.0[VOLUME]) == 0
                        && t.runners[VOLUME].holding(&t.sequences.0[VOLUME], true))
                {
                    if HW {
                        t.noise_clock = NoiseClock { state: sr, timer, period: t.noise_period, tap: t.noise_tap };
                        t.noise_clock.advance(out.len() - offset, t.rate.hz);
                        t.noise_lfsr = t.noise_clock.state;
                    }
                    t.reset();
                    t.active = false;
                    lp.end(t);
                    return;
                }
                segment = segment.min(t.rate.hz as usize * 2 - age);
            }
            let i_step = t.runners[VOLUME].value(&t.sequences.0[VOLUME]);
            let units = crate::bus2a03::ft_level(t.ft_volume, i_step) as f64;
            let step_volume = if cfg!(feature = "pre-e") {
                (i_step as f64 / c::pulse_volume_max).clamp(0.0, 1.0)
            } else {
                units / 15.0
            };
            let sequenced = t.sequences.0[ARPEGGIO].present;
            if sequenced || chord {
                // Arpeggio in period-index steps: +1 = one noise pitch higher.
                // A running instrument arpeggio overrides the chord's.
                let steps = if chord && (!sequenced || t.runners[ARPEGGIO].finished) {
                    t.chord_arp.offset()
                } else {
                    t.runners[ARPEGGIO].value(&t.sequences.0[ARPEGGIO])
                };
                let index = (t.noise_index - steps).clamp(0, 15);
                t.noise_period = c::two_a03_noise_periods[index as usize];
            }
            if t.sequences.0[NOISE_MODE].present {
                // Noise duty: 0 = long (tap 1), 1 = short (tap 6).
                t.noise_tap = if t.runners[NOISE_MODE].value(&t.sequences.0[NOISE_MODE]) == 1 { 6 } else { 1 };
            }
            for (k, x) in out[offset..offset + segment].iter_mut().enumerate() {
                let fraction = if HW {
                    integrated_sample(&mut sr, &mut timer, t.noise_period, t.noise_tap, c::nes_cpu_frequency_hz / t.rate.hz)
                } else {
                    timer -= c::nes_cpu_frequency_hz / t.rate.hz;
                    while timer <= 0.0 {
                        timer += t.noise_period.max(1.0);
                        sr = lfsr_step(sr, t.noise_tap);
                    }
                    if sr & 1 == 0 { 1.0 } else { 0.0 }
                };
                let level = vol * step_volume;
                let mut target = fraction * level;
                if let Some((u, uf)) = &mut tap {
                    u[offset + k] = (units * fraction) as f32;
                    uf[offset + k] = target as f32;
                }
                if HW {
                    // Centred integrated source; the fixed filter applies once on
                    // the summed 2A03 bus, with no per-voice HP/wet-dry.
                    let output = lp.process(target - level * 0.5);
                    vol += vd;
                    *x = (*x as f64 + output) as f32;
                    continue;
                }
                if !accurate {
                    target = (target * 2.0 - level) * 0.5;
                }
                let mut output = lp.process(target);
                if accurate {
                    let centered = output - level * 0.5;
                    let y1 = (centered - t.hp_in[0]) + t.rate.fixed[2] * t.hp_out[0];
                    t.hp_in[0] = centered;
                    t.hp_out[0] = y1;
                    let y2 = (y1 - t.hp_in[1]) + t.rate.fixed[3] * t.hp_out[1];
                    t.hp_in[1] = y1;
                    t.hp_out[1] = y2;
                    output = (centered * (1.0 - 0.55) + y2 * 0.55) * if cfg!(feature = "legacy-mix") { 2.0 } else { 1.0 };
                }
                vol += vd;
                *x = (*x as f64 + output) as f32;
            }
            offset += segment;
            let released = t.release_age.is_some();
            for j in [VOLUME, ARPEGGIO, NOISE_MODE] {
                t.runners[j].advance(&t.sequences.0[j], segment, released, false);
            }
            if chord {
                let frames = t.period_clock.advance(segment);
                t.chord_arp.advance(frames);
            }
            if let Some(age) = &mut t.release_age {
                *age += segment;
            }
        }
        t.noise_timer = timer;
        if HW {
            t.noise_lfsr = sr;
            t.noise_clock = NoiseClock { state: sr, timer, period: t.noise_period, tap: t.noise_tap };
        } else {
            t.noise_register = sr;
        }
        lp.end(t);
        if t.has_mod_release && t.active {
            t.volume_starts[0] = vol;
        }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{PreparedSong, Synth};
    use cb_model::{ModClock, ModShape, Modulator, Note, ParamValue, Song};
    #[test]
    fn integrated_dac_matches_independent_piecewise_area_and_endpoint_clock() {
        for tap in [1, 6] {
            for &period in c::two_a03_noise_periods {
                for hz in [22050.0, 44100.0, 48000.0, 96000.0] {
                    let duration = c::nes_cpu_frequency_hz / hz;
                    let (mut state, mut timer) = (STARTUP_STATE, 4.0);
                    for _ in 0..128 {
                        let (mut expected, mut remaining) = (state, timer);
                        let (mut elapsed, mut area) = (0.0, 0.0);
                        while elapsed + remaining <= duration {
                            area += remaining * if expected & 1 == 0 { 1.0 } else { 0.0 };
                            elapsed += remaining;
                            expected = lfsr_step(expected, tap);
                            remaining = period;
                        }
                        area += (duration - elapsed) * if expected & 1 == 0 { 1.0 } else { 0.0 };
                        remaining -= duration - elapsed;
                        let value = integrated_sample(&mut state, &mut timer, period, tap, duration);
                        assert!((value - area / duration).abs() < 1e-10);
                        assert_eq!(state, expected);
                        assert!((timer - remaining).abs() < 1e-8);
                        assert!((0.0..=1.0).contains(&value));
                    }
                }
            }
        }
    }
    fn song(mods: Vec<Modulator>) -> (Synth, usize) {
        let mut song = Song::default();
        let ch = song.pitch_channel_count as usize;
        let i = &mut song.channels[ch].instruments[0];
        i.state.set("noise_type", ParamValue::Int(1)).unwrap();
        i.state.set("modulators", ParamValue::Mods(mods)).unwrap();
        song.channels[ch].bars[0] = 1;
        song.channels[ch].patterns[0].notes = vec![Note::new(8, 0, 8, 15, false)];
        let p = PreparedSong::new(&song);
        let mut synth = Synth::new(&song);
        synth.set_prepared(p);
        (synth, ch)
    }
    fn drawn(target: u16, values: &[i32]) -> Modulator {
        Modulator { target, clock: ModClock::Time(16_667), shape: ModShape::Drawn { values: values.to_vec(), loop_start: None, release: None } }
    }
    fn render(s: &mut Synth, n: usize) -> Vec<f32> {
        let (mut l, mut r) = (vec![0.; n], vec![0.; n]);
        s.synthesize(&mut l, &mut r);
        l
    }
    #[test]
    fn fast_advance_matches_naive_shifts_and_timer_across_gaps() {
        prepare_clock();
        for tap in [1, 6] {
            for state in [1, 0x5555, 32767, 1234] {
                for steps in [0, 1, 31, 93, 32767, 100_003] {
                    let mut expected = state;
                    for _ in 0..steps { expected = lfsr_step(expected, tap); }
                    assert_eq!(advance_state(state, tap, steps), expected);
                }
            }
            for gap in [0, 1, 17, 4410, 44100] {
                let mut clock = NoiseClock { state: 0x5555, tap, period: 380.0, timer: 117.0 };
                let mut expected = clock.clone();
                for _ in 0..gap {
                    expected.timer -= c::nes_cpu_frequency_hz / 44100.0;
                    while expected.timer <= 0.0 {
                        expected.timer += expected.period;
                        expected.state = lfsr_step(expected.state, tap);
                    }
                }
                clock.advance(gap, 44100.0);
                assert_eq!(clock.state, expected.state);
                assert!((clock.timer - expected.timer).abs() < 1e-6);
            }
        }
    }
    #[test]
    fn startup_measured_orbit_has_three_nonzero_subsequences() {
        let mut state = STARTUP_STATE;
        assert_eq!(cycle(state, 6), 93);
        assert_eq!(NoiseClock::default().timer, 4.0);
        let mut residues = [0; 3];
        for n in 0..93 {
            residues[n % 3] += state & 1;
            state = lfsr_step(state, 6);
        }
        assert_eq!(residues, [16, 16, 16]);
    }
    #[test]
    fn long_silence_avoids_the_short_mode_clock_over_three_tone() {
        prepare_clock();
        let mut clock = NoiseClock::default();
        clock.advance(44100, 44100.0);
        let mut residues = [0; 3];
        for n in 0..93 {
            residues[n % 3] += clock.state & 1;
            clock.state = lfsr_step(clock.state, 6);
        }
        assert!(residues.iter().all(|&count| count > 0), "{residues:?}");
    }
    #[cfg(not(feature = "pre-e"))]
    #[test]
    fn seeks_reset_the_hardware_clock_deterministically() {
        let (mut a, ch) = song(vec![]);
        let (mut b, _) = song(vec![]);
        render(&mut a, 12345);
        a.seek(0.375);
        b.seek(0.375);
        assert_eq!(a.tones[ch].noise_clock.state, b.tones[ch].noise_clock.state);
        assert_eq!(a.tones[ch].noise_clock.timer, b.tones[ch].noise_clock.timer);
        let state = a.tones[ch].noise_clock.state;
        render(&mut a, 777);
        a.seek(0.375);
        assert_eq!(a.tones[ch].noise_clock.state, state);
        a.snap_to_start();
        b.snap_to_start();
        render(&mut a, 4096);
        render(&mut b, 4096);
        assert_eq!(a.tones[ch].noise_clock.state, b.tones[ch].noise_clock.state);
        assert_eq!(a.tones[ch].noise_clock.timer, b.tones[ch].noise_clock.timer);
    }
    #[cfg(not(feature = "pre-e"))]
    #[test]
    fn silent_channel_clocks_until_its_first_note() {
        let mut song = Song::default();
        let ch = song.pitch_channel_count as usize;
        song.channels[ch].instruments[0].state.set("noise_type", ParamValue::Int(1)).unwrap();
        song.channels[ch].bars[0] = 1;
        song.channels[ch].patterns[0].notes = vec![Note::new(8, 8, 10, 15, false)];
        let mut synth = Synth::new(&song);
        render(&mut synth, 4096);
        let mut expected = NoiseClock::default();
        expected.advance(4096, synth.rate.hz);
        assert_eq!(synth.tones[ch].noise_clock.state, expected.state);
        assert!((synth.tones[ch].noise_clock.timer - expected.timer).abs() < 1e-7);
        assert_eq!(synth.tones[ch].noise_clock.tap, 1);
        assert_eq!(synth.tones[ch].noise_clock.period, 4.0);
    }
    #[cfg(not(feature = "pre-e"))]
    #[test]
    fn release_end_saves_rendered_state_then_clocks_the_rest_of_the_gap() {
        let mut t = Tone::default();
        t.active = true;
        t.release_age = Some(t.rate.hz as usize * 2 - 10);
        t.noise_period = 380.0;
        t.noise_tap = 6;
        t.noise_clock.period = 380.0;
        t.noise_clock.tap = 6;
        let mut expected = t.noise_clock.clone();
        expected.advance(128, t.rate.hz);
        let mut out = [0.; 128];
        super::render(&mut t, &cb_model::legacy::Instrument::default(), &mut out, None);
        assert!(!t.active);
        assert_eq!(t.noise_clock.state, expected.state);
        assert!((t.noise_clock.timer - expected.timer).abs() < 1e-7);
        assert_eq!(t.noise_clock.period, 380.0);
        assert_eq!(t.noise_clock.tap, 6);
    }
    #[test]
    fn noise_sequences_are_prepared_for_the_drum_channel() {
        let mut song = Song::default();
        let ch = song.pitch_channel_count as usize;
        song.channels[ch].instruments[0].state.set("noise_type", ParamValue::Int(1)).unwrap();
        song.channels[ch].instruments[0].state.set("modulators", ParamValue::Mods(vec![drawn(2, &[15, 0]), drawn(7, &[0, 3]), drawn(8, &[1, 0])])).unwrap();
        let q = PreparedSong::new(&song).sequences[ch][0];
        assert!(q.0[1].present && q.0[ARPEGGIO].present && q.0[NOISE_MODE].present);
    }
    #[test]
    fn volume_sequence_silences_after_first_frame() {
        let (mut s, _) = song(vec![drawn(2, &[15, 0])]);
        let a = render(&mut s, 600);
        assert!(a.iter().any(|&x| x != 0.));
        render(&mut s, 400);
        // Filters decay; a 0 step feeds exact zero, so the tail only shrinks.
        let b = render(&mut s, 2000);
        let peak_a = a.iter().fold(0f32, |m, &x| m.max(x.abs()));
        let peak_b = b[1000..].iter().fold(0f32, |m, &x| m.max(x.abs()));
        assert!(peak_b < peak_a * 0.05, "{peak_b} vs {peak_a}");
    }
    /// Independent reference: the 15-bit Fibonacci LFSR written out bit by bit.
    fn reference(state: u16, short: bool) -> u16 {
        let bit0 = state & 1;
        let other = if short { (state >> 6) & 1 } else { (state >> 1) & 1 };
        (state >> 1) | ((bit0 ^ other) << 14)
    }
    fn cycle(start: i32, tap: i32) -> usize {
        let mut s = lfsr_step(start, tap);
        let mut n = 1;
        while s != start {
            s = lfsr_step(s, tap);
            n += 1;
            assert!(n <= 32767);
        }
        n
    }
    #[test]
    fn lfsr_matches_reference_and_nesdev_loop_lengths() {
        let (mut a, mut b) = (1i32, 1u16);
        for _ in 0..32767 {
            a = lfsr_step(a, 1);
            b = reference(b, false);
            assert_eq!(a, b as i32);
        }
        assert_eq!(cycle(1, 1), 32767, "long mode from 1");
        assert_eq!(cycle(1, 6), 93, "short mode from 1");
        // States outside the 93-step cycle: the short mode also has a 31-step loop.
        let mut on93 = std::collections::HashSet::new();
        let mut s = 1;
        for _ in 0..93 {
            on93.insert(s);
            s = lfsr_step(s, 6);
        }
        let mut lengths = std::collections::BTreeSet::new();
        for start in 1..32768 {
            if !on93.contains(&start) {
                let mut s = start;
                // Walk into the loop first, then measure it.
                for _ in 0..200 {
                    s = lfsr_step(s, 6);
                }
                lengths.insert(cycle(s, 6));
            }
        }
        assert!(lengths.contains(&31) && lengths.contains(&93), "{lengths:?}");
        assert_eq!(c::two_a03_noise_periods, [4.0, 8.0, 16.0, 32.0, 64.0, 96.0, 128.0, 160.0, 202.0, 254.0, 380.0, 508.0, 762.0, 1016.0, 2034.0, 4068.0]);
    }
    #[cfg(not(feature = "pre-e"))]
    #[test]
    fn lfsr_persists_across_notes_and_mode_switches_keep_it() {
        let mut song = Song::default();
        let ch = song.pitch_channel_count as usize;
        let i = &mut song.channels[ch].instruments[0];
        i.state.set("noise_type", ParamValue::Int(1)).unwrap();
        i.state.set("modulators", ParamValue::Mods(vec![drawn(8, &[0, 1])])).unwrap();
        song.channels[ch].bars[0] = 1;
        song.channels[ch].patterns[0].notes = vec![Note::new(8, 0, 2, 15, false), Note::new(8, 2, 4, 15, false)];
        let mut s = Synth::new(&song);
        s.set_prepared(PreparedSong::new(&song));
        let mut seen = vec![];
        for _ in 0..400 {
            let before = s.tones[ch].noise_lfsr;
            let tap = s.tones[ch].noise_tap;
            render(&mut s, 64);
            let t = &s.tones[ch];
            // Never re-seeded to 1 while playing, even across the note boundary.
            if before != 1 {
                assert_ne!(t.noise_lfsr, 1);
            }
            seen.push((tap, t.noise_tap));
        }
        assert!(seen.iter().any(|&(a, b)| a != b), "mode switched mid-note");
        s.seek(0.0);
        assert_eq!(s.tones[ch].noise_lfsr, STARTUP_STATE, "seek uses the startup frame");
    }
    #[test]
    fn arpeggio_and_mode_step_per_frame() {
        let (mut s, ch) = song(vec![drawn(7, &[0, 3]), drawn(8, &[1, 0])]);
        render(&mut s, 200);
        let t = &s.tones[ch];
        let base = t.noise_index;
        assert_eq!(t.noise_tap, 6, "mode 1 = short");
        assert_eq!(t.noise_period, c::two_a03_noise_periods[base as usize]);
        render(&mut s, 800);
        let t = &s.tones[ch];
        assert_eq!(t.noise_tap, 1, "mode 0 = long");
        assert_eq!(t.noise_period, c::two_a03_noise_periods[(base - 3).clamp(0, 15) as usize]);
    }
}
