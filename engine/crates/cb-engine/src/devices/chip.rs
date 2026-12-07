// Chip device: legacy chip wave (bit-exact legacy).
use super::{pitched_source_volume, Device, NoteCtx, RenderCtx};
use crate::effects::{filter, lfo::Lfo, tremolo::Tremolo};
use crate::{tables, tone::Tone};
use cb_model::config as c;
use cb_model::legacy::Instrument;

pub struct Chip;
impl Device for Chip {
    fn source_volume(t: &mut Tone, ctx: &NoteCtx, _: f64, _: f64) -> f64 {
        pitched_source_volume(t, ctx, c::wave_volumes[ctx.ins.wave as usize])
    }
    fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx) {
        render(t, ins, out, r.effect_phase)
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(_: &Instrument) -> usize {
        1
    }
}

pub fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], effect_phase: f64) {
    let mut lfo = Lfo::new(t, effect_phase);
    let trem = Tremolo::new(ins);
    let mut lp = filter::pitched(t, ins);
    let ch = ins.chorus as usize;
    let wave = c::waves[ins.wave as usize];
    let len = wave.len() as f64;
    let ca = tables::chorus_a(ch);
    let cb = tables::chorus_b(ch) * t.harmony_mult;
    let sign = t.harmony_volume_mult * c::chorus_signs[ch];
    if ch == 0 {
        t.phases[1] = t.phases[0];
    }
    let ratio = cb / ca;
    let mut pd = t.phase_deltas[0] * ca;
    let mut vol = t.volume_starts[0];
    let vd = t.volume_deltas[0];
    let mut a = t.phases[0] % 1.0;
    let mut b = t.phases[1] % 1.0;
    for x in out {
        let vib = 1.0 + t.vibrato_scale * lfo.y;
        let gain = trem.gain(&lfo);
        lfo.step();
        let wa = wave[(a * len) as usize];
        let wb = if ch == 9 { 0.0 } else { wave[(b * len) as usize] * sign };
        let sample = lp.process((wa + wb) * vol * gain);
        vol += vd;
        a += pd * vib;
        if ch != 9 { b += pd * vib * ratio; }
        a -= a as i32 as f64;
        b -= b as i32 as f64;
        pd *= t.phase_delta_scale;
        *x = (*x as f64 + sample) as f32;
    }
    t.phases[0] = a;
    t.phases[1] = b;
    lp.end(t);
}
