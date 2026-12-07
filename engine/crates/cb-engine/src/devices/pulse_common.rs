// Shared 2A03-style pulse machinery used by the NES pulse and VRC6 devices:
// ms step-sequence clocks, NES-accurate release tail, FIR/high-pass output
// stage and the pulse kernel. Each device only supplies its wave tables.
use super::{pitched_source_volume, NoteCtx};
use crate::effects::{filter, lfo::Lfo, tremolo::Tremolo};
use crate::{tables, tone::Tone};
use cb_model::config as c;
use cb_model::legacy::Instrument;

/// Per-sample decay of a held (halted) triangle DAC level through the NES output
/// chain's first AC-coupling high-pass (`bus2a03::AC_COUPLING_HZ`).
#[inline]
fn triangle_hold_decay(hz: f64) -> f64 {
    crate::jsmath::exp(-2.0 * std::f64::consts::PI * crate::bus2a03::AC_COUPLING_HZ / hz)
}
/// Per-sample coefficient of the bus high-pass's settled level (its 1 Hz corner).
#[inline]
fn triangle_dc_track(hz: f64) -> f64 { crate::bus2a03::hp_coefficient(hz) }
#[inline]
fn flush(x: f64) -> f64 { if x < 1e-12 { 0.0 } else { x } }

pub fn silent(t: &mut Tone, ins: &Instrument, was_active: bool, prev_delta: f64, n: usize, hw: bool) {
    // Hardware behaviour is always on for the 2A03; the old
    // "NES accurate" flag only matters on VRC6 and under `pre-e`.
    if (ins.pulse_nes_accurate || hw) && (t.pulse_release_remaining > 0 || was_active) {
        if t.pulse_release_remaining <= 0 {
            if hw {
                // On a cut the triangle holds its last step (hardware halts the
                // sequencer) and the pulse output stops at its mean (the per-voice waves
                // are DC-free; holding its DAC-0 level injected a full-scale DC step into
                // the per-voice high-pass). Only the high-pass decays (50 ms), instead of
                // the old 5-period held tail.
                // The held level goes through the bus filter's high-pass
                // like the hardware DAC's; the voice only fades it out slowly
                // (100 ms, 0.5 s tail) so ending the voice adds no step.
                t.sample = if ins.pulse_waveform == 1 { t.sample } else { 0.0 };
                t.pulse_release_remaining = if t.sample == 0.0 { 0 } else { (t.rate.hz * 0.5) as i32 };
                t.hp_out[0] = t.sample;
            } else {
                t.pulse_release_remaining =
                    ((1.0 / prev_delta.max(0.000001) * 5.0).floor() as i32).clamp(0, t.rate.hz as i32);
                t.sample = -t.sample.abs();
            }
            t.pulse_transient = 0.0;
        }
        if t.pulse_release_remaining > 0 {
            t.pulse_release_remaining -= n as i32;
            t.active = true;
            t.filter = 0.0;
            t.phase_delta_scale = 1.0;
        } else {
            t.reset();
        }
    } else {
        t.reset();
    }
}

/// FT-native Pitch + Hi Pitch offset in timer units (positive = longer period).
#[inline]
fn period_shift(t: &Tone) -> i32 {
    use crate::modulators::sequences::{PERIOD_HI_PITCH, PERIOD_PITCH};
    t.runners[PERIOD_PITCH].period_offset(&t.sequences.0[PERIOD_PITCH]) + t.runners[PERIOD_HI_PITCH].period_offset(&t.sequences.0[PERIOD_HI_PITCH])
}

const ARP_SLOTS: [usize; 3] = [
    crate::modulators::sequences::ARPEGGIO,
    crate::modulators::sequences::ARPEGGIO_FIXED,
    crate::modulators::sequences::ARPEGGIO_REL,
];

/// Arpeggio offset in semitones: the Fixed lane while it runs (its absolute pitch minus
/// the note's own pitch) else the absolute lane, plus the Relative lane (accumulated per frame). Absent lanes add nothing.
/// A chord arpeggio takes the absolute lane's place once that lane is absent or has
/// finished: a running instrument arpeggio overrides it, as in FamiTracker.
#[inline]
fn arp_semitones(t: &Tone) -> i32 {
    use crate::modulators::sequences::{ARPEGGIO, ARPEGGIO_FIXED, ARPEGGIO_REL};
    let fixed = &t.sequences.0[ARPEGGIO_FIXED];
    let mut semitones = if fixed.present && !t.runners[ARPEGGIO_FIXED].ended {
        t.runners[ARPEGGIO_FIXED].value(fixed) - t.note_pitch.round() as i32
    } else {
        let absolute = &t.sequences.0[ARPEGGIO];
        if t.chord_arp.active() && (!absolute.present || t.runners[ARPEGGIO].finished) {
            t.chord_arp.offset()
        } else {
            t.runners[ARPEGGIO].value(absolute)
        }
    };
    let relative = &t.sequences.0[ARPEGGIO_REL];
    if relative.present {
        semitones += t.runners[ARPEGGIO_REL].period_offset(relative);
    }
    semitones
}

pub fn note_on(t: &mut Tone, ins: &Instrument, retrigger: bool, hw: bool) {
    if (ins.pulse_nes_accurate || hw) && retrigger {
        // No synthetic attack impulse on the 2A03 (phase reset instead).
        t.pulse_transient = if hw { 0.0 } else { 0.35 };
        t.pulse_release_remaining = 0;
    }
    if retrigger {
        t.release_age = None;
        t.period_dirty = true;
        // Set the frame rate first: a fresh voice's clock still has the 16 ms default,
        // which would make the first frame 30 samples short at 44.1 kHz.
        if hw {
            t.period_clock.set_time_us(t.rate.hz as u32, crate::devices::ricoh_2a03::period::FRAME_US);
        }
        t.period_clock.retrigger();
        t.chord_arp.retrigger();
        t.sweep_state.note_on();
    }
    for j in 0..crate::modulators::sequences::SLOTS {
        t.runners[j].configure(
            &t.sequences.0[j],
            t.rate.hz as u32,
            t.sequence_tick,
            retrigger,
        );
    }
}

pub fn source_volume(t: &mut Tone, ctx: &NoteCtx) -> f64 {
    let ins = ctx.ins;
    if !cfg!(feature = "legacy-mix") {
        crate::effects::filter::note_setup(t, ctx);
        // P = 0.04725 peak for union / none: former 50% pulse at pitch 48.
        // Isolated single-channel DAC ratios; no nonlinear summing here.
        return 0.03375 * c::chorus_volumes[ins.chorus as usize];
    }
    let mut mult = pitched_source_volume(
        t,
        ctx,
        c::wave_volumes[if ins.pulse_waveform == 1 { 0 } else { 1 }],
    );
    mult *= c::pulse_volume_boost;
    if ins.pulse_waveform == 1 {
        mult *= c::pulse_triangle_volume_boost;
    }
    mult
}

#[cfg(feature = "profile")]
pub fn profile_bucket(ins: &Instrument, plain: usize) -> usize {
    if ins.pulse_nes_accurate {
        6
    } else {
        plain
    }
}

// Literal state/evaluation order from legacy pulseSynth, synth.ts:4322-4597.
#[inline(always)]
pub fn render(
    t: &mut Tone,
    ins: &Instrument,
    out: &mut [f32],
    effect_phase: f64,
    waves: impl Fn(bool, i32) -> &'static [f64],
    wave_scale: impl Fn(bool, i32) -> f64,
    hw_period: bool,
    // VRC6 pulse hardware (non-pre-e): shares the frame-refreshed period machinery
    // and fractional reconstruction, with the 12-bit /16 timer and no 2A03 rules.
    vrc6_pulse: bool,
    mut tap: Option<(&mut [f32], &mut [f32])>,
) {
    if hw_period && ins.pulse_waveform == 1 && t.triangle_halted {
        if let Some((gain, sign)) = t.triangle_hold {
            let wave = waves(true, 0);
            let lo = wave.iter().copied().fold(f64::INFINITY, f64::min);
            let hi = wave.iter().copied().fold(f64::NEG_INFINITY, f64::max);
            let phase = t.phases[0];
            let dac = crate::jsmath::js_round(15.0 * (wave[(phase * wave.len() as f64) as usize] - lo) / (hi-lo));
            let mut lp = filter::pitched(t, ins);
            let k_hp = triangle_hold_decay(t.rate.hz);
            for (k, x) in out.iter_mut().enumerate() {
                // Drain pending fractional edges, then keep the physical DAC
                // constant; the output chain's AC coupling decays the held DC.
                let wa = t.reconstruction[0].sample(phase, 0.0, wave);
                let wb = t.reconstruction[1].sample(t.phases[1], 0.0, wave);
                // A tracker volume-zero gate has an AC-coupled mute tail.
                // Ordinary note gaps retain the already-calibrated held-DAC path.
                if t.triangle_hold_env < 1.0 {
                    t.triangle_hold_env = flush(t.triangle_hold_env * k_hp);
                }
                let env = t.triangle_hold_env;
                let held = lp.process((wa + wb * sign) * gain);
                let sample = t.triangle_dc[0] + (held - t.triangle_dc[0]) * env;
                t.triangle_dc[0] += (sample - t.triangle_dc[0]) * (1.0 - triangle_dc_track(t.rate.hz));
                *x = (*x as f64 + sample) as f32;
                if let Some((u, uf)) = &mut tap {
                    let f = (wa - lo) * gain;
                    u[k] = dac as f32;
                    let f = t.triangle_dc[1] + (f - t.triangle_dc[1]) * env;
                    t.triangle_dc[1] += (f - t.triangle_dc[1]) * (1.0 - triangle_dc_track(t.rate.hz));
                    uf[k] = f as f32;
                }
            }
            lp.end(t);
        }
        return;
    }
    let mut lfo = Lfo::new(t, effect_phase);
    let trem = Tremolo::new(ins);
    let ch = ins.chorus as usize;
    let ca = tables::chorus_a(ch);
    let cb = tables::chorus_b(ch) * t.harmony_mult;
    let sign = t.harmony_volume_mult * c::chorus_signs[ch];
    if ch == 0 {
        t.phases[1] = t.phases[0];
    }
    let ratio = cb / ca;
    let hw = hw_period || vrc6_pulse;
    let shared_reconstruction = hw && ch == 0 && ratio == 1.0
        && t.reconstruction[0].same_state(&t.reconstruction[1]);
    let mut pd = t.phase_deltas[0] * ca;
    let mut volume = t.volume_starts[0];
    let mut a = t.phases[0] % 1.0;
    let mut b = t.phases[1] % 1.0;
    // VRC6 hardware (non-pre-e) always uses the NES output stage: its flag is inert.
    let nes = ins.pulse_nes_accurate || hw_period || vrc6_pulse;
    if nes && t.pulse_fir_len != 15 {
        t.pulse_fir_history.fill(0.0);
        t.pulse_fir_len = 15;
        t.pulse_fir_index = 0;
    }
    if nes && t.pulse_release_remaining > 0 && hw_period {
        let k = crate::jsmath::exp(-1.0 / (0.1 * t.rate.hz));
        for x in out {
            let y = t.hp_out[0];
            t.hp_out[0] = if (y * k).abs() < 1e-30 { 0.0 } else { y * k };
            *x = (*x as f64 + y) as f32;
        }
        return;
    }
    if nes && t.pulse_release_remaining > 0 {
        let sample = t.sample;
        for x in out {
            let mut y = (sample - t.hp_in[0]) + t.rate.fixed[4] * t.hp_out[0];
            t.hp_in[0] = sample;
            t.hp_out[0] = y;
            if t.rate.hp2 < 0.999999 {
                let y2 = (y - t.hp_in[1]) + t.rate.hp2 * t.hp_out[1];
                t.hp_in[1] = y;
                t.hp_out[1] = y2;
                y = y2;
            }
            *x = (*x as f64 + (sample * (1.0 - 1.0) + y * 1.0)) as f32;
        }
        return;
    }
    let mut lp = filter::pitched(t, ins);
    let alt = ins.pulse_waveform == 1;
    if alt {
        t.runners[0].step = 0;
    }
    for runner in &mut t.runners {
        runner.clock.ensure_started();
    }
    // The 2A03 plays the nearest timer period, refreshed once per frame.
    let hz = t.rate.hz as f64;
    if hw {
        t.period_clock.set_time_us(t.rate.hz as u32, crate::devices::ricoh_2a03::period::FRAME_US);
        t.period_clock.ensure_started();
    }
    let mut offset = 0;
    let mut finished_release = false;
    while offset < out.len() {
        let segment = (out.len() - offset)
            .min(
                t.runners
                    .iter()
                    .zip(&t.sequences.0)
                    .enumerate()
                    .filter(|(j, (_, seq))| *j < crate::modulators::sequences::LEGACY_SLOTS || seq.moving())
                    .map(|(_, (runner, _))| runner.clock.remaining())
                    .min()
                    .unwrap() as usize,
            )
            .min(if hw { t.period_clock.remaining() as usize } else { usize::MAX })
            .max(1);
        let segment = if let Some(age) = t.release_age {
            if age >= t.rate.hz as usize * 2
                || (t.runners[1].value(&t.sequences.0[1]) == 0
                    && t.runners[1].holding(&t.sequences.0[1], true))
            {
                finished_release = true;
                break;
            }
            segment.min(t.rate.hz as usize * 2 - age)
        } else {
            segment
        };
        // Hardware level L = table(V, I); the triangle only gates on L > 0.
        let ft = crate::bus2a03::ft_level(t.ft_volume, t.runners[1].value(&t.sequences.0[1]));
        // The VRC6 saw has no duty: its wave table is selected by the accumulator rate
        // (2 x volume level, plus 32 with the high bit); the pulse selects by duty.
        // A zero note/instrument volume stays silent even with the high bit.
        let duty = if vrc6_pulse && alt {
            use crate::modulators::sequences::SAW_HIGH;
            let high = t.ft_volume > 0 && t.runners[SAW_HIGH].value(&t.sequences.0[SAW_HIGH]) & 1 != 0;
            crate::devices::vrc6::saw_hw::rate(ft, high)
        } else {
            t.runners[0].value(&t.sequences.0[0])
        };
        let wave = waves(alt, duty);
        let level = wave_scale(alt, duty);
        let len = wave.len() as f64;
        let units = if alt { 15.0 } else { ft as f64 };
        let triangle_gated = hw_period && alt && ft == 0;
        let step_volume = if hw {
            units / 15.0
        } else {
            (t.runners[1].value(&t.sequences.0[1]) as f64 / c::pulse_volume_max).clamp(0.0, 1.0)
        };
        let (wmin, wspan) = if tap.is_some() {
            let lo = wave.iter().copied().fold(f64::INFINITY, f64::min);
            let hi = wave.iter().copied().fold(f64::NEG_INFINITY, f64::max);
            (lo, (hi - lo).max(1e-12))
        } else {
            (0.0, 1.0)
        };
        let pitch =
            t.runners[2].value(&t.sequences.0[2]) + crate::modulators::sequences::LEGACY_CENTRE[2];
        let hi =
            t.runners[3].value(&t.sequences.0[3]) + crate::modulators::sequences::LEGACY_CENTRE[3];
        let pm = tables::pulse_pitch((pitch.clamp(0, 16) * 25 + hi.clamp(0, 24)) as usize);
        // VRC6 retains its table oscillator until V1/V2, but shares the frame
        // arpeggio runner. Keep the pre-e table path's arithmetic unchanged.
        let pm = if !hw && !cfg!(feature = "pre-e") {
            let arp = arp_semitones(t);
            if arp == 0 { pm } else { pm * crate::jsmath::pow(2.0, arp as f64 / 12.0) }
        } else { pm };
        if vrc6_pulse && t.period_dirty {
            // 12-bit timer refreshed once per frame. A period write never moves the
            // duty phase; only a fresh enable (after silence) starts at the cycle's beginning.
            let vib = 1.0 + t.vibrato_scale * lfo.y;
            let arp = arp_semitones(t);
            let shift = period_shift(t);
            let (delta, reg) = if alt {
                crate::devices::vrc6::saw_hw::register_shift(pd * pm * vib, hz, arp, shift)
            } else {
                crate::devices::vrc6::pulse_hw::register_shift(pd * pm * vib, hz, arp, shift)
            };
            t.period_delta = delta;
            if reg.is_some() {
                if t.period_high < 0 { a = 0.0; b = 0.0; }
                t.period_high = 0;
            } else {
                t.period_high = -1;
            }
            t.period_dirty = false;
        } else if hw_period && t.period_dirty {
            let vib = 1.0 + t.vibrato_scale * lfo.y;
            use crate::devices::ricoh_2a03::period;
            let arp = arp_semitones(t);
            let (mut delta, mut reg) = period::register_shift(pd * pm * vib, hz, alt, arp, period_shift(t));
            // A hardware sweep changes the period without a $4003 write: no phase reset.
            let mut sweeping = false;
            if !alt {
                // While the sweep runs it owns the period (stop writing
                // the pitch); the hardware mute check applies even when disabled.
                if t.sweep.enable && t.sweep.shift != 0 {
                    match (t.sweep_state.reg, reg) {
                        (None, Some(r)) => t.sweep_state.reg = Some(r),
                        (Some(r), _) => {
                            reg = Some(r);
                            sweeping = true;
                        }
                        _ => {}
                    }
                }
                if let Some(r) = reg {
                    if t.sweep.muted(r) {
                        reg = None;
                    } else {
                        delta = period::frequency(r, false) / hz;
                    }
                }
                if reg.is_none() {
                    delta = 0.0;
                }
            }
            t.period_delta = delta;
            // (automatic retrigger): restart the duty sequence on a high-byte write.
            let (reset, high) = period::phase_reset(t.period_high, reg);
            if reset && !alt && !sweeping {
                a = 0.0;
                b = 0.0;
            }
            t.period_high = high;
            t.period_dirty = false;
        }
        let qdelta = t.period_delta;
        let k1 = 1.0 - triangle_dc_track(t.rate.hz);
        let k_decay = triangle_hold_decay(t.rate.hz);
        let k_ac = k_decay;
        for (k, x) in out[offset..offset + segment].iter_mut().enumerate() {
            let vib = 1.0 + t.vibrato_scale * lfo.y;
            let gain = trem.gain(&lfo);
            lfo.step();
            let delta = pd * pm;
            // A gated triangle holds its DAC step; the output chain's AC coupling decays
            // that DC (NESdev hardware high-pass), restored the moment it plays again.
            let tri_hw = hw_period && alt && !cfg!(feature = "pre-e");
            let env = if triangle_gated && tri_hw {
                t.triangle_hold_env = flush(t.triangle_hold_env * k_decay);
                t.triangle_hold_env
            } else { t.triangle_hold_env = 1.0; 1.0 };
            let mut combined = 0.0;
            if delta != 0.0 && (!hw || qdelta != 0.0 || alt) {
                // Fractional edge reconstruction is exclusive to the 2A03
                // hardware path; pre-e and VRC6 keep their exact table lookup.
                let wa = if hw && !vrc6_pulse {
                    t.reconstruction[0].sample(a, if triangle_gated { 0.0 } else { qdelta }, wave)
                } else {
                    wave[(a * len) as usize]
                };
                let wb = if shared_reconstruction { wa } else if hw && !vrc6_pulse {
                    t.reconstruction[1].sample(b, if triangle_gated { 0.0 } else { qdelta * ratio }, wave)
                } else {
                    wave[(b * len) as usize]
                };
                combined = (wa + if ch == 9 { 0.0 } else { wb * sign })
                    * volume
                    * gain
                    * step_volume * level;
                if let Some((u, uf)) = &mut tap {
                    // The hardware channel is oscillator `a` (chorus doubling is not
                    // hardware); its DAC step is a whole 0-15 value.
                    let ideal = wave[(a * len) as usize] - wmin;
                    let wa = wa - wmin;
                    let step = crate::jsmath::js_round(15.0 * ideal / wspan);
                    u[offset + k] = (units * step / 15.0) as f32;
                    uf[offset + k] = (wa * volume * gain * step_volume * level) as f32;
                }
            }
            if nes && !hw {
                t.pulse_fir_history[t.pulse_fir_index] = combined;
                let mut filtered = 0.0;
                let mut idx = t.pulse_fir_index;
                for k in 0..15 {
                    filtered += t.rate.fir[k] * t.pulse_fir_history[idx];
                    idx = if idx == 0 { 14 } else { idx - 1 };
                }
                t.pulse_fir_index = (t.pulse_fir_index + 1) % 15;
                combined = filtered;
            }
            let mut sample = lp.process(combined);
            if tri_hw {
                // Track the level the bus high-pass has settled on while the triangle
                // plays; a gated (halted) triangle decays its held DC toward that level.
                let fu = tap.as_ref().map_or(0.0, |(_, uf)| uf[offset + k] as f64);
                if triangle_gated {
                    sample = t.triangle_dc[0] + (sample - t.triangle_dc[0]) * env;
                    if let Some((_, uf)) = &mut tap {
                        uf[offset + k] = (t.triangle_dc[1] + (fu - t.triangle_dc[1]) * env) as f32;
                    }
                }
                t.triangle_dc[0] += (sample - t.triangle_dc[0]) * k1;
                let fu = tap.as_ref().map_or(0.0, |(_, uf)| uf[offset + k] as f64);
                t.triangle_dc[1] += (fu - t.triangle_dc[1]) * k1;
            }
            if hw_period && alt {
                t.triangle_hold = Some((volume * gain * level, if ch == 9 { 0.0 } else { sign }));
            }
            volume += t.volume_deltas[0];
            let step_delta = if hw { qdelta } else { delta * vib };
            let step_delta = if triangle_gated { 0.0 } else { step_delta };
            a += step_delta;
            if ch != 9 { b += step_delta * ratio; }
            a -= a as i32 as f64;
            b -= b as i32 as f64;
            pd *= t.phase_delta_scale;
            let mut output = sample;
            if vrc6_pulse {
                // VRC6 output chain: AC coupling (the 2A03 bus has its own fixed stage).
                let y = (output - t.hp_in[0]) + k_ac * t.hp_out[0];
                t.hp_in[0] = output;
                t.hp_out[0] = if y.abs() < 1e-30 { 0.0 } else { y };
                output = t.hp_out[0];
            }
            // The 2A03 path has no per-voice HP/FIR/wet-dry; the song's
            // bus filter profile replaces them.
            if nes && !hw {
                if delta != 0.0 {
                    output += t.pulse_transient * volume * gain * step_volume * level;
                }
                t.pulse_transient *= t.rate.fixed[5];
                let mut y = (output - t.hp_in[0]) + t.rate.fixed[4] * t.hp_out[0];
                t.hp_in[0] = output;
                t.hp_out[0] = y;
                if t.rate.hp2 < 0.999999 {
                    let y2 = (y - t.hp_in[1]) + t.rate.hp2 * t.hp_out[1];
                    t.hp_in[1] = y;
                    t.hp_out[1] = y2;
                    y = y2;
                }
                output = output * (1.0 - 0.90) + y * 0.90;
            }
            *x = (*x as f64 + output) as f32;
        }
        offset += segment;
        let released = t.release_age.is_some();
        for j in 0..crate::modulators::sequences::LEGACY_SLOTS {
            t.runners[j].advance(&t.sequences.0[j], segment, released, alt && j == 0);
        }
        if !hw && !cfg!(feature = "pre-e") {
            for j in ARP_SLOTS {
                t.runners[j].advance(&t.sequences.0[j], segment, released, false);
            }
        }
        if vrc6_pulse && alt {
            use crate::modulators::sequences::SAW_HIGH;
            t.runners[SAW_HIGH].advance(&t.sequences.0[SAW_HIGH], segment, released, false);
        }
        if hw {
            // FT-native period pitch: each accumulated step takes effect at the next refresh.
            for j in crate::modulators::sequences::PERIOD_PITCH..=crate::modulators::sequences::PERIOD_HI_PITCH {
                let before = (t.runners[j].step, t.runners[j].acc);
                t.runners[j].advance(&t.sequences.0[j], segment, released, false);
                if (t.runners[j].step, t.runners[j].acc) != before {
                    t.period_dirty = true;
                }
            }
            // Arpeggio steps take effect at the next period refresh.
            for j in ARP_SLOTS {
                // A chord also takes over when a sequence finishes without changing step.
                let chord = t.chord_arp.active();
                let state = |r: &crate::modulators::sequences::Runner| (r.step, r.acc, r.ended, chord && r.finished);
                let before = state(&t.runners[j]);
                t.runners[j].advance(&t.sequences.0[j], segment, released, false);
                if state(&t.runners[j]) != before {
                    t.period_dirty = true;
                }
            }
        }
        if hw {
            let frames = t.period_clock.advance(segment);
            if frames > 0 {
                t.period_dirty = true;
                t.chord_arp.advance(frames);
                // Two half-frame sweep clocks per frame (approximation: both
                // at the frame boundary rather than 8.3 ms apart).
                if hw_period && !alt {
                    let sweep = t.sweep;
                    for _ in 0..2 * frames {
                        t.sweep_state.half_frame(&sweep);
                    }
                }
            }
        }
        if let Some(age) = &mut t.release_age {
            *age += segment;
        }
    }
    if finished_release && hw_period && alt {
        t.triangle_halted = true;
        t.active = true;
        t.phases[0] = a;
        t.phases[1] = b;
        if shared_reconstruction { t.reconstruction[1] = t.reconstruction[0].clone(); }
        lp.end(t);
        let tail_tap = tap.map(|(u, uf)| (&mut u[offset..], &mut uf[offset..]));
        render(t, ins, &mut out[offset..], effect_phase, waves, wave_scale, hw_period, vrc6_pulse, tail_tap);
        return;
    }
    if finished_release {
        t.reset();
        t.active = false;
        return;
    }
    t.phases[0] = a;
    t.phases[1] = b;
    if shared_reconstruction { t.reconstruction[1] = t.reconstruction[0].clone(); }
    lp.end(t);
    // Only marker-bearing voices need a frozen terminal note frame for release.
    if t.has_mod_release && t.active {
        t.phase_deltas[0] = pd / ca;
        t.volume_starts[0] = volume;
    }
}
