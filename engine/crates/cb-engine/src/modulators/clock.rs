/// Samples per song tick as an exact ratio `num / den`. The precise-BPM tick grid
/// has fractional ticks (`hz*6000 / (centiBpm*ppb*4)`); `floor-ticks` uses `spa / 1`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TickRate {
    pub num: i64,
    pub den: i64,
}
impl From<u32> for TickRate {
    fn from(spa: u32) -> Self {
        Self { num: i64::from(spa), den: 1 }
    }
}
/// Integer sample clock. The first step lasts `base` samples; carries are
/// applied when scheduling subsequent steps, matching the legacy pulse clock.
#[derive(Clone, Copy, Debug)]
pub struct StepClock {
    base: i64,
    rem: i64,
    den: i64,
    accum: i64,
    countdown: i64,
}
impl StepClock {
    fn new(num: i64, den: i64) -> Self {
        let base = (num / den).max(1);
        Self {
            base,
            rem: num - base * den,
            den,
            accum: 0,
            countdown: base,
        }
    }
    pub fn from_time_us(hz: u32, us: u32) -> Self {
        Self::new(i64::from(hz) * i64::from(us), 1_000_000)
    }
    #[cfg(any(test, feature = "pre-e", feature = "floor-ticks"))]
    pub fn from_ticks(tick: impl Into<TickRate>, n: u8) -> Self {
        let tick = tick.into();
        Self::new(tick.num * i64::from(n), tick.den)
    }
    /// Change the rate while retaining the current step's phase.
    pub(crate) fn set_time_us(&mut self, hz: u32, us: u32) {
        let next = Self::from_time_us(hz, us);
        if self.den != next.den {
            self.accum = 0;
        }
        self.base = next.base;
        self.rem = next.rem;
        self.den = next.den;
    }
    #[cfg(any(test, feature = "pre-e", feature = "floor-ticks"))]
    pub(crate) fn set_ticks(&mut self, tick: TickRate, n: u8) {
        let next = Self::from_ticks(tick, n);
        if self.den != next.den {
            self.accum = 0;
        }
        self.base = next.base;
        self.rem = next.rem;
        self.den = next.den;
    }
    pub fn retrigger(&mut self) {
        self.accum = 0;
        self.countdown = self.base;
    }
    /// Tone reset defers starting the first interval until rendering resumes.
    pub(crate) fn reset(&mut self) {
        self.accum = 0;
        self.countdown = 0;
    }
    pub(crate) fn ensure_started(&mut self) {
        if self.countdown <= 0 {
            self.countdown = self.base.max(1);
        }
    }
    pub fn remaining(&self) -> i64 {
        self.countdown
    }
    #[inline(always)]
    pub fn advance(&mut self, samples: usize) -> usize {
        self.countdown -= samples as i64;
        let mut steps = 0;
        while self.countdown <= 0 {
            steps += 1;
            let mut next = self.base.max(1);
            self.accum += self.rem;
            if self.accum >= self.den {
                self.accum -= self.den;
                next += 1;
            }
            self.countdown += next;
        }
        steps
    }
}
impl Default for StepClock {
    fn default() -> Self {
        let mut clock = Self::from_time_us(44100, 16000);
        clock.reset();
        clock
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn legacy_boundaries() {
        for hz in [44100, 48000, 96000] {
            for &ms in cb_model::config::pulse_tick_ms_options {
                // Old pulse_common clock, copied here as the independent oracle.
                let numerator = hz as i32 * ms as i32;
                let base = (numerator / 1000).max(1);
                let remainder = numerator - base * 1000;
                let mut accum = 0;
                let mut countdown = base;
                let mut clock = StepClock::from_time_us(hz, ms as u32 * 1000);
                let mut boundary = 0i64;
                for step in 0..10_000 {
                    assert_eq!(
                        clock.remaining(),
                        countdown as i64,
                        "{hz} Hz {ms} ms step {step} boundary {boundary}"
                    );
                    boundary += countdown as i64;
                    assert_eq!(clock.advance(countdown as usize), 1);
                    let mut next = base.max(1);
                    accum += remainder;
                    if accum >= 1000 {
                        accum -= 1000;
                        next += 1;
                    }
                    countdown = next;
                }
            }
        }
    }
    /// The 1-frame clock (16 667 us) keeps its remainder exactly. The nominal
    /// NTSC frame is 1/60 s; 16 667 us is 1/59.9988 s (60 steps = 44 100.88 samples at
    /// 44.1 kHz). Boundaries never drift more than one sample from k * hz * 16667 / 1e6.
    #[test]
    fn one_frame_clock_is_exact_over_10000_steps() {
        for hz in [44100u32, 48000, 96000] {
            let mut clock = StepClock::from_time_us(hz, 16667);
            let mut boundary = 0i64;
            for step in 1..=10_000i64 {
                let len = clock.remaining();
                boundary += len;
                assert_eq!(clock.advance(len as usize), 1);
                // Carries apply from the second step on (legacy pulse clock semantics).
                let num = i64::from(hz) * 16667;
                let base = num / 1_000_000;
                assert_eq!(boundary, step * base + (step - 1) * (num - base * 1_000_000) / 1_000_000, "{hz} Hz step {step}");
                let exact = step * num / 1_000_000;
                assert!((boundary - exact).abs() <= 1, "{hz} Hz step {step}: drift");
            }
            // 60 frames are one second to within one sample.
            let sixty = 60 * i64::from(hz) * 16667 / 1_000_000;
            assert!((sixty - i64::from(hz)).abs() <= 1, "{hz}: {sixty}");
        }
    }
    #[test]
    fn ticks_chunks_and_retrigger() {
        let mut clock = StepClock::from_ticks(100, 3);
        assert_eq!(clock.advance(299), 0);
        assert_eq!(clock.advance(601), 3);
        assert_eq!(clock.remaining(), 300);
        clock.advance(7);
        clock.retrigger();
        assert_eq!(clock.remaining(), 300);
    }
    #[test]
    fn rate_change_keeps_phase_and_reset_defers_start() {
        let mut clock = StepClock::from_time_us(44100, 16000);
        clock.advance(705);
        clock.advance(10);
        let remaining = clock.remaining();
        clock.set_time_us(48000, 2000);
        assert_eq!(clock.remaining(), remaining);
        clock.reset();
        clock.ensure_started();
        assert_eq!(clock.remaining(), 96);
    }
}
