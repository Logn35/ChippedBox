// FM device: legacy 4-operator FM (bit-exact legacy).
use super::{freq, Device, NoteCtx, RenderCtx};
use crate::{
    compute_tone::operator_envelope,
    effects::{lfo::Lfo, tremolo::Tremolo},
    jsmath::pow,
    tables,
    tone::Tone,
};
use cb_model::config as c;
use cb_model::legacy::Instrument;

pub struct Fm;
impl Device for Fm {
    // Legacy synth.ts computeTone FM branch; operator order and arithmetic unchanged.
    fn params(t: &mut Tone, ctx: &NoteCtx) {
        let NoteCtx {
            s,
            ins,
            pitches,
            note_start,
            parts_since,
            pts,
            pte,
            start,
            stop,
            reset,
            interval_start,
            interval_end,
            env_start,
            env_end,
            trans_start,
            trans_end,
            decay_start,
            decay_end,
            seconds,
            n,
            frame,
            ..
        } = *ctx;
        let (base, scale, damping) = (frame.base, frame.scale, frame.damping);
        let carriers = c::operator_carrier_counts[ins.algorithm as usize] as usize;
        let mut boost = 1.0;
        let mut total = 0.0;
        for i in 0..4 {
            let associated = c::operator_associated_carrier[ins.algorithm as usize][i] as usize - 1;
            let pitch = pitches[if i < pitches.len() {
                i
            } else if associated < pitches.len() {
                associated
            } else {
                0
            }] as f64;
            let op = &ins.operators[i];
            let fi = op.frequency as usize;
            let sp = (pitch + interval_start) * scale + c::operator_carrier_chorus[associated];
            let sf = c::operator_frequencies[fi] * freq(base + sp) + c::operator_hz_offsets[fi];
            t.phase_deltas[i] = sf * (1.0 / t.rate.hz) * 256.0;
            if reset {
                t.reset();
            }
            let curve = tables::operator_amplitude(op.amplitude as usize);
            let mut vs = curve * c::operator_amplitude_signs[fi];
            let mut ve = vs;
            if i < carriers {
                let ep = (pitch + interval_end) * scale;
                vs *= pow(2.0, -sp / damping) * 0.03 * trans_start;
                ve *= pow(2.0, -ep / damping) * 0.03 * trans_end;
                total += curve;
            } else {
                vs *= 256.0 * 1.5;
                ve *= 256.0 * 1.5;
                boost *= 1.0 - (op.amplitude as f64 / 15.0).min(1.0);
            }
            let part_start = note_start as f64 + pts + (pte - pts) * start;
            let part_end = note_start as f64 + pts + (pte - pts) * stop;
            vs *= operator_envelope(
                op.envelope,
                seconds * decay_start,
                (1.0 / s.parts_per_beat as f64) * part_start,
                env_start,
            );
            ve *= operator_envelope(
                op.envelope,
                seconds * decay_end,
                (1.0 / s.parts_per_beat as f64) * part_end,
                env_end,
            );
            t.volume_starts[i] = vs;
            t.volume_deltas[i] = (ve - vs) / n as f64;
        }
        let amplitude = 256.0 * 0.3 * ins.feedback_amplitude as f64 / 15.0;
        let part_start = note_start as f64 + pts + (pte - pts) * start;
        let part_end = note_start as f64 + pts + (pte - pts) * stop;
        t.feedback_mult = amplitude
            * operator_envelope(
                ins.feedback_envelope,
                seconds * decay_start,
                (1.0 / s.parts_per_beat as f64) * part_start,
                env_start,
            );
        let fe = amplitude
            * operator_envelope(
                ins.feedback_envelope,
                seconds * decay_end,
                (1.0 / s.parts_per_beat as f64) * part_end,
                env_end,
            );
        t.feedback_delta = (fe - t.feedback_mult) / n as f64;
        boost *= 1.0 - ins.feedback_amplitude as f64 / 15.0;
        boost *= 1.0 - ((total - 1.0).max(0.0) / 2.0).min(1.0);
        for i in 0..carriers {
            t.volume_starts[i] *= 1.0 + boost * 3.0;
            t.volume_deltas[i] *= 1.0 + boost * 3.0;
        }
        t.phase_delta_scale = pow(
            2.0,
            ((interval_end - interval_start) * scale / 12.0) / n as f64,
        );
        t.vibrato_scale = if (parts_since as f64) < c::effect_vibrato_delays[ins.effect as usize] {
            0.0
        } else {
            tables::vibrato(ins.effect as usize)
        };
    }
    fn source_volume(_: &mut Tone, _: &NoteCtx, _: f64, _: f64) -> f64 {
        unreachable!("FM overrides params")
    }
    fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx) {
        render(t, ins, out, r.effect_phase)
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(_: &Instrument) -> usize {
        2
    }
}
// Legacy generated source, synth.ts:4198 and 4601. Operators run 4 -> 1.
fn kernel<const A: usize, const F: usize>(
    t: &mut Tone,
    ins: &Instrument,
    out: &mut [f32],
    effect_phase: f64,
) {
    let mut lfo = Lfo::new(t, effect_phase);
    let trem = Tremolo::new(ins);
    let mut phase = t.phases.map(|x| ((x % 1.0) + 1000.0) * 256.0);
    let mut pd = t.phase_deltas;
    let mut mult = t.volume_starts;
    let mut outputs = t.feedback_outputs;
    let mut feedback = t.feedback_mult;
    let mut sample = t.sample;
    for x in out {
        let vib = 1.0 + t.vibrato_scale * lfo.y;
        let gain = trem.gain(&lfo);
        lfo.step();
        let mut scaled = [0.0; 4];
        for j in (0..4).rev() {
            let mut mix = phase[j];
            for &m in c::operator_modulated_by[A][j] {
                mix += scaled[m as usize - 1];
            }
            let sources = c::operator_feedback_indices[F][j];
            if !sources.is_empty() {
                let mut sum = outputs[sources[0] as usize - 1];
                for &m in &sources[1..] {
                    sum += outputs[m as usize - 1];
                }
                mix += feedback * sum;
            }
            let int = mix as i32;
            let idx = (int & 255) as usize;
            let s = tables::sine(idx);
            outputs[j] = s + (tables::sine(idx + 1) - s) * (mix - int as f64);
            scaled[j] = mult[j] * outputs[j];
        }
        let mut sum = scaled[0];
        for j in 1..c::operator_carrier_counts[A] as usize {
            sum += scaled[j];
        }
        sample = gain * sum;
        feedback += t.feedback_delta;
        for j in 0..4 {
            mult[j] += t.volume_deltas[j];
            phase[j] += pd[j] * vib;
            pd[j] *= t.phase_delta_scale;
        }
        *x = (*x as f64 + sample) as f32;
    }
    t.phases = phase.map(|x| x / 256.0);
    t.feedback_outputs = outputs;
    t.sample = sample;
}
pub fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], effect_phase: f64) {
    match (ins.algorithm, ins.feedback_type) {
        (0, 0) => kernel::<0, 0>(t, ins, out, effect_phase),
        (0, 1) => kernel::<0, 1>(t, ins, out, effect_phase),
        (0, 2) => kernel::<0, 2>(t, ins, out, effect_phase),
        (0, 3) => kernel::<0, 3>(t, ins, out, effect_phase),
        (0, 4) => kernel::<0, 4>(t, ins, out, effect_phase),
        (0, 5) => kernel::<0, 5>(t, ins, out, effect_phase),
        (0, 6) => kernel::<0, 6>(t, ins, out, effect_phase),
        (0, 7) => kernel::<0, 7>(t, ins, out, effect_phase),
        (0, 8) => kernel::<0, 8>(t, ins, out, effect_phase),
        (0, 9) => kernel::<0, 9>(t, ins, out, effect_phase),
        (0, 10) => kernel::<0, 10>(t, ins, out, effect_phase),
        (0, 11) => kernel::<0, 11>(t, ins, out, effect_phase),
        (0, 12) => kernel::<0, 12>(t, ins, out, effect_phase),
        (0, 13) => kernel::<0, 13>(t, ins, out, effect_phase),
        (0, 14) => kernel::<0, 14>(t, ins, out, effect_phase),
        (0, 15) => kernel::<0, 15>(t, ins, out, effect_phase),
        (0, 16) => kernel::<0, 16>(t, ins, out, effect_phase),
        (0, 17) => kernel::<0, 17>(t, ins, out, effect_phase),
        (1, 0) => kernel::<1, 0>(t, ins, out, effect_phase),
        (1, 1) => kernel::<1, 1>(t, ins, out, effect_phase),
        (1, 2) => kernel::<1, 2>(t, ins, out, effect_phase),
        (1, 3) => kernel::<1, 3>(t, ins, out, effect_phase),
        (1, 4) => kernel::<1, 4>(t, ins, out, effect_phase),
        (1, 5) => kernel::<1, 5>(t, ins, out, effect_phase),
        (1, 6) => kernel::<1, 6>(t, ins, out, effect_phase),
        (1, 7) => kernel::<1, 7>(t, ins, out, effect_phase),
        (1, 8) => kernel::<1, 8>(t, ins, out, effect_phase),
        (1, 9) => kernel::<1, 9>(t, ins, out, effect_phase),
        (1, 10) => kernel::<1, 10>(t, ins, out, effect_phase),
        (1, 11) => kernel::<1, 11>(t, ins, out, effect_phase),
        (1, 12) => kernel::<1, 12>(t, ins, out, effect_phase),
        (1, 13) => kernel::<1, 13>(t, ins, out, effect_phase),
        (1, 14) => kernel::<1, 14>(t, ins, out, effect_phase),
        (1, 15) => kernel::<1, 15>(t, ins, out, effect_phase),
        (1, 16) => kernel::<1, 16>(t, ins, out, effect_phase),
        (1, 17) => kernel::<1, 17>(t, ins, out, effect_phase),
        (2, 0) => kernel::<2, 0>(t, ins, out, effect_phase),
        (2, 1) => kernel::<2, 1>(t, ins, out, effect_phase),
        (2, 2) => kernel::<2, 2>(t, ins, out, effect_phase),
        (2, 3) => kernel::<2, 3>(t, ins, out, effect_phase),
        (2, 4) => kernel::<2, 4>(t, ins, out, effect_phase),
        (2, 5) => kernel::<2, 5>(t, ins, out, effect_phase),
        (2, 6) => kernel::<2, 6>(t, ins, out, effect_phase),
        (2, 7) => kernel::<2, 7>(t, ins, out, effect_phase),
        (2, 8) => kernel::<2, 8>(t, ins, out, effect_phase),
        (2, 9) => kernel::<2, 9>(t, ins, out, effect_phase),
        (2, 10) => kernel::<2, 10>(t, ins, out, effect_phase),
        (2, 11) => kernel::<2, 11>(t, ins, out, effect_phase),
        (2, 12) => kernel::<2, 12>(t, ins, out, effect_phase),
        (2, 13) => kernel::<2, 13>(t, ins, out, effect_phase),
        (2, 14) => kernel::<2, 14>(t, ins, out, effect_phase),
        (2, 15) => kernel::<2, 15>(t, ins, out, effect_phase),
        (2, 16) => kernel::<2, 16>(t, ins, out, effect_phase),
        (2, 17) => kernel::<2, 17>(t, ins, out, effect_phase),
        (3, 0) => kernel::<3, 0>(t, ins, out, effect_phase),
        (3, 1) => kernel::<3, 1>(t, ins, out, effect_phase),
        (3, 2) => kernel::<3, 2>(t, ins, out, effect_phase),
        (3, 3) => kernel::<3, 3>(t, ins, out, effect_phase),
        (3, 4) => kernel::<3, 4>(t, ins, out, effect_phase),
        (3, 5) => kernel::<3, 5>(t, ins, out, effect_phase),
        (3, 6) => kernel::<3, 6>(t, ins, out, effect_phase),
        (3, 7) => kernel::<3, 7>(t, ins, out, effect_phase),
        (3, 8) => kernel::<3, 8>(t, ins, out, effect_phase),
        (3, 9) => kernel::<3, 9>(t, ins, out, effect_phase),
        (3, 10) => kernel::<3, 10>(t, ins, out, effect_phase),
        (3, 11) => kernel::<3, 11>(t, ins, out, effect_phase),
        (3, 12) => kernel::<3, 12>(t, ins, out, effect_phase),
        (3, 13) => kernel::<3, 13>(t, ins, out, effect_phase),
        (3, 14) => kernel::<3, 14>(t, ins, out, effect_phase),
        (3, 15) => kernel::<3, 15>(t, ins, out, effect_phase),
        (3, 16) => kernel::<3, 16>(t, ins, out, effect_phase),
        (3, 17) => kernel::<3, 17>(t, ins, out, effect_phase),
        (4, 0) => kernel::<4, 0>(t, ins, out, effect_phase),
        (4, 1) => kernel::<4, 1>(t, ins, out, effect_phase),
        (4, 2) => kernel::<4, 2>(t, ins, out, effect_phase),
        (4, 3) => kernel::<4, 3>(t, ins, out, effect_phase),
        (4, 4) => kernel::<4, 4>(t, ins, out, effect_phase),
        (4, 5) => kernel::<4, 5>(t, ins, out, effect_phase),
        (4, 6) => kernel::<4, 6>(t, ins, out, effect_phase),
        (4, 7) => kernel::<4, 7>(t, ins, out, effect_phase),
        (4, 8) => kernel::<4, 8>(t, ins, out, effect_phase),
        (4, 9) => kernel::<4, 9>(t, ins, out, effect_phase),
        (4, 10) => kernel::<4, 10>(t, ins, out, effect_phase),
        (4, 11) => kernel::<4, 11>(t, ins, out, effect_phase),
        (4, 12) => kernel::<4, 12>(t, ins, out, effect_phase),
        (4, 13) => kernel::<4, 13>(t, ins, out, effect_phase),
        (4, 14) => kernel::<4, 14>(t, ins, out, effect_phase),
        (4, 15) => kernel::<4, 15>(t, ins, out, effect_phase),
        (4, 16) => kernel::<4, 16>(t, ins, out, effect_phase),
        (4, 17) => kernel::<4, 17>(t, ins, out, effect_phase),
        (5, 0) => kernel::<5, 0>(t, ins, out, effect_phase),
        (5, 1) => kernel::<5, 1>(t, ins, out, effect_phase),
        (5, 2) => kernel::<5, 2>(t, ins, out, effect_phase),
        (5, 3) => kernel::<5, 3>(t, ins, out, effect_phase),
        (5, 4) => kernel::<5, 4>(t, ins, out, effect_phase),
        (5, 5) => kernel::<5, 5>(t, ins, out, effect_phase),
        (5, 6) => kernel::<5, 6>(t, ins, out, effect_phase),
        (5, 7) => kernel::<5, 7>(t, ins, out, effect_phase),
        (5, 8) => kernel::<5, 8>(t, ins, out, effect_phase),
        (5, 9) => kernel::<5, 9>(t, ins, out, effect_phase),
        (5, 10) => kernel::<5, 10>(t, ins, out, effect_phase),
        (5, 11) => kernel::<5, 11>(t, ins, out, effect_phase),
        (5, 12) => kernel::<5, 12>(t, ins, out, effect_phase),
        (5, 13) => kernel::<5, 13>(t, ins, out, effect_phase),
        (5, 14) => kernel::<5, 14>(t, ins, out, effect_phase),
        (5, 15) => kernel::<5, 15>(t, ins, out, effect_phase),
        (5, 16) => kernel::<5, 16>(t, ins, out, effect_phase),
        (5, 17) => kernel::<5, 17>(t, ins, out, effect_phase),
        (6, 0) => kernel::<6, 0>(t, ins, out, effect_phase),
        (6, 1) => kernel::<6, 1>(t, ins, out, effect_phase),
        (6, 2) => kernel::<6, 2>(t, ins, out, effect_phase),
        (6, 3) => kernel::<6, 3>(t, ins, out, effect_phase),
        (6, 4) => kernel::<6, 4>(t, ins, out, effect_phase),
        (6, 5) => kernel::<6, 5>(t, ins, out, effect_phase),
        (6, 6) => kernel::<6, 6>(t, ins, out, effect_phase),
        (6, 7) => kernel::<6, 7>(t, ins, out, effect_phase),
        (6, 8) => kernel::<6, 8>(t, ins, out, effect_phase),
        (6, 9) => kernel::<6, 9>(t, ins, out, effect_phase),
        (6, 10) => kernel::<6, 10>(t, ins, out, effect_phase),
        (6, 11) => kernel::<6, 11>(t, ins, out, effect_phase),
        (6, 12) => kernel::<6, 12>(t, ins, out, effect_phase),
        (6, 13) => kernel::<6, 13>(t, ins, out, effect_phase),
        (6, 14) => kernel::<6, 14>(t, ins, out, effect_phase),
        (6, 15) => kernel::<6, 15>(t, ins, out, effect_phase),
        (6, 16) => kernel::<6, 16>(t, ins, out, effect_phase),
        (6, 17) => kernel::<6, 17>(t, ins, out, effect_phase),
        (7, 0) => kernel::<7, 0>(t, ins, out, effect_phase),
        (7, 1) => kernel::<7, 1>(t, ins, out, effect_phase),
        (7, 2) => kernel::<7, 2>(t, ins, out, effect_phase),
        (7, 3) => kernel::<7, 3>(t, ins, out, effect_phase),
        (7, 4) => kernel::<7, 4>(t, ins, out, effect_phase),
        (7, 5) => kernel::<7, 5>(t, ins, out, effect_phase),
        (7, 6) => kernel::<7, 6>(t, ins, out, effect_phase),
        (7, 7) => kernel::<7, 7>(t, ins, out, effect_phase),
        (7, 8) => kernel::<7, 8>(t, ins, out, effect_phase),
        (7, 9) => kernel::<7, 9>(t, ins, out, effect_phase),
        (7, 10) => kernel::<7, 10>(t, ins, out, effect_phase),
        (7, 11) => kernel::<7, 11>(t, ins, out, effect_phase),
        (7, 12) => kernel::<7, 12>(t, ins, out, effect_phase),
        (7, 13) => kernel::<7, 13>(t, ins, out, effect_phase),
        (7, 14) => kernel::<7, 14>(t, ins, out, effect_phase),
        (7, 15) => kernel::<7, 15>(t, ins, out, effect_phase),
        (7, 16) => kernel::<7, 16>(t, ins, out, effect_phase),
        (7, 17) => kernel::<7, 17>(t, ins, out, effect_phase),
        (8, 0) => kernel::<8, 0>(t, ins, out, effect_phase),
        (8, 1) => kernel::<8, 1>(t, ins, out, effect_phase),
        (8, 2) => kernel::<8, 2>(t, ins, out, effect_phase),
        (8, 3) => kernel::<8, 3>(t, ins, out, effect_phase),
        (8, 4) => kernel::<8, 4>(t, ins, out, effect_phase),
        (8, 5) => kernel::<8, 5>(t, ins, out, effect_phase),
        (8, 6) => kernel::<8, 6>(t, ins, out, effect_phase),
        (8, 7) => kernel::<8, 7>(t, ins, out, effect_phase),
        (8, 8) => kernel::<8, 8>(t, ins, out, effect_phase),
        (8, 9) => kernel::<8, 9>(t, ins, out, effect_phase),
        (8, 10) => kernel::<8, 10>(t, ins, out, effect_phase),
        (8, 11) => kernel::<8, 11>(t, ins, out, effect_phase),
        (8, 12) => kernel::<8, 12>(t, ins, out, effect_phase),
        (8, 13) => kernel::<8, 13>(t, ins, out, effect_phase),
        (8, 14) => kernel::<8, 14>(t, ins, out, effect_phase),
        (8, 15) => kernel::<8, 15>(t, ins, out, effect_phase),
        (8, 16) => kernel::<8, 16>(t, ins, out, effect_phase),
        (8, 17) => kernel::<8, 17>(t, ins, out, effect_phase),
        (9, 0) => kernel::<9, 0>(t, ins, out, effect_phase),
        (9, 1) => kernel::<9, 1>(t, ins, out, effect_phase),
        (9, 2) => kernel::<9, 2>(t, ins, out, effect_phase),
        (9, 3) => kernel::<9, 3>(t, ins, out, effect_phase),
        (9, 4) => kernel::<9, 4>(t, ins, out, effect_phase),
        (9, 5) => kernel::<9, 5>(t, ins, out, effect_phase),
        (9, 6) => kernel::<9, 6>(t, ins, out, effect_phase),
        (9, 7) => kernel::<9, 7>(t, ins, out, effect_phase),
        (9, 8) => kernel::<9, 8>(t, ins, out, effect_phase),
        (9, 9) => kernel::<9, 9>(t, ins, out, effect_phase),
        (9, 10) => kernel::<9, 10>(t, ins, out, effect_phase),
        (9, 11) => kernel::<9, 11>(t, ins, out, effect_phase),
        (9, 12) => kernel::<9, 12>(t, ins, out, effect_phase),
        (9, 13) => kernel::<9, 13>(t, ins, out, effect_phase),
        (9, 14) => kernel::<9, 14>(t, ins, out, effect_phase),
        (9, 15) => kernel::<9, 15>(t, ins, out, effect_phase),
        (9, 16) => kernel::<9, 16>(t, ins, out, effect_phase),
        (9, 17) => kernel::<9, 17>(t, ins, out, effect_phase),
        (10, 0) => kernel::<10, 0>(t, ins, out, effect_phase),
        (10, 1) => kernel::<10, 1>(t, ins, out, effect_phase),
        (10, 2) => kernel::<10, 2>(t, ins, out, effect_phase),
        (10, 3) => kernel::<10, 3>(t, ins, out, effect_phase),
        (10, 4) => kernel::<10, 4>(t, ins, out, effect_phase),
        (10, 5) => kernel::<10, 5>(t, ins, out, effect_phase),
        (10, 6) => kernel::<10, 6>(t, ins, out, effect_phase),
        (10, 7) => kernel::<10, 7>(t, ins, out, effect_phase),
        (10, 8) => kernel::<10, 8>(t, ins, out, effect_phase),
        (10, 9) => kernel::<10, 9>(t, ins, out, effect_phase),
        (10, 10) => kernel::<10, 10>(t, ins, out, effect_phase),
        (10, 11) => kernel::<10, 11>(t, ins, out, effect_phase),
        (10, 12) => kernel::<10, 12>(t, ins, out, effect_phase),
        (10, 13) => kernel::<10, 13>(t, ins, out, effect_phase),
        (10, 14) => kernel::<10, 14>(t, ins, out, effect_phase),
        (10, 15) => kernel::<10, 15>(t, ins, out, effect_phase),
        (10, 16) => kernel::<10, 16>(t, ins, out, effect_phase),
        (10, 17) => kernel::<10, 17>(t, ins, out, effect_phase),
        (11, 0) => kernel::<11, 0>(t, ins, out, effect_phase),
        (11, 1) => kernel::<11, 1>(t, ins, out, effect_phase),
        (11, 2) => kernel::<11, 2>(t, ins, out, effect_phase),
        (11, 3) => kernel::<11, 3>(t, ins, out, effect_phase),
        (11, 4) => kernel::<11, 4>(t, ins, out, effect_phase),
        (11, 5) => kernel::<11, 5>(t, ins, out, effect_phase),
        (11, 6) => kernel::<11, 6>(t, ins, out, effect_phase),
        (11, 7) => kernel::<11, 7>(t, ins, out, effect_phase),
        (11, 8) => kernel::<11, 8>(t, ins, out, effect_phase),
        (11, 9) => kernel::<11, 9>(t, ins, out, effect_phase),
        (11, 10) => kernel::<11, 10>(t, ins, out, effect_phase),
        (11, 11) => kernel::<11, 11>(t, ins, out, effect_phase),
        (11, 12) => kernel::<11, 12>(t, ins, out, effect_phase),
        (11, 13) => kernel::<11, 13>(t, ins, out, effect_phase),
        (11, 14) => kernel::<11, 14>(t, ins, out, effect_phase),
        (11, 15) => kernel::<11, 15>(t, ins, out, effect_phase),
        (11, 16) => kernel::<11, 16>(t, ins, out, effect_phase),
        (11, 17) => kernel::<11, 17>(t, ins, out, effect_phase),
        (12, 0) => kernel::<12, 0>(t, ins, out, effect_phase),
        (12, 1) => kernel::<12, 1>(t, ins, out, effect_phase),
        (12, 2) => kernel::<12, 2>(t, ins, out, effect_phase),
        (12, 3) => kernel::<12, 3>(t, ins, out, effect_phase),
        (12, 4) => kernel::<12, 4>(t, ins, out, effect_phase),
        (12, 5) => kernel::<12, 5>(t, ins, out, effect_phase),
        (12, 6) => kernel::<12, 6>(t, ins, out, effect_phase),
        (12, 7) => kernel::<12, 7>(t, ins, out, effect_phase),
        (12, 8) => kernel::<12, 8>(t, ins, out, effect_phase),
        (12, 9) => kernel::<12, 9>(t, ins, out, effect_phase),
        (12, 10) => kernel::<12, 10>(t, ins, out, effect_phase),
        (12, 11) => kernel::<12, 11>(t, ins, out, effect_phase),
        (12, 12) => kernel::<12, 12>(t, ins, out, effect_phase),
        (12, 13) => kernel::<12, 13>(t, ins, out, effect_phase),
        (12, 14) => kernel::<12, 14>(t, ins, out, effect_phase),
        (12, 15) => kernel::<12, 15>(t, ins, out, effect_phase),
        (12, 16) => kernel::<12, 16>(t, ins, out, effect_phase),
        (12, 17) => kernel::<12, 17>(t, ins, out, effect_phase),
        _ => unreachable!(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn all_algorithm_feedback_pairs_match_generated_legacy() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../../tests/engine-parity/fixtures");
        for algorithm in 0..13 {
            for feedback in 0..18 {
                let mut ins = Instrument::default();
                ins.instrument_type = 1;
                ins.algorithm = algorithm;
                ins.feedback_type = feedback;
                ins.effect = 3;
                let mut t = Tone::default();
                t.phases = [0.125, 0.25, 0.375, 0.5];
                t.phase_deltas = [0.75, 1.25, 2.5, 3.75];
                t.volume_starts = [0.1, 0.2, 30.0, 50.0];
                t.volume_deltas = [-0.0001, 0.0002, 0.001, -0.002];
                t.feedback_outputs = [0.1, -0.2, 0.3, -0.4];
                t.feedback_mult = 3.5;
                t.feedback_delta = 0.001;
                t.phase_delta_scale = 1.00001;
                t.vibrato_scale = 0.012;
                let mut data = [0.0; 257];
                render(&mut t, &ins, &mut data[..127], 0.75);
                render(&mut t, &ins, &mut data[127..], 1.25);
                let expected = std::fs::read(dir.join(format!("fm-{algorithm}-{feedback}.bin")))
                    .expect("run dump-fixtures.cjs");
                let got: Vec<_> = data.iter().flat_map(|x| x.to_le_bytes()).collect();
                let first = got.iter().zip(&expected).position(|(a, b)| a != b);
                assert_eq!(first, None, "algorithm {algorithm}, feedback {feedback}");
                assert_eq!(got.len(), expected.len());
            }
        }
    }
}
