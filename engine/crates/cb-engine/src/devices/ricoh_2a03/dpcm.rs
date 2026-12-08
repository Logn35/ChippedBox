//! Clean-room DMC output unit, NESdev APU DMC / APU Glossary.
//! Fixed storage: trigger and render never allocate. A cut leaves the shift
//! register intact; only its following byte comes from the new sample.
use super::dpcm_encode::{step, CPU_HZ, MAX_BYTES, PERIODS};
#[derive(Clone, Debug)]
pub struct Dmc {
    data: [u8; MAX_BYTES],
    len: usize,
    cursor: usize,
    shift: u8,
    bits: u8,
    silent: bool,
    looped: bool,
    pub level: u8,
    pub rate: u8,
    remaining: f64,
}
impl Default for Dmc {
    fn default() -> Self {
        Self {
            data: [0; MAX_BYTES],
            len: 0,
            cursor: 0,
            shift: 0,
            bits: 0,
            silent: true,
            looped: false,
            level: 0,
            rate: 15,
            remaining: 54.0,
        }
    }
}
impl Dmc {
    pub fn trigger(&mut self, data: &[u8], rate: u8, looped: bool, start: Option<u8>) {
        self.len = data.len().min(MAX_BYTES);
        self.data[..self.len].copy_from_slice(&data[..self.len]);
        self.cursor = 0;
        self.rate = rate.min(15);
        self.looped = looped;
        if let Some(n) = start {
            self.level = n.min(127);
        }
    }
    pub fn cut(&mut self) {
        self.len = 0;
        self.cursor = 0;
        self.looped = false;
    }
    fn clock(&mut self) {
        if self.bits == 0 {
            if self.cursor == self.len && self.looped {
                self.cursor = 0;
            }
            self.silent = self.cursor >= self.len;
            if !self.silent {
                self.shift = self.data[self.cursor];
                self.cursor += 1;
            }
            self.bits = 8;
        }
        if !self.silent {
            self.level = step(self.level, self.shift & 1 != 0);
        }
        self.shift >>= 1;
        self.bits -= 1;
    }
    /// Exact average held DAC over one audio sample, including fractional events.
    /// Changing rate only affects the reload at the next expiration.
    pub fn sample(&mut self, hz: f64) -> f64 {
        let cycles = CPU_HZ / hz;
        let mut left = cycles;
        let mut area = 0.0;
        while left > 0.0 {
            let span = left.min(self.remaining);
            area += span * self.level as f64;
            self.remaining -= span;
            left -= span;
            if self.remaining <= 1e-10 {
                self.clock();
                self.remaining = PERIODS[self.rate as usize] as f64;
            }
        }
        area / cycles
    }
}
/// Semitone offset mapped by nearest logarithmic hardware frequency; ties lower.
pub fn bent_rate(base: u8, semitones: f64) -> u8 {
    if semitones == 0.0 {
        return base.min(15);
    }
    // Precomputed 12*log2(428/period): no transcendental work per rate search.
    const PITCH: [f64; 16] = [
        0.0,
        2.0593365368423884,
        3.9849126031613418,
        5.0344666981654145,
        6.9791477954730894,
        9.033387595547774,
        11.055456287831511,
        12.0,
        14.059336536842389,
        17.034466698165414,
        19.100638402757578,
        20.897603836813765,
        24.162558382055373,
        27.984912603161341,
        30.858503819506019,
        35.838953810852139,
    ];
    let target = PITCH[base.min(15) as usize] + semitones;
    (0..16)
        .min_by(|&a, &b| {
            (PITCH[a] - target)
                .abs()
                .total_cmp(&(PITCH[b] - target).abs())
        })
        .unwrap() as u8
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bits_clamp_hold_loop_and_start() {
        let mut d = Dmc::default();
        d.trigger(&[0b00000101], 15, false, Some(64));
        let mut got = vec![];
        for _ in 0..10 {
            d.clock();
            got.push(d.level);
        }
        assert_eq!(got, [66, 64, 66, 64, 62, 60, 58, 56, 56, 56]);
        d.trigger(&[255], 15, true, None);
        for _ in 0..200 {
            d.clock();
        }
        assert_eq!(d.level, 126);
        d.trigger(&[0], 15, true, Some(1));
        for _ in 0..200 {
            d.clock();
        }
        assert_eq!(d.level, 1);
    }
    #[test]
    fn cut_finishes_current_shift_byte() {
        let mut d = Dmc::default();
        d.trigger(&[255, 255], 15, false, Some(0));
        d.clock();
        d.cut();
        d.trigger(&[0], 15, false, None);
        for _ in 0..7 {
            d.clock();
        }
        assert_eq!(d.level, 16);
        d.clock();
        assert_eq!(d.level, 14);
    }
    #[test]
    fn rate_rewrite_does_not_reload_countdown() {
        let mut d = Dmc::default();
        d.trigger(&[255], 0, false, Some(0));
        d.sample(CPU_HZ / 20.0);
        assert_eq!(d.remaining, 34.0);
        d.rate = 15;
        d.sample(CPU_HZ / 34.0);
        assert_eq!(d.level, 2);
        assert_eq!(d.remaining, 54.0);
        for i in 0..16 {
            assert_eq!(bent_rate(i, 0.0), i);
        }
        assert_eq!(bent_rate(15, 100.0), 15);
        assert_eq!(bent_rate(0, -100.0), 0);
    }
    #[test]
    fn averaging_and_chunking_are_deterministic() {
        let mut a = Dmc::default();
        a.trigger(&[0x55; 17], 15, true, Some(64));
        let mut b = a.clone();
        let x: Vec<_> = (0..4096).map(|_| a.sample(44100.0)).collect();
        let y: Vec<_> = (0..16)
            .flat_map(|_| (0..256).map(|_| b.sample(44100.0)).collect::<Vec<_>>())
            .collect();
        assert_eq!(x, y);
        assert!(x.iter().all(|x| (0.0..=127.0).contains(x)));
    }
}

use crate::devices::{Device, NoteCtx, RenderCtx};
use crate::tone::Tone;
use cb_model::legacy::Instrument;
pub struct Dpcm2A03;
impl Device for Dpcm2A03 {
    fn restart_chip(t: &mut Tone) -> bool {
        t.restart_chip();
        true
    }
    fn on_reset(_: &mut Tone) {}
    fn silent(t: &mut Tone, _: &Instrument, _: bool, _: f64, _: usize) {
        t.active = true;
        t.dmc_trigger = false;
    }
    fn cut_release(_: &mut Tone, _: &Instrument) {}
    fn note_on(t: &mut Tone, ctx: &NoteCtx, retrigger: bool) {
        let key = ctx.pitches.first().copied().unwrap_or(-1).max(0) as usize;
        t.dmc_trigger = retrigger || t.dmc_key != key;
        t.dmc_key = key;
    }
    fn params(t: &mut Tone, ctx: &NoteCtx) {
        t.active = true;
        crate::effects::filter::note_setup(t, ctx);
        t.dmc_bend = [ctx.interval_start, ctx.interval_end];
        // DMC has no hardware note envelope. The digital instrument volume is
        // applied to its contribution after the TND nonlinearity.
        t.dmc_gain = crate::mixer::volume(ctx.ins.volume);
        crate::modulators::vibrato::apply(t, ctx.ins, ctx.parts_since);
    }
    fn source_volume(_: &mut Tone, _: &NoteCtx, _: f64, _: f64) -> f64 {
        1.0
    }
    fn bus_group(_: &Instrument) -> u8 {
        crate::bus2a03::DMC
    }
    fn render(t: &mut Tone, i: &Instrument, out: &mut [f32], r: &RenderCtx) {
        let _ = (t, i, out, r);
    }
    fn render_tap(
        t: &mut Tone,
        ins: &Instrument,
        out: &mut [f32],
        r: &RenderCtx,
        u: &mut [f32],
        uf: &mut [f32],
    ) {
        let key = r.kit.get(t.dmc_key).and_then(|k| k.as_ref());
        if t.dmc_trigger {
            if let Some(level) = key.and_then(|k| k.dac_load()) {
                // A register write: any playing sample carries on.
                t.dmc.level = level.min(127);
            } else {
                t.dmc.cut();
                if let Some(k) = key {
                    if let Some(bytes) = r.samples.dpcm(k) {
                        t.dmc.trigger(bytes, k.pitch, k.looped, k.start);
                    }
                }
            }
            t.dmc_trigger = false;
        }
        let n = out.len();
        let tremolo = crate::effects::tremolo::Tremolo::new(ins);
        let mut lp = crate::effects::filter::pitched(t, ins);
        let mut lfo = crate::effects::lfo::Lfo::new(t, r.effect_phase);
        for j in 0..n {
            if let Some(k) = key {
                t.dmc.rate = bent_rate(
                    k.pitch,
                    t.dmc_bend[0]
                        + (t.dmc_bend[1] - t.dmc_bend[0]) * j as f64 / n as f64
                        + if t.vibrato_scale == 0.0 {
                            0.0
                        } else {
                            12.0 * crate::jsmath::log(1.0 + t.vibrato_scale * lfo.y)
                                / std::f64::consts::LN_2
                        },
                );
            }
            let gain = tremolo.gain(&lfo);
            lfo.step();
            let dac = t.dmc.sample(t.rate.hz);
            u[j] = dac as f32;
            // Same calibrated units as the existing triangle/noise bus taps.
            let x = dac * crate::bus2a03::DMC_SCALE * t.dmc_gain * gain;
            uf[j] = x as f32;
            out[j] = lp.process(x) as f32;
        }
        lp.end(t);
    }
    #[cfg(feature = "profile")]
    fn profile_bucket(_: &Instrument) -> usize {
        4
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod engine_tests {
    use crate::Synth;
    use cb_model::{DeviceState, DpcmKey, Note, ParamValue, SampleReference, Song};
    fn song() -> Song {
        let mut song = Song::default();
        let i = &mut song.channels[0].instruments[0];
        i.state = DeviceState::new(4);
        i.state.set("pulse_waveform", ParamValue::Int(2)).unwrap();
        let key = DpcmKey {
            sound: SampleReference::Sound { entry: 1, sound: 0 },
            pitch: 15,
            quality: 15,
            gain: 0,
            looped: true,
            start: Some(64),
            trim_start: 0,
            trim_end: None,
        };
        let mut keys = vec![None; 37];
        keys[36] = Some(key.clone());
        i.state.set("dpcm_kit", ParamValue::DpcmKit(keys)).unwrap();
        song.channels[0].bars[0] = 1;
        song.channels[0].patterns[0].notes = vec![Note::new(36, 0, 1, 15, false)];
        song
    }
    fn synth() -> Synth {
        let song = song();
        let mut s = Synth::new(&song);
        let Some(ParamValue::DpcmKit(keys)) = song.channels[0].instruments[0].state.get("dpcm_kit") else { unreachable!() };
        assert!(s.samples.install_dpcm(keys[36].clone().unwrap(), &[0x33; 17]));
        s
    }
    #[test]
    fn a_dac_load_key_sets_the_level_without_a_sample() {
        let mut s = synth();
        let mut keys = vec![None; 37];
        keys[36] = Some(DpcmKey { sound: SampleReference::Sound { entry: u32::MAX, sound: 0 }, pitch: 15, quality: 15, gain: 0, looped: false, start: Some(40), trim_start: 0, trim_end: None });
        let mut song = song();
        song.channels[0].instruments[0].state.set("dpcm_kit", ParamValue::DpcmKit(keys)).unwrap();
        s = Synth::new(&song);
        let (mut l, mut r) = (vec![0.0; 2048], vec![0.0; 2048]);
        s.synthesize(&mut l, &mut r);
        assert_eq!(s.tones[0].dmc.level, 40);
    }
    #[test]
    fn upload_trigger_hold_and_fresh_seek_are_deterministic() {
        let mut a = synth();
        let mut b = synth();
        let (mut x, mut y) = (vec![0.0; 16384], vec![0.0; 16384]);
        for (l, r) in x.chunks_mut(2048).zip(y.chunks_mut(2048)) {
            a.synthesize(l, r);
        }
        let (mut u, mut v) = (vec![0.0; 16384], vec![0.0; 16384]);
        for (l, r) in u.chunks_mut(128).zip(v.chunks_mut(128)) {
            b.synthesize(l, r);
        }
        assert_eq!(x, u);
        assert!(x.iter().any(|&x| x != 0.0));
        assert!(a.tones[0].dmc.level > 0);
        a.seek(0.0);
        let mut c = synth();
        a.synthesize(&mut x[..2048], &mut y[..2048]);
        c.synthesize(&mut u[..2048], &mut v[..2048]);
        assert_eq!(&x[..2048], &u[..2048]);
    }
}
