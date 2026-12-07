use crate::tables;
pub struct Post {
    pub sample_rate: f64,
    reverb_dirty: bool,
    lines: [Vec<f32>; 2],
    feedback: [[f64; 4]; 2],
    pos: usize,
    pub limit: f64,
    /// Per-block scratch for the split limiter (mixed output L/R,
    /// limiter target, then limiter state). Sized on first use.
    scratch: [Vec<f64>; 4],
    #[cfg(feature = "test-fixture")]
    pub bypass: bool,
    #[cfg(feature = "test-fixture")]
    pub input_gain: f64,
    #[cfg(feature = "test-fixture")]
    pub trace: Vec<f32>,
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_dry_callbacks_and_reverb_switches() {
        let mut optimized = Post::default();
        let mut clearing = Post::default();
        for reverb in [0, 0, 3, 0, 0, 0, 2, 3, 0, 0] {
            let input: Vec<f32> = (0..2048)
                .map(|i| if i % 37 == 0 { 0.25 } else { -0.0 })
                .collect();
            let mut a = (input.clone(), input.clone());
            let mut b = a.clone();
            // Force the former unconditional clear, including consecutive dry blocks.
            clearing.reverb_dirty = true;
            optimized.process(&mut a.0, &mut a.1, &input, &input, reverb, 0.8);
            clearing.process(&mut b.0, &mut b.1, &input, &input, reverb, 0.8);
            assert!(a
                .0
                .iter()
                .chain(&a.1)
                .zip(b.0.iter().chain(&b.1))
                .all(|(a, b)| a.to_bits() == b.to_bits()));
            assert_eq!(optimized.limit.to_bits(), clearing.limit.to_bits());
            assert_eq!(optimized.pos, clearing.pos);
        }
    }
    #[test]
    fn reference_impulses() {
        for reverb in 0..4 {
            let n = 24000;
            let mut p = Post::default();
            let (mut l, mut r, mut rl, mut rr) =
                (vec![0.0; n], vec![0.0; n], vec![0.0; n], vec![0.0; n]);
            l[0] = 0.25;
            r[2] = -0.5;
            rl[3] = 1.0;
            rr[5] = -0.75;
            p.process(&mut l, &mut r, &rl, &rr, reverb, 1.0);
            let bytes: Vec<u8> = l
                .iter()
                .zip(&r)
                .flat_map(|(&l, &r)| [l, r].into_iter().flat_map(|x| x.to_le_bytes()))
                .collect();
            let fixtures = if cfg!(feature = "legacy-mix") { "fixtures" } else { "mix-b-fixtures" };
            let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(format!(
                "../../../../tests/engine-parity/{fixtures}/impulse-{reverb}.f32"
            ));
            assert_eq!(
                bytes,
                std::fs::read(path).expect("run dump-fixtures.cjs"),
                "reverb {reverb}"
            );
        }
    }
}
impl Default for Post {
    fn default() -> Self {
        Self {
            sample_rate: 44100.0,
            reverb_dirty: false,
            lines: [vec![0.0; 16384], vec![0.0; 16384]],
            feedback: [[0.0; 4]; 2],
            pos: 0,
            limit: 0.0,
            // Preallocated: growing WASM memory mid-render detaches the host's views.
            scratch: std::array::from_fn(|_| vec![0.0; 4096]),
            #[cfg(feature = "test-fixture")]
            bypass: false,
            #[cfg(feature = "test-fixture")]
            input_gain: 1.0,
            #[cfg(feature = "test-fixture")]
            trace: vec![],
        }
    }
}
impl Post {
    pub fn reset_reverb(&mut self) {
        self.reverb_dirty = false;
        for line in &mut self.lines {
            line.fill(0.0);
        }
        self.feedback = [[0.0; 4]; 2];
        self.pos = 0;
    }

    /// The reverb network for one sample and side: returns the mixed output.
    #[inline(always)]
    fn reverb_side(&mut self, side: usize, dry: f64, input: f64, reverb: f64) -> f64 {
        let p = self.pos;
        let p1 = (p + 3041) & 0x3fff;
        let p2 = (p + 6426) & 0x3fff;
        let p3 = (p + 10907) & 0x3fff;
        let line = &mut self.lines[side];
        let f = &mut self.feedback[side];
        let d0 = line[p] as f64 + input;
        let d1 = line[p1] as f64;
        let d2 = line[p2] as f64;
        let d3 = line[p3] as f64;
        let t0 = -d0 + d1;
        let t1 = -d0 - d1;
        let t2 = -d2 + d3;
        let t3 = -d2 - d3;
        f[0] += ((t0 + t2) * reverb - f[0]) * 0.5;
        f[1] += ((t1 + t3) * reverb - f[1]) * 0.5;
        f[2] += ((t0 - t2) * reverb - f[2]) * 0.5;
        f[3] += ((t1 - t3) * reverb - f[3]) * 0.5;
        line[p1] = f[0] as f32;
        line[p2] = f[1] as f32;
        line[p3] = f[2] as f32;
        line[p] = f[3] as f32;
        dry + d0 + d1 + d2 + d3
    }
    /// Frozen legacy limiter (`legacy-mix`): one fused per-sample loop, unchanged.
    fn legacy_limiter(&mut self, l: &mut [f32], r: &mut [f32], rev_l: &[f32], rev_r: &[f32], reverb: f64, volume: f64) {
        let mut limit = self.limit;
        for i in 0..l.len() {
            let mut output = [0.0; 2];
            for side in 0..2 {
                let dry = if side == 0 { l[i] } else { r[i] } as f64;
                let input = if side == 0 { rev_l[i] } else { rev_r[i] } as f64;
                output[side] = if reverb <= 0.0 { dry + input } else { self.reverb_side(side, dry, input, reverb) };
            }
            if reverb > 0.0 {
                self.pos = (self.pos + 1) & 0x3fff;
            }
            let abs = output[0].abs().max(output[1].abs());
            if limit < abs {
                limit = abs;
            }
            let mult = volume / (limit * 0.75 + 0.25);
            #[cfg(feature = "test-fixture")]
            let mult = { let m = if self.bypass { volume } else { mult }; self.trace.push(m as f32); m };
            l[i] = (output[0] * mult) as f32;
            r[i] = (output[1] * mult) as f32;
            limit -= 1.0 / (2.0 * self.sample_rate);
        }
        self.limit = limit;
    }
    /// The Mix B limiter split into three passes with
    /// the same per-sample operations, so the output is bit-identical:
    /// 1. mix (and reverb) into f64 scratch, plus the limiter target per sample;
    /// 2. the serial `limit` recurrence alone (sub, cmp/select, mul, add);
    /// 3. a branch-free pass for the divisor select, `volume / divisor` and the two
    ///    multiplies. IEEE division and multiplication are exact per lane, so the
    ///    vectorised pass produces the same bits as the fused scalar loop.
    #[allow(clippy::too_many_arguments)]
    fn split_limiter(&mut self, l: &mut [f32], r: &mut [f32], rev_l: &[f32], rev_r: &[f32], reverb: f64, volume: f64, rise: f64, decay: f64) {
        let n = l.len();
        for buf in &mut self.scratch {
            if buf.len() < n {
                buf.resize(n, 0.0);
            }
        }
        let mut scratch = std::mem::take(&mut self.scratch);
        {
            let [ol, or, target, _] = &mut scratch;
            let (ol, or, target) = (&mut ol[..n], &mut or[..n], &mut target[..n]);
            if reverb <= 0.0 {
                for i in 0..n {
                    ol[i] = l[i] as f64 + rev_l[i] as f64;
                    or[i] = r[i] as f64 + rev_r[i] as f64;
                }
            } else {
                for i in 0..n {
                    ol[i] = self.reverb_side(0, l[i] as f64, rev_l[i] as f64, reverb);
                    or[i] = self.reverb_side(1, r[i] as f64, rev_r[i] as f64, reverb);
                    self.pos = (self.pos + 1) & 0x3fff;
                }
            }
            for i in 0..n {
                // Limiter settings: both thresholds and ratios = 1, masterGain = 1.
                #[cfg(feature = "test-fixture")]
                { ol[i] *= self.input_gain; or[i] *= self.input_gain; }
                let abs = ol[i].abs().max(or[i].abs());
                target[i] = if abs > 1.0 { 1.05 * abs } else { abs * 0.8 + 0.25 };
            }
        }
        {
            let [_, _, target, lim] = &mut scratch;
            let mut limit = self.limit;
            for (t, out) in target[..n].iter().zip(&mut lim[..n]) {
                limit += (t - limit) * if limit < *t { rise } else { decay };
                *out = limit;
            }
            self.limit = limit;
        }
        {
            let [ol, or, _, lim] = &scratch;
            for i in 0..n {
                let limit = lim[i];
                let mult = volume / if limit >= 1.0 { limit * 1.05 } else { limit * 0.8 + 0.25 };
                #[cfg(feature = "test-fixture")]
                let mult = { let m = if self.bypass { volume } else { mult }; self.trace.push(m as f32); m };
                l[i] = (ol[i] * mult) as f32;
                r[i] = (or[i] * mult) as f32;
            }
        }
        self.scratch = scratch;
    }

    pub fn process(
        &mut self,
        l: &mut [f32],
        r: &mut [f32],
        rev_l: &[f32],
        rev_r: &[f32],
        reverb: i32,
        volume: f64,
    ) {
        let reverb = tables::reverb(reverb as usize);
        if reverb > 0.0 {
            self.reverb_dirty = true;
        }
        let rise = 1.0 - crate::jsmath::pow(0.5, 4000.0 / self.sample_rate);
        let decay = 1.0 - crate::jsmath::pow(0.5, 4.0 / self.sample_rate);
        // Without the barrier LLVM sinks `1 - pow` into the loop as
        // `1 - select(..)`, adding a subtract to the limiter's per-sample serial
        // recurrence (cmp, blend, sub, mul, add). Same values, shorter chain.
        let (rise, decay) = std::hint::black_box((rise, decay));
        if cfg!(feature = "legacy-mix") {
            self.legacy_limiter(l, r, rev_l, rev_r, reverb, volume);
        } else {
            self.split_limiter(l, r, rev_l, rev_r, reverb, volume, rise, decay);
        }
        // No dry callback writes delay/feedback state. Once cleared, clearing it
        // again is redundant (including its signed-zero representation).
        if reverb <= 0.0 && self.reverb_dirty {
            self.reset_reverb();
        }
    }
}
