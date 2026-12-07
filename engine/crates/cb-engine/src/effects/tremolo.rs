// Per-voice tremolo (gain stage). Depth comes from the legacy `effect` param,
// which it shares with the vibrato note modifier.
use super::lfo::Lfo;
use cb_model::config as c;
use cb_model::legacy::Instrument;

pub const ID: &str = "tremolo";

#[derive(Clone, Copy)]
pub struct Tremolo {
    depth: f64,
}
impl Tremolo {
    #[inline(always)]
    pub fn new(ins: &Instrument) -> Self {
        Self {
            depth: c::effect_tremolos[ins.effect as usize],
        }
    }
    /// Gain at the LFO's current value. Depth 0 gives exactly 1.0.
    #[inline(always)]
    pub fn gain(&self, lfo: &Lfo) -> f64 {
        1.0 + self.depth * (lfo.y - 1.0)
    }
}
