use crate::{
    fft::inverse_real_fft_f32,
    jsmath::{cos, sin, sqrt},
    rng::{Mulberry32, RandomSource},
};
pub fn generate(index: usize, rng: &mut impl RandomSource) -> Vec<f32> {
    let mut w = vec![0.0; 32768];
    if index == 1 {
        for x in &mut w {
            *x = (rng.next_f64() * 2.0 - 1.0) as f32;
        }
    } else if index == 4 {
        for (lo, hi, amp) in [(1024, 2048, 2.0), (2048, 16384, 0.25)] {
            for i in lo..hi {
                let r = rng.next_f64() * std::f64::consts::PI * 2.0;
                w[i] = (cos(r) * amp) as f32;
                w[32768 - i] = (sin(r) * amp) as f32;
            }
        }
        inverse_real_fft_f32(&mut w);
        let factor = 1.0 / sqrt(32768.0);
        for x in &mut w {
            *x = (*x as f64 * factor) as f32;
        }
    } else {
        let mut buf = 1i32;
        for x in &mut w {
            *x = ((buf & 1) * 2 - 1) as f32;
            let mut nb = buf >> 1;
            if (buf + nb) & 1 == 1 {
                nb += match index {
                    0 => 1 << 14,
                    2 => 2 << 14,
                    3 => 10 << 2,
                    _ => panic!("drum index"),
                };
            }
            buf = nb;
        }
    }
    w
}
pub fn deterministic(index: usize) -> Vec<f32> {
    generate(index, &mut Mulberry32(0x5eed0000 + index as u32))
}
pub fn cached() -> &'static [Vec<f32>; 5] {
    static WAVES: std::sync::OnceLock<[Vec<f32>; 5]> = std::sync::OnceLock::new();
    WAVES.get_or_init(|| std::array::from_fn(deterministic))
}
