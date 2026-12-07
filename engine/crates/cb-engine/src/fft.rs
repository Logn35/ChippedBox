use crate::jsmath::{cos, sin};
// Literal inverse real FFT, legacy FFT.ts:282-389. All array stores round.
pub fn inverse_real_fft_f32(a: &mut [f32]) {
    let n = a.len();
    assert!(n >= 4 && n.is_power_of_two());
    let passes = n.trailing_zeros();
    for pass in (2..passes).rev() {
        let sub = 1usize << pass;
        let mid = sub >> 1;
        let stride = sub << 1;
        let angle = std::f64::consts::PI * 2.0 / stride as f64;
        let ci = cos(angle);
        let si = sin(angle);
        let mult = 2.0 * ci;
        for start in (0..n).step_by(stride) {
            let b = start + sub;
            let end = b + sub;
            let ra = a[start] as f64;
            let ib = a[b] as f64;
            a[start] = (ra + ib) as f32;
            a[start + mid] = (a[start + mid] as f64 * 2.0) as f32;
            a[b] = (ra - ib) as f32;
            a[b + mid] = (a[b + mid] as f64 * 2.0) as f32;
            let (mut c, mut s, mut cp, mut sp) = (ci, -si, 1.0, 0.0);
            for i in 1..mid {
                let (a0, a1, b0, b1) = (start + i, b - i, b + i, end - i);
                let (r0, r1, i0, i1) = (a[a0] as f64, a[a1] as f64, a[b0] as f64, a[b1] as f64);
                let ta = r0 - r1;
                let tb = i0 + i1;
                a[a0] = (r0 + r1) as f32;
                a[a1] = (i1 - i0) as f32;
                a[b0] = (ta * c - tb * s) as f32;
                a[b1] = (tb * c + ta * s) as f32;
                let ct = mult * c - cp;
                let st = mult * s - sp;
                cp = c;
                sp = s;
                c = ct;
                s = st;
            }
        }
    }
    for i in (0..n).step_by(4) {
        let r0 = a[i] as f64;
        let r1 = a[i + 1] as f64 * 2.0;
        let i2 = a[i + 2] as f64;
        let i3 = a[i + 3] as f64 * 2.0;
        let ta = r0 + i2;
        let tb = r0 - i2;
        a[i] = (ta + r1) as f32;
        a[i + 1] = (ta - r1) as f32;
        a[i + 2] = (tb + i3) as f32;
        a[i + 3] = (tb - i3) as f32;
    }
    for i in 0..n {
        let j = i.reverse_bits() >> (usize::BITS - passes);
        if j > i {
            a.swap(i, j);
        }
    }
}
