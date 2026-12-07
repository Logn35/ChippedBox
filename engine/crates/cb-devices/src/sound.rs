use crate::config::{nes_cpu_frequency_hz, two_a03_noise_periods};

// Legacy synth.ts:562-582: generated 2A03 noise is Float32Array audio data.

pub fn two_a03_noise_wave(mode: i32) -> Vec<f32> {
    let tap = if mode.clamp(0, 1) == 0 { 6 } else { 1 };

    let mut shift_register = 1u32;

    (0..32768)
        .map(|_| {
            let sample = (shift_register & 1) as f32 * 2.0 - 1.0;

            let feedback = (shift_register & 1) ^ ((shift_register >> tap) & 1);

            shift_register = (shift_register >> 1) | (feedback << 14);

            sample
        })
        .collect()
}

pub fn two_a03_noise_hz(period_index: i32) -> f64 {
    nes_cpu_frequency_hz / two_a03_noise_periods[period_index.clamp(0, 15) as usize]
}
