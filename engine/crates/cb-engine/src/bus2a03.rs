// MIT. The 2A03 non-linear mixer as a residual on top of the linear mix.
//
// Only 2A03 voices take part (decisions ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â§8 Q1). Each one reports, per sample,
// its DAC level `u` in hardware units (0-15 per voice, before any filter) and its
// own float waveform shifted to unipolar, `uf`. The NESdev mixer
//   pulse_out = 95.88 / (8128 / P + 100),  P = sum of pulse u
//   tnd_out   = 159.79 / (1 / (T/8227 + N/12241) + 100)
// gives a gain G = hardware output / linear output, normalised so that one channel
// alone at full level (u = 15) has G = 1 exactly: a lone full channel keeps its
// Mix B level, and only sums of 2A03 channels compress. Every voice gets
// `uf * (G - 1)` added, high-passed (the DAC residual is unipolar) and panned
// like the voice itself, so stereo pan and per-voice volume keep working. Any
// number of voices is accepted: the formulas saturate and never divide by zero.
// Non-pre-e noise without an active triangle sees the held bus DAC (reset 15);
// its incremental voltage is measured above that idle DC output below.
use crate::jsmath::exp;

/// NESdev CPU power up state: reset (not unconstrained power-on) phase 0.
/// https://www.nesdev.org/wiki/CPU_power_up_state#APU
pub const RESET_TRIANGLE_DAC: f64 = 15.0;

pub const NONE: u8 = 0;
pub const PULSE: u8 = 1;
pub const TRIANGLE: u8 = 2;
pub const NOISE: u8 = 3;
pub const DMC: u8 = 4;
/// VRC6 and other expansion voices: linear sum through the shared output filter, no
/// 2A03 non-linear mixer residual (non-`pre-e` only).
pub const EXPANSION: u8 = 5;
/// V4 expansion/output-chain calibration (non-`pre-e`; fitted to the FT stems, see
/// docs/design/vrc6-parity-plan.md "V4 results"). The NES output stage is AC coupled:
/// NESdev "APU Mixer" describes AC coupling (90 Hz NES / 37 Hz Famicom); the FT
/// stems fit a single first-order corner near 30 Hz (flat pulse tops droop with a ~6 ms
/// time constant, a halted triangle's held DC decays the same way).
pub const AC_COUPLING_HZ: f64 = 30.0;
/// Common expansion-bus gain in 2A03-pulse DAC units, fitted after removing the
/// interim saw boost. This preserves a single gain for both pulse channels.
pub const EXPANSION_GAIN: f64 = 0.825;
// DMC hardware weight in calibrated triangle units (8227 / 22638).
pub const DMC_SCALE: f64 = (0.0945 / (95.88 / (8128.0 / 15.0 + 100.0))) * (159.79 / (22638.0 / 127.0 + 100.0)) / 127.0;
/// Exact NESdev third TND input. The DMC DAC resets to zero (CPU power up state).
pub fn tnd_dmc_out(t:f64,n:f64,d:f64)->f64 {
    let z=t/8227.0+n/12241.0+d/22638.0;
    if z<=0.0 {0.0} else {159.79/(1.0/z+100.0)}
}
pub fn tnd_dmc_gain(t:f64,n:f64,d:f64)->f64 {
    let linear=t*tnd_out(15.0,0.0)/15.0+n*tnd_out(0.0,15.0)/15.0+d*tnd_dmc_out(0.0,0.0,127.0)/127.0;
    if linear<=1e-12 {1.0} else {tnd_dmc_out(t,n,d)/linear}
}

/// ChippedBox's integer DAC gain composition: multiply two normalized 4-bit
/// gains, quantize downward, and preserve an explicitly nonzero gate. This is
/// a software envelope policy, not a second hardware volume multiplier/table.
#[inline]
pub fn ft_level(v: i32, i: i32) -> i32 {
    let (v, i) = (v.clamp(0, 15), i.clamp(0, 15));
    if v == 0 || i == 0 {
        0
    } else {
        (v * i).div_euclid(15).clamp(1, 15)
    }
}
#[inline]
pub fn pulse_out(p: f64) -> f64 {
    if p <= 0.0 {
        0.0
    } else {
        95.88 / (8128.0 / p + 100.0)
    }
}
#[inline]
pub fn tnd_out(t: f64, n: f64) -> f64 {
    let z = t / 8227.0 + n / 12241.0;
    if z <= 0.0 {
        0.0
    } else {
        159.79 / (1.0 / z + 100.0)
    }
}
/// Hardware / linear gain of the pulse group (exactly 1 for a lone full channel).
#[inline]
pub fn pulse_gain(p: f64) -> f64 {
    if p <= 1e-9 {
        1.0
    } else {
        pulse_out(p) * 15.0 / (p * pulse_out(15.0))
    }
}
/// Hardware / linear gain of the triangle + noise group.
#[inline]
pub fn tnd_gain(t: f64, n: f64) -> f64 {
    let lin = t * tnd_out(15.0, 0.0) + n * tnd_out(0.0, 15.0);
    if lin <= 1e-12 {
        1.0
    } else {
        tnd_out(t, n) * 15.0 / lin
    }
}

/// Incremental noise output above a held triangle DAC. Subtracting the idle
/// output analytically avoids injecting a reset DC step into the audio stream.
#[inline]
pub fn idle_noise_gain(t: f64, n: f64) -> f64 {
    if n <= 1e-9 { 1.0 } else {
        (tnd_out(t, n) - tnd_out(t, 0.0)) * 15.0 / (n * tnd_out(0.0, 15.0))
    }
}

/// One 2A03 voice's taps for the current run.
#[derive(Clone, Copy, Debug)]
pub struct Voice {
    pub ch: usize,
    pub group: u8,
    pub gl: f64,
    pub gr: f64,
    pub dry: bool,
}

/// Residual DC blocker uses the same independently fitted corner as the bus.
/// Compatibility modes do not route through this hardware bus.
pub fn hp_coefficient(hz: f64) -> f64 {
    exp(-2.0 * std::f64::consts::PI * 1.0 / hz)
}

/// Mix the residuals of `voices` (taps `u[ch]`, `uf[ch]`, samples `range`) into
/// the dry and reverb buses. `hp[ch]` is the per-channel residual filter state.
#[allow(clippy::too_many_arguments)]
pub fn mix(
    voices: &[Voice],
    u: &[Vec<f32>],
    uf: &[Vec<f32>],
    hp: &mut [[f64; 2]],
    held_triangle: &mut f64,
    a: f64,
    range: std::ops::Range<usize>,
    dry: (&mut [f32], &mut [f32]),
    rev: (&mut [f32], &mut [f32]),
) {
    mix_dmc(voices,u,uf,hp,held_triangle,&mut 0.0,a,range,dry,rev);
}
#[allow(clippy::too_many_arguments)]
pub fn mix_dmc(
    voices: &[Voice],
    u: &[Vec<f32>],
    uf: &[Vec<f32>],
    hp: &mut [[f64; 2]],
    held_triangle: &mut f64,
    held_dmc: &mut f64,
    a: f64,
    range: std::ops::Range<usize>,
    dry: (&mut [f32], &mut [f32]),
    rev: (&mut [f32], &mut [f32]),
) {
    if voices.is_empty() {
        return;
    }
    let (dl, dr) = dry;
    let (rl, rr) = rev;
    let mut last = (u64::MAX, u64::MAX, u64::MAX);
    let mut gains = (0.0, 0.0);
    let has_triangle = voices.iter().any(|v| v.group == TRIANGLE);
    let dmc_voice = voices.iter().any(|v| v.group == DMC);
    let has_dmc = dmc_voice || *held_dmc != 0.0;
    for n in range {
        let (mut p, mut t, mut q, mut d) = (0.0, 0.0, 0.0, 0.0);
        for v in voices {
            let x = u[v.ch][n] as f64;
            match v.group {
                PULSE => p += x,
                TRIANGLE => t += x,
                DMC => d += x,
                _ => q += x,
            }
        }
        if dmc_voice {*held_dmc=d;} else {d=*held_dmc;}
        // No fixed triangle channel exists in ChippedBox. Active triangle taps
        // retain the existing polyphonic sum. The last channel in stable render
        // order owns the idle DAC slot after those voices disappear.
        if has_triangle {
            for v in voices.iter().filter(|v| v.group == TRIANGLE) {
                *held_triangle = u[v.ch][n] as f64;
            }
        }
        // The sums are whole hardware levels that rarely change between
        // samples; reuse the gains (same inputs, same bits) instead of re-dividing.
        let key = (p.to_bits(), t.to_bits(), q.to_bits());
        if key != last || has_dmc {
            last = key;
            let gt = if has_dmc {
                let idle=if has_triangle {0.0} else {*held_triangle};
                let lin=t*tnd_out(15.0,0.0)/15.0+q*tnd_out(0.0,15.0)/15.0;
                if lin<=1e-12 {1.0} else {(tnd_dmc_out(t+idle,q,d)-tnd_dmc_out(idle,0.0,d))/lin}
            } else if !cfg!(feature = "pre-e") && !has_triangle {
                idle_noise_gain(*held_triangle, q)
            } else { tnd_gain(t, q) };
            gains = (pulse_gain(p) - 1.0, gt - 1.0);
        }
        let (gp, gt) = gains;
        for v in voices {
            let g = if v.group == PULSE { gp } else if v.group==DMC {
                let idle=if has_triangle {0.0} else {*held_triangle};
                let lin=d*tnd_dmc_out(0.0,0.0,127.0)/127.0;
                if lin<=1e-12 {0.0} else {(tnd_dmc_out(idle,0.0,d)-tnd_out(idle,0.0))/lin-1.0}
            } else { gt };
            let x = uf[v.ch][n] as f64 * g;
            let s = &mut hp[v.ch];
            let mut y = a * (s[1] + x - s[0]);
            if y.abs() < 1e-30 {
                y = 0.0;
            }
            s[0] = x;
            s[1] = y;
            if y == 0.0 {
                continue;
            }
            let (l, r) = if v.dry {
                (&mut dl[n], &mut dr[n])
            } else {
                (&mut rl[n], &mut rr[n])
            };
            *l = (*l as f64 + y * v.gl) as f32;
            *r = (*r as f64 + y * v.gr) as f32;
        }
    }
}

/// Fixed output response, independently fitted to reference WAV spectra.
/// This is a measurement response, not a claim about a particular NES board.
pub const BLIP_TAPS: usize = 31;
const HALF: usize = (BLIP_TAPS - 1) / 2;

pub fn output_gain(f: f64, _hz: f64) -> f64 {
    // Raised cosine transition fitted on a predeclared log-band grid.
    if f <= 5000.0 { 1.0 } else if f >= 21500.0 { 0.0 } else {
        0.5 + 0.5 * crate::jsmath::cos(std::f64::consts::PI * (f - 5000.0) / 16500.0)
    }
}
/// Symmetric half of a Hamming-windowed frequency-sampled FIR for the output EQ,
/// normalised to unity DC gain. `h[HALF]` is the centre tap.
pub fn output_fir(hz: f64) -> [f64; HALF + 1] {
    use crate::jsmath::cos;
    use std::f64::consts::PI;
    const K: usize = 1024;
    let mut g = [0.0; K];
    for (i, gi) in g.iter_mut().enumerate() {
        *gi = output_gain((i as f64 + 0.5) / K as f64 * 0.5 * hz, hz);
    }
    let mut h = [0.0; HALF + 1];
    let mut sum = 0.0;
    for (k, tap) in h.iter_mut().enumerate() {
        let m = HALF as f64 - k as f64;
        let mut acc = 0.0;
        for (i, gi) in g.iter().enumerate() {
            if *gi != 0.0 {
                acc += gi * cos(2.0 * PI * (i as f64 + 0.5) / K as f64 * 0.5 * m);
            }
        }
        let w = 0.54 - 0.46 * cos(2.0 * PI * k as f64 / (BLIP_TAPS - 1) as f64);
        *tap = acc / K as f64 * w;
        sum += if k == HALF { *tap } else { 2.0 * *tap };
    }
    for tap in &mut h {
        *tap /= sum;
    }
    h
}
/// Bilinear first-order section with an exact -3 dB corner: (b0, b1, a1).
fn one_pole(fc: f64, hz: f64, high: bool) -> (f64, f64, f64) {
    let w = std::f64::consts::PI * fc / hz;
    let k = crate::jsmath::sin(w) / crate::jsmath::cos(w);
    let a1 = (k - 1.0) / (k + 1.0);
    if high {
        let b0 = 1.0 / (1.0 + k);
        (b0, -b0, a1)
    } else {
        let b0 = k / (1.0 + k);
        (b0, b0, a1)
    }
}
#[derive(Clone, Copy, PartialEq)]
struct Stream {
    hp: [f64; 2],
    lp: [f64; 2],
    /// The FIR's last `BLIP_TAPS - 1` inputs, oldest first.
    tail: [f64; BLIP_TAPS - 1],
    live: bool,
}
impl Default for Stream {
    fn default() -> Self {
        Self { hp: [0.0; 2], lp: [0.0; 2], tail: [0.0; BLIP_TAPS - 1], live: false }
    }
}
/// One filter instance per bus stream (dry L/R, reverb send L/R). The filter is
/// linear, so filtering the summed bus equals filtering every 2A03 voice.
#[derive(Clone)]
pub struct BusFilter {
    key: u64,
    hp: Option<(f64, f64, f64)>,
    lp: Option<(f64, f64, f64)>,
    fir: Option<[f64; HALF + 1]>,
    streams: [Stream; 4],
    /// Scratch: FIR input (tail + block) and block output.
    work: Vec<f64>,
    ys: Vec<f64>,
}
impl Default for BusFilter {
    fn default() -> Self {
        // Preallocated for 4096-frame blocks (no WASM memory growth while rendering).
        Self { key: 0, hp: None, lp: None, fir: None, streams: [Stream::default(); 4], work: vec![0.0; 4096 + BLIP_TAPS], ys: vec![0.0; 4096] }
    }
}
impl BusFilter {
    pub fn new(hz: f64) -> Self {
        let mut f = Self::default();
        f.configure(hz);
        f
    }
    /// Rebuild coefficients when the rate changes (state is cleared).
    pub fn configure(&mut self, hz: f64) {
        if self.key == hz.to_bits() {
            return;
        }
        // Reset in place: no allocation inside the audio callback.
        self.hp = None;
        self.lp = None;
        self.fir = None;
        self.streams = [Stream::default(); 4];
        self.key = hz.to_bits();
        self.hp = Some(one_pole(1.0, hz, true));
        self.fir = Some(output_fir(hz));
    }
    /// Drop all stream state (transport discontinuity).
    pub fn clear(&mut self) {
        self.streams = [Stream::default(); 4];
    }
    #[cfg(test)]
    fn live_force(&mut self, s: usize) {
        self.streams[s].live = true;
    }
    /// Filter `input` of stream `s` and add it to `out`. Silence with settled
    /// state is skipped; tails flush to exact zero.
    pub fn process(&mut self, s: usize, input: &[f32], out: &mut [f32]) {
        if !self.streams[s].live && input.iter().all(|&x| x == 0.0) {
            return;
        }
        let n = self.run(s, input);
        add(&self.ys[..n], out);
    }
    /// A stereo pair. When both streams hold bit-identical state and
    /// input (a centred pan), the filter runs once and both outputs get its result;
    /// every output bit is the same as filtering each stream on its own.
    pub fn process_pair(&mut self, a: usize, b: usize, ins: [&[f32]; 2], outs: [&mut [f32]; 2]) {
        let [ia, ib] = ins;
        let [oa, ob] = outs;
        let same = self.streams[a] == self.streams[b]
            && ia.len() == ib.len()
            && ia.iter().zip(ib).all(|(x, y)| x.to_bits() == y.to_bits());
        if !same {
            self.process(a, ia, oa);
            self.process(b, ib, ob);
            return;
        }
        if !self.streams[a].live && ia.iter().all(|&x| x == 0.0) {
            return;
        }
        let n = self.run(a, ia);
        self.streams[b] = self.streams[a];
        add(&self.ys[..n], oa);
        add(&self.ys[..n], ob);
    }
    /// Run stream `s` over `input` into `self.ys`. The HP/LP recurrences are serial;
    /// The FIR is evaluated with the loops interchanged (taps outer, samples inner),
    /// which keeps each output's exact summation order but lets samples run side by
    /// side (vectorised) instead of one 31-step serial add chain per sample.
    fn run(&mut self, s: usize, input: &[f32]) -> usize {
        let n = input.len();
        const T: usize = BLIP_TAPS - 1;
        if self.work.len() < T + n {
            self.work.resize(T + n, 0.0);
        }
        if self.ys.len() < n {
            self.ys.resize(n, 0.0);
        }
        let st = &mut self.streams[s];
        let work = &mut self.work[..T + n];
        let ys = &mut self.ys[..n];
        work[..T].copy_from_slice(&st.tail);
        for (x, w) in input.iter().zip(&mut work[T..]) {
            let mut y = *x as f64;
            if let Some((b0, b1, a1)) = self.hp {
                let v = b0 * y + b1 * st.hp[0] - a1 * st.hp[1];
                st.hp[0] = y;
                st.hp[1] = if v.abs() < 1e-30 { 0.0 } else { v };
                y = st.hp[1];
            }
            if let Some((b0, b1, a1)) = self.lp {
                let v = b0 * y + b1 * st.lp[0] - a1 * st.lp[1];
                st.lp[0] = y;
                st.lp[1] = if v.abs() < 1e-30 { 0.0 } else { v };
                y = st.lp[1];
            }
            *w = y;
        }
        if let Some(h) = &self.fir {
            // Output i's window is work[i..i + BLIP_TAPS] (oldest first).
            for (i, y) in ys.iter_mut().enumerate() {
                *y = h[HALF] * work[i + HALF];
            }
            for k in 0..HALF {
                let (hk, lo, hi) = (h[k], &work[k..k + n], &work[T - k..T - k + n]);
                for ((y, a), b) in ys.iter_mut().zip(lo).zip(hi) {
                    *y += hk * (a + b);
                }
            }
            for y in ys.iter_mut() {
                if y.abs() < 1e-30 {
                    *y = 0.0;
                }
            }
            st.tail.copy_from_slice(&work[n..n + T]);
        } else {
            ys.copy_from_slice(&work[T..]);
        }
        st.live = st.hp != [0.0; 2] || st.lp != [0.0; 2] || st.tail.iter().any(|&v| v != 0.0);
        n
    }
}
#[inline]
fn add(ys: &[f64], out: &mut [f32]) {
    for (y, o) in ys.iter().zip(out.iter_mut()) {
        *o = (*o as f64 + y) as f32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dmc_hardware_weight_and_shared_tnd_compression() {
        assert_eq!(tnd_dmc_out(0.0,0.0,0.0),0.0);
        for t in 0..16 {for n in 0..16 {assert_eq!(tnd_dmc_out(t as f64,n as f64,0.0),tnd_out(t as f64,n as f64));}}
        let dac=tnd_dmc_out(0.0,0.0,64.0);
        assert!((dac-159.79/(22638.0/64.0+100.0)).abs()<1e-14);
        let noise=tnd_dmc_out(15.0,15.0,64.0)-tnd_dmc_out(15.0,0.0,64.0);
        assert!(noise<tnd_out(15.0,15.0)-tnd_out(15.0,0.0));
        let triangle=tnd_dmc_out(15.0,0.0,64.0)-dac;
        assert!(triangle<tnd_out(15.0,0.0));
        for d in 0..128 {assert!(tnd_dmc_gain(15.0,15.0,d as f64).is_finite());}
    }
    #[test]
    fn volume_table_all_256_cases() {
        for v in 0..16 {
            for i in 0..16 {
                let expect = if v == 0 || i == 0 { 0 } else { std::cmp::max(1, (v * i) / 15) };
                assert_eq!(ft_level(v, i), expect);
            }
        }
        assert_eq!(ft_level(15, 15), 15);
        assert_eq!(ft_level(1, 1), 1);
        assert_eq!(ft_level(8, 8), 4);
    }
    #[test]
    fn idle_triangle_compresses_noise_without_generating_dc() {
        assert_eq!(idle_noise_gain(15.0, 0.0), 1.0);
        let ratio = idle_noise_gain(15.0, 6.0) / tnd_gain(0.0, 6.0);
        let db = 20.0 * ratio.log10();
        assert!((-2.9..-2.8).contains(&db), "{db}");
        assert!((idle_noise_gain(0.0, 6.0) - tnd_gain(0.0, 6.0)).abs() < 1e-14);
    }
    #[test]
    fn idle_slot_last_writer_and_chunk_boundaries_are_deterministic() {
        let voices = [Voice { ch: 0, group: TRIANGLE, gl: 1.0, gr: 1.0, dry: true },
                      Voice { ch: 1, group: TRIANGLE, gl: 1.0, gr: 1.0, dry: true }];
        let u = vec![vec![3.0; 32], vec![7.0; 32]];
        let z = vec![vec![0.0; 32]; 2];
        let (mut dl, mut dr, mut rl, mut rr) = ([0.0; 32], [0.0; 32], [0.0; 32], [0.0; 32]);
        let mut hp = [[0.0; 2]; 2];
        let mut held = 15.0;
        mix(&voices, &u, &z, &mut hp, &mut held, 0.99, 0..32,
            (&mut dl, &mut dr), (&mut rl, &mut rr));
        assert_eq!(held, 7.0);
        assert!(dl.iter().chain(&dr).all(|x| *x == 0.0));
        let noise = [Voice { ch: 0, group: NOISE, gl: 1.0, gr: 1.0, dry: true }];
        let uf = vec![(0..32).map(|i| if i % 2 == 0 { 0.1 } else { 0.0 }).collect()];
        let u = vec![(0..32).map(|i| if i % 2 == 0 { 6.0 } else { 0.0 }).collect()];
        let render = |split: bool| {
            let (mut l, mut r, mut a, mut b) = ([0.0; 32], [0.0; 32], [0.0; 32], [0.0; 32]);
            let mut hp = [[0.0; 2]];
            let mut held = 15.0;
            for range in if split { vec![0..7, 7..32] } else { vec![0..32] } {
                mix(&noise, &u, &uf, &mut hp, &mut held, 0.99, range,
                    (&mut l, &mut r), (&mut a, &mut b));
            }
            assert_eq!(held, 15.0);
            l
        };
        assert_eq!(render(false), render(true));
    }
    #[test]
    fn mixer_matches_nesdev_lookup_tables() {
        // NESdev APU Mixer lookup approximation: pulse_table[n] = 95.52/(8128/n + 100).
        for n in 1..=30 {
            let lut = 95.52 / (8128.0 / n as f64 + 100.0);
            assert!((pulse_out(n as f64) / lut - 1.0).abs() < 0.005, "pulse {n}");
        }
        // tnd_table[3t + 2n] = 163.67/(24329/(3t+2n) + 100) (DMC = 0), NESdev's
        // linear-index approximation of the exact formula.
        let mut worst: f64 = 0.0;
        for t in 0..=15 {
            for n in 0..=15 {
                if t + n == 0 {
                    continue;
                }
                let i = (3 * t + 2 * n) as f64;
                let lut = 163.67 / (24329.0 / i + 100.0);
                worst = worst.max((tnd_out(t as f64, n as f64) / lut - 1.0).abs());
            }
        }
        // The lookup is itself an approximation of the exact formula used here:
        // it deviates by at most 3.75 % (NESdev). Pulse is exact to 0.4 %.
        assert!(worst < 0.0375, "tnd worst {worst}");
        // Single-channel full-scale outputs (NESdev formula values).
        assert!((pulse_out(15.) - 0.14937).abs() < 5e-5);
        assert!((tnd_out(15., 0.) - 0.24641).abs() < 5e-5, "{}", tnd_out(15., 0.));
        assert!((tnd_out(0., 15.) - 0.17443).abs() < 5e-5, "{}", tnd_out(0., 15.));
    }
    #[test]
    fn lone_full_channel_is_linear_and_sums_compress() {
        assert_eq!(pulse_gain(15.0), 1.0);
        assert_eq!(tnd_gain(15.0, 0.0), 1.0);
        assert_eq!(tnd_gain(0.0, 15.0), 1.0);
        assert_eq!(pulse_gain(0.0), 1.0);
        // Two full pulses: about -1.2 dB against linear.
        let db = 20.0 * pulse_gain(30.0).log10();
        assert!((-1.4..-1.0).contains(&db), "{db}");
        assert!(tnd_gain(15.0, 15.0) < 1.0);
        // Quieter levels are slightly louder than linear (the hardware curve is concave).
        assert!(pulse_gain(8.0) > 1.0);
    }
    #[test]
    fn any_polyphony_is_finite_and_bounded() {
        for p in [1e-300, 1e-12, 1.0, 30.0, 300.0, 1e6, 1e300] {
            let g = pulse_gain(p);
            assert!(g.is_finite() && g > 0.0 && g * p * pulse_out(15.0) / 15.0 <= 0.9588 + 1e-9);
            let g = tnd_gain(p, p);
            assert!(g.is_finite() && g > 0.0);
        }
        // Eight full pulses, three triangles, two noises: no NaN, no denormals, bounded.
        let len = 4096;
        let voices: Vec<Voice> = (0..13)
            .map(|ch| Voice {
                ch,
                group: if ch < 8 { PULSE } else if ch < 11 { TRIANGLE } else { NOISE },
                gl: 1.0,
                gr: 0.5,
                dry: ch >= 11,
            })
            .collect();
        let u: Vec<Vec<f32>> = (0..13)
            .map(|ch| (0..len).map(|n| if (n / (8 + ch)) % 2 == 0 { 15.0 } else { 0.0 }).collect())
            .collect();
        let uf: Vec<Vec<f32>> = u.iter().map(|v| v.iter().map(|x| x * 0.01).collect()).collect();
        let mut hp = vec![[0.0; 2]; 13];
        let a = hp_coefficient(44100.0);
        let (mut dl, mut dr, mut rl, mut rr) = (vec![0f32; len], vec![0f32; len], vec![0f32; len], vec![0f32; len]);
        mix(&voices, &u, &uf, &mut hp, &mut 15.0, a, 0..len, (&mut dl, &mut dr), (&mut rl, &mut rr));
        for x in dl.iter().chain(&dr).chain(&rl).chain(&rr) {
            assert!(x.is_finite() && x.abs() < 2.0);
            assert!(*x == 0.0 || x.abs() >= f32::MIN_POSITIVE);
        }
        assert!(rl.iter().any(|&x| x != 0.0));
        // Silence decays to exact zeros (no denormal tail).
        let big = len * 160;
        let z = vec![vec![0f32; big]; 13];
        let (mut dl, mut dr, mut rl, mut rr) = (vec![0f32; big], vec![0f32; big], vec![0f32; big], vec![0f32; big]);
        mix(&voices, &z, &z, &mut hp, &mut 15.0, a, 0..big, (&mut dl, &mut dr), (&mut rl, &mut rr));
        assert!(hp.iter().all(|s| s[1] == 0.0));
    }


    fn response_db(f: &mut BusFilter, freq: f64, hz: f64) -> f64 {
        // Steady-state gain of a sine after settling.
        let n = (hz * 30.0) as usize;
        let x: Vec<f32> = (0..n).map(|i| (2.0 * std::f64::consts::PI * freq * i as f64 / hz).sin() as f32).collect();
        let mut y = vec![0f32; n];
        f.process(0, &x, &mut y);
        let p = |v: &[f32]| (v.iter().map(|&a| (a as f64) * (a as f64)).sum::<f64>() / v.len() as f64).sqrt();
        20.0 * (p(&y[n / 2..]) / p(&x[n / 2..])).log10()
    }
    #[test]
    fn fixed_filter_high_pass_corner() {
        for hz in [44100.0, 48000.0, 96000.0] {
            let db = response_db(&mut BusFilter::new(hz), 1.0, hz);
            assert!((db + 3.0103).abs() < 0.1);
        }
    }
    #[test]
    fn measured_output_response_has_smooth_treble_rolloff() {
        for hz in [44100.0, 48000.0, 96000.0] {
            assert!(response_db(&mut BusFilter::new(hz), 1000.0, hz).abs() < 0.05);
            for freq in [6000.0, 12000.0, 16000.0] {
                let want = 20.0 * output_gain(freq, hz).log10();
                let got = response_db(&mut BusFilter::new(hz), freq, hz);
                assert!((got - want).abs() < 1.0, "{hz} {freq}: {got} vs {want}");
            }
        }
    }
    /// The per-sample ring-buffer filter, kept verbatim as the reference.
    fn reference_filter(f: &BusFilter, input: &[f32], out: &mut [f32], hp: &mut [f64; 2], lp: &mut [f64; 2], hist: &mut [f64; 2 * BLIP_TAPS], idx: &mut usize) {
        for (x, o) in input.iter().zip(out.iter_mut()) {
            let mut y = *x as f64;
            if let Some((b0, b1, a1)) = f.hp {
                let v = b0 * y + b1 * hp[0] - a1 * hp[1];
                hp[0] = y;
                hp[1] = if v.abs() < 1e-30 { 0.0 } else { v };
                y = hp[1];
            }
            if let Some((b0, b1, a1)) = f.lp {
                let v = b0 * y + b1 * lp[0] - a1 * lp[1];
                lp[0] = y;
                lp[1] = if v.abs() < 1e-30 { 0.0 } else { v };
                y = lp[1];
            }
            if let Some(h) = &f.fir {
                hist[*idx] = y;
                hist[*idx + BLIP_TAPS] = y;
                *idx = if *idx + 1 == BLIP_TAPS { 0 } else { *idx + 1 };
                let w = &hist[*idx..*idx + BLIP_TAPS];
                let mut acc = h[HALF] * w[HALF];
                for k in 0..HALF {
                    acc += h[k] * (w[k] + w[BLIP_TAPS - 1 - k]);
                }
                y = if acc.abs() < 1e-30 { 0.0 } else { acc };
            }
            *o = (*o as f64 + y) as f32;
        }
    }
    #[test]
    fn block_filter_is_bit_identical_to_the_per_sample_reference() {
        let mut seed = 0x2a03u32;
        let mut rnd = || { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; (seed as f32 / u32::MAX as f32) - 0.5 };
        for _ in 0..1 {
            for hz in [44100.0, 48000.0] {
                let mut f = BusFilter::new(hz);
                let (mut hp, mut lp, mut hist, mut idx) = ([0.0; 2], [0.0; 2], [0.0; 2 * BLIP_TAPS], 0);
                for block in [1usize, 7, 64, 2048, 3, 4096, 30, 31, 32] {
                    let x: Vec<f32> = (0..block).map(|i| if i % 5 == 0 { 0.0 } else { rnd() * 0.3 }).collect();
                    let base: Vec<f32> = (0..block).map(|_| rnd()).collect();
                    let (mut a, mut b) = (base.clone(), base.clone());
                    f.live_force(0);
                    f.process(0, &x, &mut a);
                    reference_filter(&f, &x, &mut b, &mut hp, &mut lp, &mut hist, &mut idx);
                    assert!(a.iter().zip(&b).all(|(p, q)| p.to_bits() == q.to_bits()), "block {block}");
                }
                // Stereo pair: identical inputs run once, different inputs run twice.
                let mut g = BusFilter::new(hz);
                let mut h2 = BusFilter::new(hz);
                for k in 0..6 {
                    let x: Vec<f32> = (0..500).map(|_| rnd() * 0.2).collect();
                    let y: Vec<f32> = if k % 2 == 0 { x.clone() } else { x.iter().map(|v| v * 0.5).collect() };
                    let (mut oa, mut ob, mut pa, mut pb) = (vec![0.1f32; 500], vec![0.2f32; 500], vec![0.1f32; 500], vec![0.2f32; 500]);
                    g.process_pair(2, 3, [&x, &y], [&mut oa, &mut ob]);
                    h2.process(2, &x, &mut pa);
                    h2.process(3, &y, &mut pb);
                    assert!(oa.iter().zip(&pa).chain(ob.iter().zip(&pb)).all(|(p, q)| p.to_bits() == q.to_bits()));
                }
            }
        }
    }
    #[test]
    fn filter_silence_flushes_to_exact_zero() {
        let mut f = BusFilter::new(44100.0);
        let x = vec![1f32; 4096];
        let mut y = vec![0f32; 4096];
        f.process(1, &x, &mut y);
        let z = vec![0f32; 44100 * 30];
        let mut y = vec![0f32; z.len()];
        f.process(1, &z, &mut y);
        assert!(y[y.len() - 100..].iter().all(|&v| v == 0.0));
        let st = &f.streams[1];
        assert!(!st.live, "{:?} {:?} {:?}", st.hp, st.lp, st.tail.iter().find(|&&v| v != 0.0));
    }

    #[cfg(not(feature = "pre-e"))]
    fn render_song(channels: &[(usize, i32)]) -> (crate::Synth, Vec<f32>) {
        use crate::{PreparedSong, Synth};
        use cb_model::{Note, Song};
        let mut song = Song::default();
        song.parts_per_beat=4;
        for &(ch, pitch) in channels {
            song.channels[ch].instruments[0].state = cb_model::DeviceState::new(4);
            song.channels[ch].bars[0] = 1;
            song.channels[ch].patterns[0].notes = vec![Note::new(pitch, 0, 8, 15, false)];
        }
        let p = PreparedSong::new(&song);
        let mut synth = Synth::new(&song);
        synth.set_prepared(p);
        let (mut l, mut r) = (vec![0.; 8192], vec![0.; 8192]);
        synth.synthesize(&mut l, &mut r);
        (synth, l)
    }
    #[cfg(not(feature = "pre-e"))]
    #[test]
    fn engine_lone_full_pulse_has_no_residual_and_two_compress() {
        let (s, l) = render_song(&[(0, 36)]);
        assert!(l.iter().any(|&x| x != 0.));
        assert!(s.bus_residual_state().iter().all(|h| h[0] == 0.0 && h[1] == 0.0));
        let (mut s, _) = render_song(&[(0, 36), (1, 43)]);
        // A band-limited edge can ring either side of its DC level. Inspect a
        // span rather than assuming sample 8191 lands on a negative residual.
        let mut compressed = false;
        for _ in 0..256 {
            s.synthesize(&mut [0.0], &mut [0.0]);
            compressed |= s.bus_residual_state().iter().any(|h| h[0] < -1e-8);
        }
        assert!(compressed);
    }
}
