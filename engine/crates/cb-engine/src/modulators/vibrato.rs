// MIT. Legacy vibrato depth stage; the sample LFO stays in effects/lfo.rs.
use crate::{tables, tone::Tone};
use cb_model::{config as c, legacy::Instrument};
#[inline(always)]
pub(crate) fn apply(t: &mut Tone, ins: &Instrument, parts_since: i32) {
    t.vibrato_scale = if (parts_since as f64) < c::effect_vibrato_delays[ins.effect as usize] {
        0.0
    } else {
        tables::vibrato(ins.effect as usize)
    };
}
