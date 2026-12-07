// MIT. the 2A03 pulse sweep unit [NESdev APU Sweep].
// Each half frame the divider is clocked; when it reaches 0 with the sweep enabled,
// a non-zero shift and the channel not muted, the period becomes the target
// t Â± (t >> shift). Pulse 1 negates in ones' complement (âˆ’c âˆ’ 1), pulse 2 in two's
// complement (âˆ’c). The channel is muted when t < 8 or the target exceeds $7FF, even
// with the sweep disabled; the default negate flag ($08 when no
// sweep is used) keeps that from muting low notes.
use super::period::{MAX_PERIOD, PULSE_MIN_PERIOD};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sweep {
    pub enable: bool,
    /// Divider period P (0-7): the sweep acts every P + 1 half frames.
    pub period: u8,
    pub shift: u8,
    pub negate: bool,
    /// Pulse 1 semantics (ones' complement negate) when true; pulse 2 otherwise.
    pub ones: bool,
}
impl Default for Sweep {
    fn default() -> Self {
        Self { enable: false, period: 0, shift: 0, negate: true, ones: true }
    }
}
impl Sweep {
    pub fn from_state(s: &cb_model::DeviceState) -> Self {
        use cb_model::ParamValue::{Bool, Int};
        let int = |id: &str, d: i32| match s.get(id) { Some(Int(v)) => *v, _ => d };
        let bool = |id: &str, d: bool| match s.get(id) { Some(Bool(v)) => *v, _ => d };
        let d = Self::default();
        Self {
            enable: bool("sweep_enable", d.enable),
            period: int("sweep_period", 0).clamp(0, 7) as u8,
            shift: int("sweep_shift", 0).clamp(0, 7) as u8,
            negate: bool("sweep_negate", d.negate),
            ones: int("sweep_channel", 0) == 0,
        }
    }
    #[inline]
    pub fn target(&self, t: i32) -> i32 {
        let c = t >> self.shift;
        if self.negate {
            t - c - self.ones as i32
        } else {
            t + c
        }
    }
    /// Hardware muting, independent of `enable`.
    #[inline]
    pub fn muted(&self, t: i32) -> bool {
        t < PULSE_MIN_PERIOD || self.target(t) > MAX_PERIOD
    }
}
/// Divider state of one voice.
#[derive(Clone, Copy, Debug, Default)]
pub struct SweepState {
    /// The swept period register once the sweep has started (None: follow pitch).
    pub reg: Option<i32>,
    pub divider: u8,
    pub reload: bool,
}
impl SweepState {
    /// A note start writes $4001: reload the divider and follow the new pitch.
    pub fn note_on(&mut self) {
        *self = Self { reg: None, divider: 0, reload: true };
    }
    /// One half-frame clock. Returns true when the period register changed.
    pub fn half_frame(&mut self, s: &Sweep) -> bool {
        let mut changed = false;
        if let Some(t) = self.reg {
            if self.divider == 0 && s.enable && s.shift != 0 && !s.muted(t) {
                let next = s.target(t);
                changed = next != t;
                self.reg = Some(next);
            }
        }
        if self.divider == 0 || self.reload {
            self.divider = s.period;
            self.reload = false;
        } else {
            self.divider -= 1;
        }
        changed
    }
}
pub type SweepTable = Vec<Vec<Sweep>>;
pub fn table(song: &cb_model::Song) -> SweepTable {
    song.channels
        .iter()
        .map(|c| c.instruments.iter().map(|i| Sweep::from_state(&i.state)).collect())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run(s: Sweep, start: i32, halves: usize) -> Vec<i32> {
        let mut st = SweepState::default();
        st.note_on();
        st.reg = Some(start);
        (0..halves).map(|_| { st.half_frame(&s); st.reg.unwrap() }).collect()
    }
    #[test]
    fn target_sequences_match_hand_computed_tables() {
        // Up-sweep (negate), shift 1, P = 0: acts every half frame.
        let s = Sweep { enable: true, period: 0, shift: 1, negate: true, ones: true };
        // 400 -> 400-200-1=199 -> 199-99-1=99 -> 99-49-1=49 -> 49-24-1=24 -> 24-12-1=11 -> 11-5-1=5
        // 5 is < 8: muted, so the period stays.
        assert_eq!(run(s, 400, 8), vec![199, 99, 49, 24, 11, 5, 5, 5]);
        // Pulse 2 (two's complement): 400 -> 200 -> 100 -> 50 -> 25 -> 13 -> 7 (muted, stays)
        let s2 = Sweep { ones: false, ..s };
        assert_eq!(run(s2, 400, 8), vec![200, 100, 50, 25, 13, 7, 7, 7]);
        // Down-sweep, shift 2, P = 1: acts every second half frame (reload on note start).
        let d = Sweep { enable: true, period: 1, shift: 2, negate: false, ones: true };
        // 0x100 -> +0x40 = 0x140 -> +0x50 = 0x190 -> +0x64 = 0x1F4
        assert_eq!(run(d, 0x100, 6), vec![0x140, 0x140, 0x190, 0x190, 0x1F4, 0x1F4]);
    }
    #[test]
    fn muting_applies_even_when_disabled() {
        let off = Sweep { enable: false, negate: false, shift: 0, ..Sweep::default() };
        // Shift 0, no negate: target 2t > $7FF mutes t >= $400.
        assert!(off.muted(0x400) && !off.muted(0x3FF));
        assert!(off.muted(7) && !off.muted(8));
        // The default ($08) never mutes in range.
        let d = Sweep::default();
        assert!((8..=MAX_PERIOD).all(|t| !d.muted(t)));
        // An up-sweep that would overflow mutes and stops changing the period.
        let up = Sweep { enable: true, period: 0, shift: 1, negate: false, ones: true };
        assert!(up.muted(0x600));
        assert_eq!(run(up, 0x600, 3), vec![0x600, 0x600, 0x600]);
        // Disabled or shift 0: the period never changes.
        assert_eq!(run(Sweep { enable: false, shift: 3, ..up }, 0x200, 4), vec![0x200; 4]);
        assert_eq!(run(Sweep { shift: 0, negate: true, ..up }, 0x200, 4), vec![0x200; 4]);
    }
    #[test]
    fn pulse_one_and_two_negate_differ_by_one() {
        for t in [8, 100, 0x3FF, 0x7FF] {
            for shift in 0..8 {
                let a = Sweep { enable: true, period: 0, shift, negate: true, ones: true };
                let b = Sweep { ones: false, ..a };
                assert_eq!(a.target(t), b.target(t) - 1);
            }
        }
    }
}
