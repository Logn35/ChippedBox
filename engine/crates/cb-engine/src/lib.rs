#![cfg_attr(not(feature = "browser-math"), forbid(unsafe_code))]
pub mod bus2a03;
pub mod mixer;
mod compute_tone;
pub mod devices;
pub mod drums;
pub mod effects;
pub mod fft;
pub mod jsmath;
pub mod modulators;
mod post;
pub mod rate;
pub mod rng;
pub mod samples;
pub mod tables;
pub mod tone;
mod transport;
pub use transport::{PreparedSong, Synth};
pub fn render_offline(song: &cb_model::Song, frames: usize) -> (Vec<f32>, Vec<f32>) {
    render_offline_with_samples(song, frames, samples::SampleStore::default())
}
/// Supply the decoded session originals to native/offline renders too.
pub fn render_offline_with_samples(
    song: &cb_model::Song,
    frames: usize,
    samples: samples::SampleStore,
) -> (Vec<f32>, Vec<f32>) {
    let mut synth = Synth::new(song);
    synth.samples = samples;
    synth.prepare_samples();
    synth.enable_outro = true;
    synth.loop_count = 1;
    let mut l = vec![0.0; frames];
    let mut r = vec![0.0; frames];
    for (l, r) in l.chunks_mut(4096).zip(r.chunks_mut(4096)) {
        synth.synthesize(l, r);
    }
    (l, r)
}

#[cfg(not(feature = "browser-math"))]
mod v8_pow;

#[cfg(not(feature = "browser-math"))]
mod v8_trig;
