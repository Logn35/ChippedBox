//! Clean-room DMC conversion. Hardware reference: NESdev APU DMC (output unit,
//! NTSC rate table, $4013 length). No tracker implementation is used.
use std::collections::HashMap;
pub const PERIODS: [u16; 16] = [
    428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 85, 72, 54,
];
pub const CPU_HZ: f64 = 1_789_773.0;
pub const MAX_BYTES: usize = 4081;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Settings {
    /// Half-open trim range in original PCM frames (not resampled frames).
    pub trim_start: usize,
    pub trim_end: usize,
    /// Hundredths of a dB, -1200..=1200.
    pub gain_centi_db: i16,
    pub quality: u8,
    pub start_level: Option<u8>,
    pub looped: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            trim_start: 0,
            trim_end: usize::MAX,
            gain_centi_db: 0,
            quality: 15,
            start_level: None,
            looped: false,
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct Encoded {
    pub bytes: Vec<u8>,
    pub initial_level: u8,
    pub final_level: u8,
    pub source_frames: usize,
    pub encoded_bits: usize,
    pub truncated: bool,
    /// Exclusive cut marker in original PCM frames; includes trim_start.
    pub cut_frame: f64,
    pub rate: f64,
}
pub fn rate(quality: u8) -> f64 {
    CPU_HZ / PERIODS[quality.min(15) as usize] as f64
}
/// The hardware saturates by refusing a step at the edge, preserving parity.
pub fn step(level: u8, bit: bool) -> u8 {
    if bit {
        if level <= 125 {
            level + 2
        } else {
            level
        }
    } else if level >= 2 {
        level - 2
    } else {
        level
    }
}
pub fn decode(bytes: &[u8], start: u8) -> Vec<u8> {
    let mut level = start.min(127);
    bytes
        .iter()
        .flat_map(|byte| (0..8).map(move |b| byte & (1 << b) != 0))
        .map(|bit| {
            level = step(level, bit);
            level
        })
        .collect()
}
fn sinc(x: f64) -> f64 {
    if x.abs() < 1e-12 {
        1.0
    } else {
        let p = std::f64::consts::PI * x;
        libm::sin(p) / p
    }
}
pub fn encode(
    input: &[f32],
    source_rate: u32,
    settings: Settings,
) -> Result<Encoded, &'static str> {
    if source_rate == 0
        || settings.quality > 15
        || !(-1200..=1200).contains(&settings.gain_centi_db)
        || settings.start_level.is_some_and(|n| n > 127)
        || input.iter().any(|n| !n.is_finite())
    {
        return Err("Invalid DPCM input or settings");
    }
    let start = settings.trim_start.min(input.len());
    let end = settings.trim_end.min(input.len());
    if end < start {
        return Err("Invalid trim range");
    }
    let hz = rate(settings.quality);
    let ratio = source_rate as f64 / hz;
    let wanted = libm::ceil((end - start) as f64 / ratio) as usize;
    let bits = wanted.min(MAX_BYTES * 8);
    let bytes_needed = bits.div_ceil(8).max(1);
    let length = (bytes_needed.saturating_sub(1).div_ceil(16) * 16 + 1).min(MAX_BYTES);
    let mut bytes = vec![0u8; length];
    let initial = settings.start_level.unwrap_or(64);
    let mut level = initial;
    let gain = libm::pow(10.0, settings.gain_centi_db as f64 / 2000.0);
    // Windowed sinc with an antialias cutoff and support scaled for downsampling.
    let cutoff = (hz / source_rate as f64).min(1.0) * 0.94;
    let radius = 16.0 / cutoff;
    for i in 0..length * 8 {
        let target = if i < bits {
            let position = start as f64 + i as f64 * ratio;
            let mut sum = 0.0;
            let mut weight = 0.0;
            let lo = (libm::ceil(position - radius) as isize).max(start as isize);
            let hi = (libm::floor(position + radius) as usize).min(end.saturating_sub(1));
            if end > start {
                for j in lo as usize..=hi {
                    let x = j as f64 - position;
                    let w = cutoff
                        * sinc(x * cutoff)
                        * (0.5 + 0.5 * libm::cos(std::f64::consts::PI * x / radius));
                    sum += input[j] as f64 * w;
                    weight += w;
                }
            }
            let sample = if weight.abs() > 1e-12 {
                sum / weight * gain
            } else {
                0.0
            };
            (64.0 + sample.clamp(-1.0, 1.0) * 63.0).clamp(0.0, 127.0)
        } else {
            64.0
        }; // padding is encoded silence, never an all-zero DAC ramp
        let bit = target > level as f64;
        if bit {
            bytes[i / 8] |= 1 << (i % 8);
        }
        level = step(level, bit);
    }
    Ok(Encoded {
        bytes,
        initial_level: initial,
        final_level: level,
        source_frames: end - start,
        encoded_bits: bits,
        truncated: wanted > MAX_BYTES * 8,
        cut_frame: (start as f64 + bits as f64 * ratio).min(end as f64),
        rate: hz,
    })
}
/// Cache is session-only. Callers hash the original file and keep settings exact.
#[derive(Default)]
pub struct Cache {
    entries: HashMap<(String, Settings), Encoded>,
}
impl Cache {
    pub fn get_or_encode(
        &mut self,
        hash: &str,
        pcm: &[f32],
        source_rate: u32,
        settings: Settings,
    ) -> Result<&Encoded, &'static str> {
        let key = (format!("{hash}:{source_rate}"), settings);
        if !self.entries.contains_key(&key) {
            if self.entries.len() >= 128 {
                self.entries.clear();
            }
            self.entries
                .insert(key.clone(), encode(pcm, source_rate, settings)?);
        }
        Ok(&self.entries[&key])
    }
    pub fn clear(&mut self) {
        self.entries.clear();
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hand_bits_and_edges() {
        assert_eq!(
            decode(&[0b01010101], 64),
            vec![66, 64, 66, 64, 66, 64, 66, 64]
        );
        assert_eq!(decode(&[255], 126), vec![126; 8]);
        assert_eq!(decode(&[0], 1), vec![1; 8]);
        assert_eq!(decode(&[1], 127)[0], 127);
    }
    #[test]
    fn levels_lengths_and_cut() {
        for n in [0, 1, 8, 9, 128, 136, 137, 32000, 40000] {
            let e = encode(&vec![0.; n], 33144, Settings::default()).unwrap();
            assert_eq!(e.bytes.len() % 16, 1);
            assert!(e.bytes.len() <= 4081);
            assert_eq!(
                e.truncated,
                e.source_frames as f64 / e.rate * 33144.0 > 32648.0
            );
        }
        let e = encode(
            &[1.; 8],
            33144,
            Settings {
                start_level: Some(0),
                ..Settings::default()
            },
        )
        .unwrap();
        assert_eq!(e.bytes[0], 255);
        let e = encode(&vec![0.; 40000], 33144, Settings::default()).unwrap();
        assert!(e.truncated);
        assert!(e.cut_frame < 40000.);
        assert_eq!(e.bytes.len(), 4081);
    }
    #[test]
    fn sine_roundtrip() {
        let input: Vec<_> = (0..4000)
            .map(|i| {
                (libm::sin(i as f64 * 2. * std::f64::consts::PI * 220. / 44100.) * 0.25) as f32
            })
            .collect();
        let e = encode(&input, 44100, Settings::default()).unwrap();
        let out = decode(&e.bytes, e.initial_level);
        let mse = out
            .iter()
            .take(e.encoded_bits)
            .enumerate()
            .map(|(i, &n)| {
                let expected =
                    libm::sin(i as f64 * 2. * std::f64::consts::PI * 220. / e.rate) * 0.25;
                ((n as f64 - 64.) / 63. - expected).powi(2)
            })
            .sum::<f64>()
            / e.encoded_bits as f64;
        assert!(mse < 0.002, "{mse}");
    }
}
