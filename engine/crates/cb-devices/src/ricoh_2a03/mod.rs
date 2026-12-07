// MIT. Ricoh 2A03 (NES APU) devices. Rust modules cannot start with a digit,
// hence `ricoh_2a03`; device ids are "2a03_pulse" etc. The 2A03 noise mode
// stays a `noise_type` of the "noise" device in the model (its DSP is its own
// engine device, cb-engine `devices/ricoh_2a03/noise.rs`).
pub mod pulse;
