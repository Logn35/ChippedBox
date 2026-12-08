// MIT. Pitch shift and detune (modern BeepBox synth.ts `computeTone`): static
// offsets added to the note interval after slides and before the frequency,
// hardware period or noise period is derived from it. The start and end are
// offset separately, so an envelope target can scale each one later.
use cb_model::{DeviceState, ParamValue};

pub const SHIFT_ID: &str = "pitch_shift";
pub const DETUNE_ID: &str = "detune";

/// BeepBox `justIntonationSemitones`, as frequency ratios.
const JUST_RATIOS: [f64; 25] = [
    1.0 / 2.0, 8.0 / 15.0, 9.0 / 16.0, 3.0 / 5.0, 5.0 / 8.0, 2.0 / 3.0, 32.0 / 45.0, 3.0 / 4.0,
    4.0 / 5.0, 5.0 / 6.0, 8.0 / 9.0, 15.0 / 16.0, 1.0, 16.0 / 15.0, 9.0 / 8.0, 6.0 / 5.0,
    5.0 / 4.0, 4.0 / 3.0, 45.0 / 32.0, 3.0 / 2.0, 8.0 / 5.0, 5.0 / 3.0, 16.0 / 9.0, 15.0 / 8.0, 2.0,
];

/// One instrument's offsets. Zero means the effect is off.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct PitchOffset {
    /// Pitch shift in true semitones.
    pub shift: f64,
    /// Detune in cents.
    pub cents: f64,
}

/// The stored value, unless the descriptor's `enabled_when` excludes the instrument.
fn setting(state: &DeviceState, id: &str) -> Option<i32> {
    let effect = cb_devices::registry().effects.iter().find(|e| e.id == id)?;
    if let Some(cond) = &effect.enabled_when {
        if let Some(ParamValue::Int(v)) = state.get(&cond.param) {
            if !cond.values.contains(v) {
                return None;
            }
        }
    }
    match state.get(id) {
        Some(ParamValue::Int(v)) => Some(*v),
        _ => None,
    }
}

impl PitchOffset {
    pub fn from_state(state: &DeviceState) -> Self {
        use cb_devices::effects::{detune, pitch_shift};
        Self {
            shift: setting(state, SHIFT_ID).map_or(0.0, |v| {
                let ratio = JUST_RATIOS[v.clamp(0, pitch_shift::RANGE - 1) as usize];
                libm::log2(ratio) * 12.0
            }),
            cents: setting(state, DETUNE_ID)
                .map_or(0.0, |v| (v - detune::CENTER) as f64),
        }
    }

    /// Offset the note interval. As in BeepBox, the shift is divided by the voice's
    /// interval scale (true semitones on noise too) while detune is not.
    #[inline]
    pub fn apply(&self, scale: f64, start: f64, end: f64) -> (f64, f64) {
        if self.shift == 0.0 && self.cents == 0.0 {
            return (start, end);
        }
        let shift = self.shift / scale;
        let detune = self.cents * 12.0 / (12.0 * 100.0);
        (start + shift + detune, end + shift + detune)
    }
}

pub type PitchTable = Vec<Vec<PitchOffset>>;

pub fn table(song: &cb_model::Song) -> PitchTable {
    song.channels
        .iter()
        .map(|c| c.instruments.iter().map(|i| PitchOffset::from_state(&i.state)).collect())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(device: u16, params: &[(&str, i32)]) -> DeviceState {
        let mut s = DeviceState::new(device);
        for (id, v) in params {
            s.set(id, ParamValue::Int(*v)).unwrap();
        }
        s
    }

    #[test]
    fn defaults_are_off_on_every_host() {
        for device in 1..=5 {
            assert_eq!(PitchOffset::from_state(&DeviceState::new(device)), PitchOffset::default());
        }
    }

    #[test]
    fn ranges_match_and_octaves_are_exact() {
        for (v, shift) in [(0, -12.0), (12, 0.0), (24, 12.0)] {
            assert_eq!(PitchOffset::from_state(&state(4, &[("pitch_shift", v)])).shift, shift);
        }
        assert!((PitchOffset::from_state(&state(1, &[("pitch_shift", 19)])).shift - 7.019550008653875).abs() < 1e-12);
        // Detune is stored in cents (JummBox-style): the value is the offset, 0 is none.
        for (v, cents) in [(-200, -200.0), (-1, -1.0), (0, 0.0), (3, 3.0), (45, 45.0), (200, 200.0)] {
            assert_eq!(PitchOffset::from_state(&state(5, &[("detune", v)])).cents, cents);
        }
        // Noise: the shift stays in true semitones; detune is scaled with the interval, as BeepBox does.
        let both = PitchOffset { shift: 12.0, cents: 45.0 };
        assert_eq!(both.apply(6.0, 0.0, 1.0), (2.45, 3.45));
    }

    #[test]
    fn dpcm_ignores_both() {
        let s = state(4, &[("pitch_shift", 24), ("detune", 200), ("pulse_waveform", 2)]);
        assert_eq!(PitchOffset::from_state(&s), PitchOffset::default());
    }
}
