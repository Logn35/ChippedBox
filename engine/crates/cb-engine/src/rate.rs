//! Constants recomputed by legacy _startAudioProcessing/_updatePulseNesFir.
use crate::{
    jsmath::{cos, exp, sin},
    tables,
};
#[derive(Clone, Copy, Debug)]
pub struct Rate {
    pub hz: f64,
    pub fixed: [f64; 6],
    pub fir: [f64; 15],
    pub hp2: f64,
}
impl Default for Rate {
    fn default() -> Self {
        Self::new(44100.0)
    }
}
impl Rate {
    pub fn new(hz: f64) -> Self {
        assert!(hz.is_finite() && hz >= 8000.0 && hz <= 384000.0);
        if hz == 44100.0 && !cfg!(feature = "browser-math") {
            return Self {
                hz,
                fixed: tables::FIXED,
                fir: tables::FIR,
                hp2: 1.0,
            };
        }
        let angle = std::f64::consts::PI * 2.0 / (0.14 * hz);
        let fixed = [
            angle,
            2.0 * cos(angle),
            exp(-2.0 * std::f64::consts::PI * 40.0 / hz),
            exp(-2.0 * std::f64::consts::PI * 120.0 / hz),
            exp(-2.0 * std::f64::consts::PI * 35.0 / hz),
            exp(-1.0 / (8.0 * 0.001 * hz)),
        ];
        let fc = (12000.0 / hz).clamp(0.001, 0.499);
        let mut fir = [0.0; 15];
        let mut sum = 0.0;
        for n in 0..15 {
            let m = n as f64 - 7.0;
            let h = if m == 0.0 {
                2.0 * fc
            } else {
                sin(2.0 * std::f64::consts::PI * fc * m) / (std::f64::consts::PI * m)
            };
            fir[n] = h * (0.54 - 0.46 * cos(2.0 * std::f64::consts::PI * n as f64 / 14.0));
            sum += fir[n];
        }
        if sum != 0.0 {
            for h in &mut fir {
                *h /= sum;
            }
        }
        Self {
            hz,
            fixed,
            fir,
            hp2: 1.0,
        }
    }
}
