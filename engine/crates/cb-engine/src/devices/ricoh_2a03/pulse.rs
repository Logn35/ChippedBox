// 2A03 pulse/triangle. The pre-e feature retains legacy waveform selection;
// the hardware path shares duty-sequencer masks and fractional reconstruction.
use crate::devices::{pulse_common, Device, NoteCtx, RenderCtx};
use crate::tone::Tone;
use cb_model::config as c;
use cb_model::legacy::Instrument;

#[inline(always)]
fn waves(alt: bool, duty: i32) -> &'static [f64] {
    if alt {
        c::nes_triangle_wave32
    } else {
        if cfg!(feature = "pre-e") {
            c::pulse_waves[duty.clamp(0, 3) as usize]
        } else {
            &HARDWARE_WAVES[duty.clamp(0, 3) as usize]
        }
    }
}

// One shared eight-step sequencer: duty 3 is the complement of duty 1,
// rather than a pulse with its moving edge at 75% of the cycle. Changing
// $4000 selects a mask without moving the sequencer position.
const HARDWARE_WAVES: [[f64; 8]; 4] = [
    [-1.0/7.0, 1.0, -1.0/7.0, -1.0/7.0, -1.0/7.0, -1.0/7.0, -1.0/7.0, -1.0/7.0],
    [-1.0/3.0, 1.0, 1.0, -1.0/3.0, -1.0/3.0, -1.0/3.0, -1.0/3.0, -1.0/3.0],
    [-1.0, 1.0, 1.0, 1.0, 1.0, -1.0, -1.0, -1.0],
    [1.0/3.0, -1.0, -1.0, 1.0/3.0, 1.0/3.0, 1.0/3.0, 1.0/3.0, 1.0/3.0],
];

fn wave_scale(alt: bool, duty: i32) -> f64 {
    if cfg!(feature = "legacy-mix") {
        1.0
    } else if alt {
        1.0
    } else {
        let d: f64 = [0.125, 0.25, 0.5, 0.75][duty.clamp(0, 3) as usize];
        2.0 * d.max(1.0 - d)
    }
}

// A note trigger changes registers, not the triangle sequencer. Transport
// resets still use Tone::reset directly and clear all hardware history.
fn reset_note(t: &mut Tone) {
    if !cfg!(feature = "pre-e") && t.triangle_mode {
        let phases = t.phases;
        let sample = t.sample;
        let reconstruction = t.reconstruction.clone();
        let hold = t.triangle_hold;
        let env = (t.triangle_hold_env, t.triangle_dc);
        t.reset();
        t.phases = phases;
        t.sample = sample;
        t.reconstruction = reconstruction;
        t.triangle_hold = hold;
        (t.triangle_hold_env, t.triangle_dc) = env;
        t.triangle_mode = true;
    } else { t.reset(); }
}
pub struct Pulse2A03;
impl Device for Pulse2A03 {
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
        if !cfg!(feature = "pre-e") && ins.pulse_waveform == 1 && t.triangle_hold.is_some() {
            t.triangle_halted = true;
            t.active = true;
        } else {
            pulse_common::silent(t, ins, was_active, prev_delta, n, !cfg!(feature = "pre-e"));
        }
    }
    fn on_reset(t: &mut Tone) { reset_note(t); }
    fn cut_release(t: &mut Tone, ins: &Instrument) {
        if !cfg!(feature = "pre-e") && ins.pulse_waveform == 1 { reset_note(t); }
        else { t.reset(); }
    }
    fn note_on(t: &mut Tone, ctx: &NoteCtx, retrigger: bool) {
        t.triangle_halted = false;
        pulse_common::note_on(t, ctx.ins, retrigger, !cfg!(feature = "pre-e"));
    }
    fn params(t: &mut Tone, ctx: &NoteCtx) {
        crate::compute_tone::oscillator_params::<Self>(t, ctx);
        t.triangle_mode = !cfg!(feature = "pre-e") && ctx.ins.pulse_waveform == 1;
    }
    fn source_volume(t: &mut Tone, ctx: &NoteCtx, _: f64, _: f64) -> f64 {
        t.triangle_mode &= !cfg!(feature = "pre-e") && ctx.ins.pulse_waveform == 1;
        pulse_common::source_volume(t, ctx) * if !cfg!(feature = "legacy-mix") && ctx.ins.pulse_waveform == 1 { 1.65 } else { 1.0 }
    }
    fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx) {
        pulse_common::render(t, ins, out, r.effect_phase, waves, wave_scale, !cfg!(feature = "pre-e"), false, None);
    }
    fn render_tap(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx, u: &mut [f32], uf: &mut [f32]) {
        pulse_common::render(t, ins, out, r.effect_phase, waves, wave_scale, !cfg!(feature = "pre-e"), false, Some((u, uf)));
    }
    fn envelope(t: &mut Tone, ctx: &NoteCtx, start: f64, end: f64) -> (f64, f64) {
        if cfg!(feature = "pre-e") {
            return (start, end);
        }
        // Linear 0-15 note volume.
        t.ft_volume = crate::jsmath::js_round(15.0 * ctx.linear_volume).clamp(0.0, 15.0) as i32;
        (1.0, 1.0)
    }
    fn bus_group(ins: &Instrument) -> u8 {
        if cfg!(feature = "pre-e") {
            crate::bus2a03::NONE
        } else if ins.pulse_waveform == 1 {
            crate::bus2a03::TRIANGLE
        } else {
            crate::bus2a03::PULSE
        }
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(ins: &Instrument) -> usize {
        pulse_common::profile_bucket(ins, 4)
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod tests {
    use super::super::period;
    use crate::{PreparedSong, Synth};
    use cb_model::{Note, Song};
    #[test]
    fn first_note_after_a_chip_restart_has_a_whole_period_frame() {
        use crate::devices::ricoh_2a03::period::FRAME_US;
        // 2A03 pulse and triangle, VRC6 pulse and saw; hard and seamless transitions.
        for (device, waveform) in [(4, 0), (4, 1), (5, 0), (5, 1)] {
            for transition in [0, 1] {
                let mut song = Song::default();
                let state = &mut song.channels[0].instruments[0].state;
                *state = cb_model::DeviceState::new(device);
                state.set("pulse_waveform", cb_model::ParamValue::Int(waveform)).unwrap();
                state.set("transition", cb_model::ParamValue::Int(transition)).unwrap();
                song.channels[0].bars[0] = 1;
                song.channels[0].patterns[0].notes = vec![Note::new(40, 0, 4, 15, false)];
                let mut synth = Synth::new(&song);
                synth.set_prepared(PreparedSong::new(&song));
                synth.play();
                synth.synthesize(&mut [0.0], &mut [0.0]);
                let frame = (synth.samples_per_second() as i64) * i64::from(FRAME_US) / 1_000_000;
                assert_eq!(synth.tones[0].period_clock.remaining(), frame - 1, "device {device} wave {waveform} transition {transition}");
            }
        }
    }
    #[test]
    fn triangle_gap_and_new_pitch_do_not_restart_the_sequencer() {
        let mut song = Song::default();
        let state = &mut song.channels[0].instruments[0].state;
        *state = cb_model::DeviceState::new(4);
        state.set("pulse_waveform", cb_model::ParamValue::Int(1)).unwrap();
        song.channels[0].bars[0] = 1;
        song.channels[0].patterns[0].notes = vec![Note::new(40, 0, 1, 15, false), Note::new(44, 2, 3, 15, false), Note::new(44, 3, 4, 0, false)];
        let mut synth = Synth::new(&song);
        synth.set_prepared(PreparedSong::new(&song));
        let end = synth.tick_start(4) as usize;
        let next = synth.tick_start(8) as usize;
        synth.synthesize(&mut vec![0.0; end], &mut vec![0.0; end]);
        let held = synth.tones[0].phases[0];
        assert!(held > 0.001);
        synth.synthesize(&mut vec![0.0; next-end], &mut vec![0.0; next-end]);
        assert_eq!(synth.tones[0].phases[0], held);
        assert!(synth.tones[0].triangle_halted);
        synth.synthesize(&mut [0.0], &mut [0.0]);
        let tone = &synth.tones[0];
        assert!(!tone.triangle_halted);
        assert!((tone.phases[0] - (held+tone.period_delta)%1.0).abs() < 1e-12);
        let zero_start = synth.tick_start(12) as usize;
        let zero_end = synth.tick_start(16) as usize;
        synth.synthesize(&mut vec![0.0; zero_start-next-1], &mut vec![0.0; zero_start-next-1]);
        let before_gate = synth.tones[0].phases[0];
        synth.synthesize(&mut vec![0.0; zero_end-zero_start], &mut vec![0.0; zero_end-zero_start]);
        assert_eq!(synth.tones[0].phases[0], before_gate, "zero-volume notes halt the DAC");
    }
    #[test]
    fn triangle_note_reset_preserves_phase_but_transport_reset_clears_it() {
        let mut t = crate::tone::Tone::default();
        t.triangle_mode = true;
        t.phases = [0.37, 0.61, 0.0, 0.0];
        t.triangle_hold = Some((0.12, -0.03));
        super::reset_note(&mut t);
        assert_eq!(t.phases, [0.37, 0.61, 0.0, 0.0]);
        assert_eq!(t.triangle_hold, Some((0.12, -0.03)));
        t.reset();
        assert_eq!(t.phases, [0.0; 4]);
        assert_eq!(t.triangle_hold, None);
    }
    #[test]
    fn halted_triangle_keeps_dac_and_phase_while_ac_output_decays() {
        use crate::devices::Device;
        let mut ins = cb_model::legacy::Instrument::default();
        ins.pulse_waveform = 1;
        ins.filter = 0;
        let mut t = crate::tone::Tone::default();
        t.triangle_mode = true;
        t.phases[0] = 0.37;
        t.phases[1] = 0.37;
        t.filter = 1.0;
        t.filter_scale = 1.0;
        t.triangle_hold = Some((0.125, 1.0));
        // Continue an explicit volume-zero macro gate, rather than an ordinary gap.
        t.triangle_hold_env = 0.999;
        super::Pulse2A03::silent(&mut t, &ins, true, 0.01, 4096);
        let mut peak = 0.0f32;
        for block in 0..16 {
            let mut out = [0.0; 4096];
            let mut u = [0.0; 4096];
            let mut uf = [0.0; 4096];
            crate::devices::pulse_common::render(&mut t, &ins, &mut out, 0.0,
                super::waves, super::wave_scale, true, false, Some((&mut u, &mut uf)));
            assert!(u.iter().all(|&x| x == u[0] && x > 0.0));
            peak = peak.max(out.iter().copied().map(f32::abs).fold(0.0, f32::max));
            // The 1 Hz bus removes this tracked DC baseline; the audible
            // difference reaches silence in a few 30 Hz time constants.
            if block > 0 {
                assert!((out[4095] as f64-t.triangle_dc[0]).abs() < 1e-7);
                assert!((uf[4095] as f64-t.triangle_dc[1]).abs() < 1e-7);
            }
            assert_eq!(t.phases[0], 0.37);
        }
        assert!(peak > 0.001);
    }
    #[test]
    fn hardware_sweep_moves_the_period_in_half_frame_steps() {
        use cb_model::ParamValue;
        let mut song = Song::default();
        let st = &mut song.channels[0].instruments[0].state;
        *st = cb_model::DeviceState::new(4);
        st.set("sweep_enable", ParamValue::Bool(true)).unwrap();
        st.set("sweep_shift", ParamValue::Int(3)).unwrap();
        st.set("sweep_period", ParamValue::Int(1)).unwrap();
        song.channels[0].bars[0] = 1;
        song.channels[0].patterns[0].notes = vec![Note::new(30, 0, 8, 15, false)];
        let mut synth = Synth::new(&song);
        synth.set_prepared(PreparedSong::new(&song));
        let hz = synth.tones[0].rate.hz as f64;
        let mut regs = vec![];
        for _ in 0..60 {
            let (mut l, mut r) = (vec![0.; 128], vec![0.; 128]);
            synth.synthesize(&mut l, &mut r);
            let t = &synth.tones[0];
            if t.active && t.period_delta > 0.0 {
                let reg = period::period(t.period_delta * hz, false);
                assert_eq!(t.sweep_state.reg, Some(reg), "plays the swept register");
                if regs.last() != Some(&reg) {
                    regs.push(reg);
                }
            }
        }
        // Up-sweep (default negate, pulse 1): each step is t - (t >> 3) - 1, and it
        // ends (muted) once the period falls under 8.
        assert!(regs.len() >= 4, "{regs:?}");
        for w in regs.windows(2) {
            assert_eq!(w[1], w[0] - (w[0] >> 3) - 1, "{regs:?}");
        }
    }
    #[test]
    fn rendered_pitch_is_held_hardware_period_per_frame() {
        let mut song = Song::default();
        song.channels[0].instruments[0].state = cb_model::DeviceState::new(4);
        song.channels[0].bars[0] = 1;
        song.channels[0].patterns[0].notes = vec![Note::new(40, 0, 8, 15, false)];
        let p = PreparedSong::new(&song);
        let mut synth = Synth::new(&song);
        synth.set_prepared(p);
        let hz = synth.tones[0].rate.hz as f64;
        let mut last = 0.0;
        let mut changes = 0;
        for _ in 0..200 {
            let (mut l, mut r) = (vec![0.; 64], vec![0.; 64]);
            synth.synthesize(&mut l, &mut r);
            let t = &synth.tones[0];
            if !t.active {
                continue;
            }
            let f = t.period_delta * hz;
            let reg = period::period(f, false);
            assert!((f - period::frequency(reg, false)).abs() < 1e-9, "plays an exact period frequency");
            if f != last {
                changes += 1;
                last = f;
            }
        }
        assert!(changes >= 1 && changes <= 2);
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod continue_transition_tests {
    use crate::{PreparedSong, Synth};
    use cb_model::{ModClock, ModShape, Modulator, Note, ParamValue, Song};
    const SEAMLESS: i32 = 0;
    const CONTINUE: i32 = 5;
    /// (bar, start, end, instrument, pitch); bars are one beat long. Instrument 1 has the given
    /// transition and duty, and the same volume sequence as instrument 0.
    fn render(notes: &[(usize, i32, i32, i32, i32)], transition: i32, duty: i32, flag_second: bool) -> Vec<f32> {
        let mut song = Song::default();
        song.instrument_mode = 4;
        song.beats_per_bar = 1;
        // One cadence for every layout: odd part times must not change the grid.
        song.rhythm = 24;
        song.voice_parts_per_beat = 24;
        let st = &mut song.channels[0].instruments[0].state;
        *st = cb_model::DeviceState::new(4);
        let drawn = |target, values: Vec<i32>| Modulator { target, clock: ModClock::Time(16667), shape: ModShape::Drawn { values, loop_start: None, release: None } };
        let volume = || drawn(2, (0..60).map(|i| 15 - i / 5).collect());
        st.set("modulators", ParamValue::Mods(vec![drawn(1, vec![2]), volume()])).unwrap();
        let mut other = song.channels[0].instruments[0].clone();
        other.state.set("modulators", ParamValue::Mods(vec![drawn(1, vec![duty]), volume()])).unwrap();
        other.state.set("transition", ParamValue::Int(transition)).unwrap();
        song.channels[0].instruments.push(other);
        for (i, &(bar, start, end, instrument, pitch)) in notes.iter().enumerate() {
            let mut note = Note::new(pitch, start, end, 15, false);
            note.instrument = Some(instrument);
            note.continues_last_pattern = flag_second && i == 1;
            song.channels[0].bars[bar] = bar as i32 + 1;
            song.channels[0].patterns[bar].notes.push(note);
        }
        let mut synth = Synth::new(&song);
        synth.set_prepared(PreparedSong::new(&song));
        let n = synth.tick_start(144) as usize;
        let (mut l, mut r) = (vec![0.0; n], vec![0.0; n]);
        synth.synthesize(&mut l, &mut r);
        l
    }
    #[test]
    fn continues_phase_and_sequences_across_an_instrument_change() {
        let whole = render(&[(0, 0, 12, 0, 40)], SEAMLESS, 2, false);
        let split = [(0, 0, 5, 0, 40), (0, 5, 12, 1, 40)];
        assert!(render(&split, CONTINUE, 2, false) == whole, "no retrigger, phase reset or envelope restart");
        assert!(render(&split, SEAMLESS, 2, false) != whole, "a seamless note attacks again");
        let changed = render(&split, CONTINUE, 0, false);
        let at = changed.iter().zip(&whole).position(|(a, b)| a != b).expect("the duty changes");
        // Nothing differs before the part where the second instrument takes over.
        assert!(at > whole.len() / 12, "{at} of {}", whole.len());
        // Three notes keep adding up their time.
        assert!(render(&[(0, 0, 5, 0, 40), (0, 5, 8, 1, 40), (0, 8, 12, 1, 40)], CONTINUE, 2, false) == whole);
        // A different pitch jumps, still without an attack.
        let jump = [(0, 0, 5, 0, 40), (0, 5, 12, 1, 43)];
        assert!(render(&jump, CONTINUE, 2, false) != render(&jump, SEAMLESS, 2, false));
    }
    #[test]
    fn continues_across_a_bar_line() {
        let notes = [(0, 12, 24, 0, 40), (1, 0, 12, 1, 40)];
        let held = render(&notes, SEAMLESS, 2, true);
        assert!(render(&notes, CONTINUE, 2, false) == held, "like a note held over the bar line");
        assert!(render(&notes, SEAMLESS, 2, false) != held);
    }
    #[test]
    fn without_an_adjacent_note_it_is_seamless() {
        for notes in [[(0, 0, 5, 0, 40), (0, 6, 12, 1, 40)], [(0, 12, 23, 0, 40), (1, 0, 12, 1, 40)]] {
            assert!(render(&notes, CONTINUE, 2, false) == render(&notes, SEAMLESS, 2, false));
        }
    }
}
