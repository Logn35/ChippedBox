// one module per synth device behind the `Device` trait.
//
// `DeviceKind::resolve` is the only place that maps the legacy instrument
// key (channel kind + instrument_type / noise_type) to a device. The core
// (`compute_tone`, `transport`) is generic over `Device` and never branches
// on instrument type; every hook is statically dispatched and inlined.
use crate::{jsmath::pow, tone::Tone};
use cb_model::config as c;
use cb_model::legacy::{Instrument, Song};

pub mod chip;
pub mod fm;
pub mod noise;
mod pulse_common;
pub mod ricoh_2a03;
pub mod vrc6;

pub fn freq(p: f64) -> f64 {
    440.0 * pow(2.0, (p - 69.0) / 12.0)
}

/// Pitch frame of a voice: base pitch, interval scale and volume damping.
#[derive(Clone, Copy)]
pub struct Frame {
    pub base: f64,
    pub scale: f64,
    pub damping: f64,
}

/// Per-tone note state computed by the device-agnostic part of computeTone.
pub struct NoteCtx<'a> {
    pub s: &'a Song,
    pub ins: &'a Instrument,
    pub pitches: &'a [i32],
    pub note_start: i32,
    pub parts_since: i32,
    pub pts: f64,
    pub pte: f64,
    pub start: f64,
    pub stop: f64,
    pub reset: bool,
    pub interval_start: f64,
    pub interval_end: f64,
    pub env_start: f64,
    pub env_end: f64,
    pub trans_start: f64,
    pub trans_end: f64,
    pub decay_start: f64,
    pub decay_end: f64,
    /// Note (pin) volume as a linear 0..1 fraction at the start of this run.
    pub linear_volume: f64,
    pub arp: i32,
    pub seconds: f64,
    pub n: usize,
    pub frame: Frame,
}

pub struct RenderCtx<'a> {
    pub effect_phase: f64,
    pub kit: &'a [Option<cb_model::DpcmKey>],
    pub samples: &'a crate::samples::SampleStore,
    pub drums: &'a [Vec<f32>; 5],
}

pub trait Device {
    /// Mix into the dry bus (true) or the reverb send bus (false).
    const DRY_BUS: bool = false;
    /// Monophonic chip voice: a chord note is a note-level arpeggio (`note_arp`)
    /// instead of the BeepBox chord stage. Off under `pre-e`.
    const CHORD_ARP: bool = false;
    fn frame(s: &Song, ins: &Instrument) -> Frame {
        let _ = ins;
        Frame {
            base: c::key_transposes[s.key as usize] + (s.octave * 12) as f64,
            scale: 1.0,
            damping: 48.0,
        }
    }
    /// Fresh hardware start at a transport discontinuity. Software devices retain
    /// their existing transport behavior. Returns whether this is a chip host.
    fn restart_chip(_t: &mut Tone) -> bool { false }
    /// No note under the playhead.
    fn silent(t: &mut Tone, ins: &Instrument, was_active: bool, prev_delta: f64, n: usize) {
        let _ = (ins, was_active, prev_delta, n);
        t.reset();
    }
    fn cut_release(t: &mut Tone, _ins: &Instrument) { t.reset(); }
    /// A note is sounding; `retrigger` is note start or a new live press.
    fn note_on(t: &mut Tone, ctx: &NoteCtx, retrigger: bool) {
        let _ = (t, ctx, retrigger);
    }
    /// Per-tone parameters. Defaults to the shared single-oscillator path.
    fn params(t: &mut Tone, ctx: &NoteCtx) {
        crate::compute_tone::oscillator_params::<Self>(t, ctx);
    }
    /// Start/end frequency; may override the pitch volume factors.
    fn frequencies(
        ctx: &NoteCtx,
        pitch: f64,
        sp: f64,
        ep: f64,
        pvs: &mut f64,
        pve: &mut f64,
    ) -> (f64, f64) {
        let _ = (pitch, pvs, pve);
        (freq(ctx.frame.base + sp), freq(ctx.frame.base + ep))
    }
    /// Sets the tone filter and returns the source volume multiplier.
    fn source_volume(t: &mut Tone, ctx: &NoteCtx, sf: f64, sample_time: f64) -> f64;
    fn on_reset(t: &mut Tone) {
        t.reset();
    }
    fn phase_delta_scale(ctx: &NoteCtx, sf: f64, ef: f64) -> f64 {
        let _ = (sf, ef);
        pow(
            2.0,
            ((ctx.interval_end - ctx.interval_start) * ctx.frame.scale / 12.0) / ctx.n as f64,
        )
    }
    fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx);
    /// Note-volume envelope factors (start, end) of this run; 2A03 devices
    /// quantise the note volume to linear 0-15 levels instead ().
    fn envelope(t: &mut Tone, ctx: &NoteCtx, start: f64, end: f64) -> (f64, f64) {
        let _ = (t, ctx);
        (start, end)
    }
    /// 2A03 bus group (`bus2a03::{NONE, PULSE, TRIANGLE, NOISE}`).
    fn bus_group(ins: &Instrument) -> u8 {
        let _ = ins;
        crate::bus2a03::NONE
    }
    /// Render plus the 2A03 bus taps (DAC level units, unipolar float waveform).
    fn render_tap(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx, u: &mut [f32], uf: &mut [f32]) {
        let _ = (u, uf);
        Self::render(t, ins, out, r)
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(ins: &Instrument) -> usize;
}

/// Shared pitched filter + volume (legacy chip/pulse path), before device boosts.
pub fn pitched_source_volume(t: &mut Tone, ctx: &NoteCtx, wave_volume: f64) -> f64 {
    let ins = ctx.ins;
    crate::effects::filter::note_setup(t, ctx);
    0.27 * 0.5
        * wave_volume
        * crate::effects::filter::volume(ins)
        * c::chorus_volumes[ins.chorus as usize]
}

/// A device that computes like chip but renders nothing (unknown pitched types).
pub struct Silent;
impl Device for Silent {
    fn source_volume(t: &mut Tone, ctx: &NoteCtx, _: f64, _: f64) -> f64 {
        chip::Chip::source_volume(t, ctx, 0.0, 0.0)
    }
    fn render(_: &mut Tone, _: &Instrument, _: &mut [f32], _: &RenderCtx) {}
    #[cfg(feature = "profile")]
    fn profile_bucket(_: &Instrument) -> usize {
        4
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeviceKind {
    Chip,
    Fm,
    Pulse2A03,
    Dpcm2A03,
    Vrc6,
    DrumNoise,
    Noise2A03,
    Silent,
}

macro_rules! dispatch {
    ($kind:expr, $D:ident => $body:expr) => {
        match $kind {
            DeviceKind::Chip => {
                type $D = chip::Chip;
                $body
            }
            DeviceKind::Fm => {
                type $D = fm::Fm;
                $body
            }
            DeviceKind::Dpcm2A03 => { type $D = ricoh_2a03::dpcm::Dpcm2A03; $body }
            DeviceKind::Pulse2A03 => {
                type $D = ricoh_2a03::Pulse2A03;
                $body
            }
            DeviceKind::Vrc6 => {
                type $D = vrc6::Vrc6;
                $body
            }
            DeviceKind::DrumNoise => {
                type $D = noise::DrumNoise;
                $body
            }
            DeviceKind::Noise2A03 => {
                type $D = ricoh_2a03::Noise2A03;
                $body
            }
            DeviceKind::Silent => {
                type $D = Silent;
                $body
            }
        }
    };
}

impl DeviceKind {
    /// The single mapping from the legacy instrument key to a device.
    pub fn resolve(drum_channel: bool, ins: &Instrument) -> Self {
        if drum_channel {
            if ins.noise_type == 1 {
                Self::Noise2A03
            } else {
                Self::DrumNoise
            }
        } else {
            match ins.instrument_type {
                0 => Self::Chip,
                1 => Self::Fm,
                3 if ins.pulse_waveform == 2 => if cfg!(feature="pre-e") {Self::Silent} else {Self::Dpcm2A03},
                3 => Self::Pulse2A03,
                4 => Self::Vrc6,
                _ => Self::Silent,
            }
        }
    }
    #[allow(clippy::too_many_arguments)]
    pub fn compute(
        self,
        t: &mut Tone,
        s: &Song,
        ins: &Instrument,
        pattern: Option<&cb_model::Pattern>,
        time: i32,
        arp: i32,
        countdown: usize,
        spa: usize,
        n: usize,
        live: Option<(&[i32], i32)>,
    ) {
        dispatch!(self, D => crate::compute_tone::compute::<D>(t, s, ins, pattern, time, arp, countdown, spa, n, live))
    }
    pub fn render(self, t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx) {
        dispatch!(self, D => D::render(t, ins, out, r))
    }
    pub fn bus_group(self, ins: &Instrument) -> u8 {
        dispatch!(self, D => D::bus_group(ins))
    }
    pub fn render_tap(self, t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx, u: &mut [f32], uf: &mut [f32]) {
        dispatch!(self, D => D::render_tap(t, ins, out, r, u, uf))
    }
    pub fn restart_chip(self, t: &mut Tone) -> bool {
        dispatch!(self, D => D::restart_chip(t))
    }
    pub fn dry_bus(self) -> bool {
        dispatch!(self, D => D::DRY_BUS)
    }
    #[cfg(feature = "profile")]
    pub fn profile_bucket(self, ins: &Instrument) -> usize {
        dispatch!(self, D => D::profile_bucket(ins))
    }
}
