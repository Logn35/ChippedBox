// Drum noise device: legacy sampled drum waves (bit-exact legacy). The 2A03
// noise mode (LFSR) is its own device in `ricoh_2a03/noise.rs`; both share the
// drum-channel pitch frame below.
use super::{Device, Frame, NoteCtx, RenderCtx};
use crate::{effects::filter, tone::Tone};
use cb_model::config as c;
use cb_model::legacy::{Instrument, Song};

pub(super) fn drum_frame(ins: &Instrument) -> Frame {
    Frame {
        base: c::drum_base_pitches[ins.wave as usize],
        scale: c::drum_interval,
        damping: if c::drum_wave_is_soft[ins.wave as usize] {
            24.0
        } else {
            60.0
        },
    }
}

pub struct DrumNoise;
impl Device for DrumNoise {
    const DRY_BUS: bool = true;
    fn frame(_: &Song, ins: &Instrument) -> Frame {
        drum_frame(ins)
    }
    fn silent(_: &mut Tone, _: &Instrument, _: bool, _: f64, _: usize) {}
    fn source_volume(t: &mut Tone, ctx: &NoteCtx, sf: f64, sample_time: f64) -> f64 {
        let ins = ctx.ins;
        if c::drum_wave_is_soft[ins.wave as usize] {
            t.filter = (sf * sample_time * c::drum_pitch_filter_mult[ins.wave as usize]).min(1.0);
        }
        c::drum_volume_mult * c::drum_volumes[ins.wave as usize]
    }
    fn on_reset(_: &mut Tone) {}
    fn render(t: &mut Tone, ins: &Instrument, out: &mut [f32], r: &RenderCtx) {
        let wave: &[f32] = &r.drums[ins.wave as usize];
        let mut pd = t.phase_deltas[0] / 32768.0;
        let mut vol = t.volume_starts[0];
        let vd = t.volume_deltas[0];
        let mut phase = t.phases[0] % 1.0;
        let mut lp = filter::fixed(t);
        for x in out {
            let target = wave[(phase * 32768.0) as usize] as f64 * vol;
            let output = lp.process(target);
            vol += vd;
            phase += pd;
            phase -= phase as i32 as f64;
            pd *= t.phase_delta_scale;
            *x = (*x as f64 + output) as f32;
        }
        t.phases[0] = phase;
        lp.end(t);
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(_: &Instrument) -> usize {
        3
    }
}

