//
// ====================================================
// Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
//
// Developed at SunSoft, a Sun Microsystems, Inc. business.
// Permission to use, copy, modify, and distribute this
// software is freely granted, provided that this notice
// is preserved.
// ====================================================

const S1: f64 = -1.66666666666666324348e-01; /* 0xBFC55555, 0x55555549 */
const S2: f64 = 8.33333333332248946124e-03; /* 0x3F811111, 0x1110F8A6 */
const S3: f64 = -1.98412698298579493134e-04; /* 0xBF2A01A0, 0x19C161D5 */
const S4: f64 = 2.75573137070700676789e-06; /* 0x3EC71DE3, 0x57B1FE7D */
const S5: f64 = -2.50507602534068634195e-08; /* 0xBE5AE5E6, 0x8A2B9CEB */
const S6: f64 = 1.58969099521155010221e-10; /* 0x3DE5D93A, 0x5ACFD57C */

// kernel sin function on ~[-pi/4, pi/4] (except on -0), pi/4 ~ 0.7854
// Input x is assumed to be bounded by ~pi/4 in magnitude.
// Input y is the tail of x.
// Input iy indicates whether y is 0. (if iy=0, y assume to be 0).
//
// Algorithm
//      1. Since sin(-x) = -sin(x), we need only to consider positive x.
//      2. Callers must return sin(-0) = -0 without calling here since our
//         odd polynomial is not evaluated in a way that preserves -0.
//         Callers may do the optimization sin(x) ~ x for tiny x.
//      3. sin(x) is approximated by a polynomial of degree 13 on
//         [0,pi/4]
//                               3            13
//              sin(x) ~ x + S1*x + ... + S6*x
//         where
//
//      |sin(x)         2     4     6     8     10     12  |     -58
//      |----- - (1+S1*x +S2*x +S3*x +S4*x +S5*x  +S6*x   )| <= 2
//      |  x                                               |
//
//      4. sin(x+y) = sin(x) + sin'(x')*y
//                  ~ sin(x) + (1-x*x/2)*y
//         For better accuracy, let
//                   3      2      2      2      2
//              r = x *(S2+x *(S3+x *(S4+x *(S5+x *S6))))
//         then                   3    2
//              sin(x) = x + (S1*x + (x *(r-y/2)+y))

fn k_sin(x: f64, y: f64, iy: i32) -> f64 {
    let z = x * x;
    let r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
    let v = z * x;
    if iy == 0 {
        x + v * (S1 + z * r)
    } else {
        x - ((z * (0.5 * y - v * r) - y) - v * S1)
    }
}

// Browser-compatible cosine kernel and medium-argument reduction.
fn k_cos(x: f64, y: f64) -> f64 {
    const C1: f64 = 4.16666666666666019037e-02;
    const C2: f64 = -1.38888888888741095749e-03;
    const C3: f64 = 2.48015872894767294178e-05;
    const C4: f64 = -2.75573143513906633035e-07;
    const C5: f64 = 2.08757232129817482790e-09;
    const C6: f64 = -1.13596475577881948265e-11;
    let ix = ((x.to_bits() >> 32) as u32) & 0x7fffffff;
    if ix < 0x3e400000 {
        return 1.0;
    }
    let z = x * x;
    let r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
    if ix < 0x3fd33333 {
        1.0 - (0.5 * z - (z * r - x * y))
    } else {
        let qx = if ix > 0x3fe90000 {
            0.28125
        } else {
            f64::from_bits(((ix - 0x00200000) as u64) << 32)
        };
        let iz = 0.5 * z - qx;
        let a = 1.0 - qx;
        a - (iz - (z * r - x * y))
    }
}
fn reduce(x: f64) -> (i32, f64, f64) {
    const P1: f64 = 1.57079632673412561417;
    const P1T: f64 = 6.07710050650619224932e-11;
    const P2: f64 = 6.07710050630396597660e-11;
    const P2T: f64 = 2.02226624879595063154e-21;
    const P3: f64 = 2.02226624871116645580e-21;
    const P3T: f64 = 8.47842766036889956997e-32;
    let ix = ((x.to_bits() >> 32) as i32) & 0x7fffffff;
    if ix < 0x4002d97c {
        let mut z = x.abs() - P1;
        let (a, b) = if ix != 0x3ff921fb {
            let a = z - P1T;
            (a, (z - a) - P1T)
        } else {
            z -= P2;
            let a = z - P2T;
            (a, (z - a) - P2T)
        };
        return if x < 0.0 { (-1, -a, -b) } else { (1, a, b) };
    }
    let t = x.abs();
    let n = (t * 6.36619772367581382433e-01 + 0.5) as i32;
    let nf = n as f64;
    let mut r = t - nf * P1;
    let mut w = nf * P1T;
    let mut a = r - w;
    let j = ix >> 20;
    let high = |v: f64| ((v.to_bits() >> 52) & 0x7ff) as i32;
    if j - high(a) > 16 {
        let t = r;
        w = nf * P2;
        r = t - w;
        w = nf * P2T - ((t - r) - w);
        a = r - w;
        if j - high(a) > 49 {
            let t = r;
            w = nf * P3;
            r = t - w;
            w = nf * P3T - ((t - r) - w);
            a = r - w;
        }
    }
    let b = (r - a) - w;
    if x < 0.0 {
        (-n, -a, -b)
    } else {
        (n, a, b)
    }
}
pub fn sin(x: f64) -> f64 {
    let ix = ((x.to_bits() >> 32) as u32) & 0x7fffffff;
    if ix <= 0x3fe921fb {
        if ix < 0x3e400000 {
            return x;
        }
        return k_sin(x, 0.0, 0);
    }
    if ix > 0x413921fb {
        return libm::sin(x);
    }
    let (n, a, b) = reduce(x);
    match n & 3 {
        0 => k_sin(a, b, 1),
        1 => k_cos(a, b),
        2 => -k_sin(a, b, 1),
        _ => -k_cos(a, b),
    }
}
pub fn cos(x: f64) -> f64 {
    let ix = ((x.to_bits() >> 32) as u32) & 0x7fffffff;
    if ix <= 0x3fe921fb {
        return k_cos(x, 0.0);
    }
    if ix > 0x413921fb {
        return libm::cos(x);
    }
    let (n, a, b) = reduce(x);
    match n & 3 {
        0 => k_cos(a, b),
        1 => -k_sin(a, b, 1),
        2 => -k_cos(a, b),
        _ => k_sin(a, b, 1),
    }
}
