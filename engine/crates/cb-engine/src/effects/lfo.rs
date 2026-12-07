// Shared effect LFO: the legacy per-block sine recurrence that drives vibrato
// (note modifier) and tremolo (effect). y[n+1] = 2cos(w)*y[n] - y[n-1].
use crate::{jsmath::sin, tone::Tone};

#[derive(Clone, Copy)]
pub struct Lfo {
    pub y: f64,
    prev: f64,
    k: f64,
}
impl Lfo {
    #[inline(always)]
    pub fn new(t: &Tone, effect_phase: f64) -> Self {
        Self {
            y: sin(effect_phase),
            prev: sin(effect_phase - t.rate.fixed[0]),
            k: t.rate.fixed[1],
        }
    }
    #[inline(always)]
    pub fn step(&mut self) {
        let temp = self.y;
        self.y = self.k * self.y - self.prev;
        self.prev = temp;
    }
}
