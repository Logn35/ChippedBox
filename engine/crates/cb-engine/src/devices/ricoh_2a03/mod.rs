// Ricoh 2A03 (NES APU) devices. Rust modules cannot start with a digit, hence
// `ricoh_2a03`; device keys and labels are "2a03_pulse" / "2A03" etc.
pub mod noise;
pub mod period;
pub mod pulse;
pub mod sweep;
pub use noise::Noise2A03;
pub use pulse::Pulse2A03;

pub(crate) mod reconstruction;

pub mod dpcm_encode;

pub mod dpcm;
