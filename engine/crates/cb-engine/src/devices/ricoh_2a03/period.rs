// MIT. 2A03 timer periods. The pulse timer divides the CPU clock by
// 16Ã‚Â·(t+1), the triangle by 32Ã‚Â·(t+1) [NESdev APU Pulse / APU Triangle]. Pitch is
// computed continuously, converted to the nearest 11-bit period once per frame
// NTSC rounding uses floor(CPU/(16f) - 0.5), and
// played back at the period's exact frequency.
use cb_model::config::nes_cpu_frequency_hz as CPU;

/// One sequencer frame (16 667 Ã‚Âµs; the "1 frame" modulator clock).
pub const FRAME_US: u32 = 16_667;
pub const MAX_PERIOD: i32 = 0x7FF;
/// Pulse periods below 8 are silenced by the sweep unit even when it is disabled.
pub const PULSE_MIN_PERIOD: i32 = 8;
/// Silence the triangle at periods Ã¢â€°Â¤ 1 (ultrasonic pop otherwise).
pub const TRIANGLE_MIN_PERIOD: i32 = 2;

#[inline]
pub fn divider(triangle: bool) -> f64 {
    if triangle { 32.0 } else { 16.0 }
}
/// Nearest timer period for frequency `f` (Hz), clamped to the 11-bit range.
#[inline]
pub fn period(f: f64, triangle: bool) -> i32 {
    if !(f > 0.0) {
        return MAX_PERIOD;
    }
    let t = (CPU / (divider(triangle) * f) - 0.5).floor();
    t.clamp(0.0, MAX_PERIOD as f64) as i32
}
#[inline]
pub fn frequency(t: i32, triangle: bool) -> f64 {
    CPU / (divider(triangle) * (t + 1) as f64)
}
#[inline]
pub fn audible(t: i32, triangle: bool) -> bool {
    t >= if triangle { TRIANGLE_MIN_PERIOD } else { PULSE_MIN_PERIOD }
}
/// Quantise a per-sample phase delta (cycles per sample) to the hardware period.
/// Returns 0 when the period is muted.
#[inline]
pub fn quantise_delta(delta: f64, hz: f64, triangle: bool) -> f64 {
    if delta == 0.0 {
        return 0.0;
    }
    let t = period(delta * hz, triangle);
    if audible(t, triangle) { frequency(t, triangle) / hz } else { 0.0 }
}
/// `quantise_delta` plus absolute arpeggio in semitones.
#[inline]
pub fn quantise_delta_with(delta: f64, hz: f64, triangle: bool, semitones: i32) -> f64 {
    register(delta, hz, triangle, semitones).0
}
/// Phase delta and timer register (None when silent) for the E1/E3 pitch path.
#[inline]
pub fn register(delta: f64, hz: f64, triangle: bool, semitones: i32) -> (f64, Option<i32>) {
    register_shift(delta, hz, triangle, semitones, 0)
}
/// `register` plus the FT-native period offset (positive = longer period = lower pitch).
#[inline]
pub fn register_shift(delta: f64, hz: f64, triangle: bool, semitones: i32, shift: i32) -> (f64, Option<i32>) {
    if delta == 0.0 {
        return (0.0, None);
    }
    let f = if semitones == 0 { delta * hz } else { delta * hz * crate::jsmath::pow(2.0, semitones as f64 / 12.0) };
    let t = (period(f, triangle) + shift).clamp(0, MAX_PERIOD);
    if audible(t, triangle) { (frequency(t, triangle) / hz, Some(t)) } else { (0.0, None) }
}
/// Virtual pulse-register driver: avoid redundant high-register writes because
/// NESdev APU Pulse documents that every $4003/$4007 write resets the sequencer.
/// On a fresh gate, or when the upper three period bits change, a write is
/// necessary. Low-byte-only updates can preserve phase. This scheduling policy
/// is ChippedBox's minimal-write mapping; it is not mandated by the chip.
#[inline]
pub fn phase_reset(last_high: i32, period: Option<i32>) -> (bool, i32) {
    let Some(period) = period else { return (false, -1); };
    let high_register = period / 256;
    (high_register != last_high, high_register)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn note(n: i32) -> f64 {
        // MIDI-style pitch: 69 = A4 = 440 Hz.
        440.0 * 2f64.powf((n - 69) as f64 / 12.0)
    }
    #[test]
    fn ntsc_period_table_matches_nesdev() {
        // NESdev "APU period table" (NTSC pulse) entries.
        for (n, t) in [(33, 0x7F1), (45, 0x3F8), (57, 0x1FB), (60, 0x1AB), (69, 0x0FD), (81, 0x07E), (93, 0x03F), (105, 0x01F), (117, 0x00F)] {
            assert_eq!(period(note(n), false), t, "pulse note {n}");
            // The triangle sounds an octave lower for the same register value.
            assert_eq!(period(note(n - 12), true), t, "triangle note {n}");
        }
        // Whole timer table (MIDI 21..=116), against the formula independently written.
        for n in 21..=116 {
            let f = note(n);
            let expect = ((1789773.0 / 16.0) / f - 0.5).floor().clamp(0.0, 2047.0) as i32;
            assert_eq!(period(f, false), expect);
            let back = frequency(period(f, false), false);
            if expect < 2047 {
                assert!((back / f).log2().abs() * 1200.0 < 60.0, "within a quarter tone");
            }
        }
    }
    #[test]
    fn arpeggio() {
        let hz = 44100.0;
        let a4 = 440.0 / hz;
        assert_eq!(quantise_delta_with(a4, hz, false, 0), quantise_delta(a4, hz, false));
        // +12 semitones = A5 table period.
        assert_eq!(quantise_delta_with(a4, hz, false, 12), frequency(0x7E, false) / hz);
    }
    #[test]
    fn phase_resets_on_high_byte_change_only() {
        // After silence (-1) the first write resets.
        assert_eq!(phase_reset(-1, Some(0x0FD)), (true, 0));
        // Same high byte (0x0FD -> 0x0E2): phase continues.
        assert_eq!(phase_reset(0, Some(0x0E2)), (false, 0));
        // 0x0FF -> 0x100 crosses 255/256: reset.
        assert_eq!(phase_reset(0, Some(0x100)), (true, 1));
        assert_eq!(phase_reset(1, Some(0x1AB)), (false, 1));
        assert_eq!(phase_reset(1, Some(0x0FF)), (true, 0));
        // Muted: no write, and the next audible write resets.
        assert_eq!(phase_reset(1, None), (false, -1));
    }
    #[test]
    fn mute_boundaries() {
        assert!(!audible(7, false));
        assert!(audible(8, false));
        assert!(!audible(1, true));
        assert!(audible(2, true));
        let hz = 44100.0;
        // t = 7 Ã¢â€ â€™ 13 983 Hz pulse: muted. t = 8 Ã¢â€ â€™ 12 429 Hz: audible.
        assert_eq!(quantise_delta(frequency(7, false) / hz, hz, false), 0.0);
        assert!((quantise_delta(frequency(8, false) / hz, hz, false) * hz - 1789773.0 / 144.0).abs() < 1e-6);
        // Below the lowest period the timer clamps at 0x7FF.
        assert_eq!(period(10.0, false), MAX_PERIOD);
        assert_eq!(quantise_delta(0.0, hz, false), 0.0);
    }
    #[test]
    fn quantised_frequency_is_exact_period_frequency() {
        for hz in [44100.0, 48000.0, 96000.0] {
            for n in 30..100 {
                let d = quantise_delta(note(n) / hz, hz, false);
                let t = period(note(n), false);
                assert_eq!(d, frequency(t, false) / hz);
            }
        }
    }
}
