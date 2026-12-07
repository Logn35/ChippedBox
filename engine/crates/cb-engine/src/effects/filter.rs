// Per-voice one-pole low-pass (process stage), one implementation shared by
// every device that hosts it: y += (x - y) * k, then k *= sweep. Pitched
// devices start k from the legacy filter setting and sweep it per note (decay
// filters); drum and 2A03 noise use a fixed k (SWEEP = false). The state `y`
// is the tone's `sample`.
use crate::{devices::NoteCtx, jsmath::pow, tone::Tone};
use cb_model::config as c;

pub const ID: &str = "filter";

#[derive(Clone, Copy)]
pub struct LowPass<const SWEEP: bool> {
    pub y: f64,
    k: f64,
    sweep: f64,
}
impl<const SWEEP: bool> LowPass<SWEEP> {
    #[inline(always)]
    fn new(t: &Tone, k: f64) -> Self {
        Self {
            y: t.sample,
            k,
            sweep: t.filter_scale,
        }
    }
    #[inline(always)]
    pub fn process(&mut self, x: f64) -> f64 {
        self.y += (x - self.y) * self.k;
        if SWEEP {
            self.k *= self.sweep;
        }
        self.y
    }
    #[inline(always)]
    pub fn end(&self, t: &mut Tone) {
        t.sample = self.y;
    }
}
/// Filter on pitched devices: the tone filter times the setting's base, swept.
#[inline(always)]
pub fn pitched(t: &Tone, ins: &cb_model::legacy::Instrument) -> LowPass<true> {
    LowPass::new(t, t.filter * crate::tables::filter_base(ins.filter as usize))
}
/// Fixed filter on drum-channel devices.
#[inline(always)]
pub fn fixed(t: &Tone) -> LowPass<false> {
    LowPass::new(t, t.filter)
}
/// Per-note setup on pitched devices: start value and per-sample sweep of the
/// decay filters over this run.
#[inline(always)]
pub fn note_setup(t: &mut Tone, ctx: &NoteCtx) {
    let f = ctx.ins.filter as usize;
    t.filter = pow(2.0, -c::filter_decays[f] * ctx.seconds * ctx.decay_start);
    let end_filter = pow(2.0, -c::filter_decays[f] * ctx.seconds * ctx.decay_end);
    t.filter_scale = pow(end_filter / t.filter, 1.0 / ctx.n as f64);
}
/// Volume compensation of the filter setting (part of the source volume).
#[inline(always)]
pub fn volume(ins: &cb_model::legacy::Instrument) -> f64 {
    c::filter_volumes[ins.filter as usize]
}
