#[cfg(not(feature = "browser-math"))]
pub use crate::v8_pow::pow;
#[cfg(not(feature = "browser-math"))]
pub use crate::v8_trig::{cos, sin};
#[cfg(not(feature = "browser-math"))]
pub use libm::{exp, log, sqrt};
pub fn js_round(x: f64) -> f64 {
    let r = x.floor();
    if x - r >= 0.5 {
        r + 1.0
    } else {
        r
    }
}

// Offline browser exports use the same host Math implementation as the golden
// editor. Modern browsers and Node can differ by one ULP in transcendentals.
#[cfg(feature = "browser-math")]
mod host {
    #[link(wasm_import_module = "math")]
    extern "C" {
        #[link_name = "pow"]
        fn host_pow(x: f64, y: f64) -> f64;
        #[link_name = "sin"]
        fn host_sin(x: f64) -> f64;
        #[link_name = "cos"]
        fn host_cos(x: f64) -> f64;
        #[link_name = "exp"]
        fn host_exp(x: f64) -> f64;
        #[link_name = "log"]
        fn host_log(x: f64) -> f64;
        #[link_name = "sqrt"]
        fn host_sqrt(x: f64) -> f64;
    }
    pub fn pow(x: f64, y: f64) -> f64 {
        unsafe { host_pow(x, y) }
    }
    pub fn sin(x: f64) -> f64 {
        unsafe { host_sin(x) }
    }
    pub fn cos(x: f64) -> f64 {
        unsafe { host_cos(x) }
    }
    pub fn exp(x: f64) -> f64 {
        unsafe { host_exp(x) }
    }
    pub fn log(x: f64) -> f64 {
        unsafe { host_log(x) }
    }
    pub fn sqrt(x: f64) -> f64 {
        unsafe { host_sqrt(x) }
    }
}
#[cfg(feature = "browser-math")]
pub use host::*;
