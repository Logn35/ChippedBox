// MIT. Note-level arpeggio of the monophonic chip devices: a chord note plays one
// pitch at a time, like the tracker `0xy` effect (docs/design/vrc6-parity-plan.md,
// "Note-level arpeggio"). The lowest pitch is the base, the others are ascending
// offsets, one step per 1/60 s frame; the owner restarts the cycle on a new note.

/// Largest chord a note holds in the editor.
const MAX_CHORD: usize = 4;

#[derive(Clone, Copy, Debug, Default)]
pub struct NoteArp {
    offsets: [i32; MAX_CHORD],
    len: usize,
    step: usize,
}
impl NoteArp {
    /// Loads a note's pitches (any order) and returns the base (lowest) pitch.
    /// The step is kept, so a held note's cycle runs on across voice updates.
    pub fn set(&mut self, pitches: &[i32]) -> i32 {
        self.len = pitches.len().min(MAX_CHORD);
        self.offsets = [0; MAX_CHORD];
        self.offsets[..self.len].copy_from_slice(&pitches[..self.len]);
        let chord = &mut self.offsets[..self.len];
        chord.sort_unstable();
        let base = chord.first().copied().unwrap_or(0);
        for offset in chord {
            *offset -= base;
        }
        base
    }
    pub fn retrigger(&mut self) {
        self.step = 0;
    }
    /// A single note is not an arpeggio.
    pub fn active(&self) -> bool {
        self.len > 1
    }
    /// Offset of the current frame above the base, in the device's pitch units.
    pub fn offset(&self) -> i32 {
        if self.active() {
            self.offsets[self.step % self.len]
        } else {
            0
        }
    }
    pub fn advance(&mut self, frames: usize) {
        if self.active() {
            self.step = (self.step % self.len + frames % self.len) % self.len;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn cycle(arp: &mut NoteArp, frames: usize) -> Vec<i32> {
        (0..frames)
            .map(|_| {
                let offset = arp.offset();
                arp.advance(1);
                offset
            })
            .collect()
    }
    #[test]
    fn lowest_pitch_is_the_base_and_the_rest_ascend_one_per_frame() {
        let mut arp = NoteArp::default();
        assert_eq!(arp.set(&[31, 24, 28]), 24);
        assert_eq!(cycle(&mut arp, 7), [0, 4, 7, 0, 4, 7, 0]);
        // Two notes are a two-step cycle (0xy with y = 0); four cycle all four.
        arp.retrigger();
        arp.set(&[24, 31]);
        assert_eq!(cycle(&mut arp, 4), [0, 7, 0, 7]);
        arp.retrigger();
        arp.set(&[36, 24, 31, 28]);
        assert_eq!(cycle(&mut arp, 5), [0, 4, 7, 12, 0]);
    }
    #[test]
    fn single_notes_stay_put_and_a_retrigger_restarts_the_cycle() {
        let mut arp = NoteArp::default();
        assert_eq!(arp.set(&[40]), 40);
        assert!(!arp.active());
        assert_eq!(cycle(&mut arp, 3), [0, 0, 0]);
        arp.set(&[24, 28, 31]);
        arp.advance(5);
        assert_eq!(arp.offset(), 7);
        arp.set(&[24, 28, 31]);
        assert_eq!(arp.offset(), 7, "a voice update keeps the phase");
        arp.retrigger();
        assert_eq!(arp.offset(), 0);
    }
}

#[cfg(all(test, not(feature = "pre-e")))]
mod render_tests {
    use crate::{PreparedSong, Synth};
    use cb_model::{ModClock, ModShape, Modulator, Note, ParamValue, Song};

    const PULSE_2A03: u16 = 4;
    const VRC6: u16 = 5;
    /// One NTSC frame at 44.1 kHz.
    const FRAME: usize = 735;

    fn chord(pitches: &[i32], start: i32, end: i32) -> Note {
        let mut note = Note::new(pitches[0], start, end, 15, false);
        note.pitches = pitches.to_vec();
        note
    }
    fn synth(device: u16, waveform: i32, notes: Vec<Note>, modulators: Vec<Modulator>) -> (Synth, usize) {
        let mut song = Song::default();
        let noise = device == 3;
        let ch = if noise { song.pitch_channel_count as usize } else { 0 };
        let instrument = &mut song.channels[ch].instruments[0];
        instrument.switch_device(device).unwrap();
        if noise {
            instrument.state.set("noise_type", ParamValue::Int(1)).unwrap();
        } else if device != 1 {
            instrument.state.set("pulse_waveform", ParamValue::Int(waveform)).unwrap();
        }
        if !modulators.is_empty() {
            instrument.state.set("modulators", ParamValue::Mods(modulators)).unwrap();
        }
        song.channels[ch].patterns[0].notes = notes;
        song.channels[ch].bars.fill(1);
        let mut synth = Synth::new(&song);
        synth.set_prepared(PreparedSong::new(&song));
        (synth, ch)
    }
    fn drawn(target: u16, values: &[i32], loop_start: Option<u8>) -> Modulator {
        Modulator {
            target,
            clock: ModClock::Time(16667),
            shape: ModShape::Drawn { values: values.to_vec(), loop_start, release: None },
        }
    }
    /// A value read in the middle of each of the first `frames` frames.
    fn sample(s: &mut Synth, frames: usize, read: impl Fn(&Synth) -> f64) -> Vec<f64> {
        let mut n = FRAME / 2;
        (0..frames)
            .map(|_| {
                s.synthesize(&mut vec![0.0; n], &mut vec![0.0; n]);
                n = FRAME;
                read(s)
            })
            .collect()
    }
    /// Semitones above the sound of the single note 24, per frame.
    fn semitones(device: u16, waveform: i32, notes: Vec<Note>, modulators: Vec<Modulator>, frames: usize) -> Vec<i32> {
        let read = |s: &Synth| s.tones[0].period_delta;
        let (mut single, _) = synth(device, waveform, vec![chord(&[24], 0, 96)], vec![]);
        let base = sample(&mut single, 1, read)[0];
        assert!(base > 0.0);
        let (mut s, _) = synth(device, waveform, notes, modulators);
        sample(&mut s, frames, read).iter().map(|d| (12.0 * (d / base).log2()).round() as i32).collect()
    }

    #[test]
    fn chip_chords_cycle_ascending_from_the_lowest_pitch_one_per_frame() {
        // 2A03 pulse and triangle, VRC6 pulse and saw.
        for (device, waveform) in [(PULSE_2A03, 0), (PULSE_2A03, 1), (VRC6, 0), (VRC6, 1)] {
            let got = semitones(device, waveform, vec![chord(&[31, 24, 28], 0, 96)], vec![], 7);
            assert_eq!(got, [0, 4, 7, 0, 4, 7, 0], "device {device} waveform {waveform}");
        }
        assert_eq!(semitones(PULSE_2A03, 0, vec![chord(&[24, 31], 0, 96)], vec![], 4), [0, 7, 0, 7]);
        assert_eq!(semitones(VRC6, 0, vec![chord(&[36, 24, 31, 28], 0, 96)], vec![], 6), [0, 4, 7, 12, 0, 4]);
    }

    #[test]
    fn a_new_note_restarts_the_cycle() {
        // 4 parts are 4 frames here: without a restart the second note would start at +4.
        let notes = vec![chord(&[24, 28, 31], 0, 4), chord(&[24, 28, 31], 4, 96)];
        assert_eq!(semitones(PULSE_2A03, 0, notes, vec![], 7), [0, 4, 7, 0, 0, 4, 7]);
    }

    #[test]
    fn a_running_instrument_arpeggio_overrides_the_chord_and_relative_adds() {
        let notes = || vec![chord(&[24, 28, 31], 0, 96)];
        for device in [PULSE_2A03, VRC6] {
            // Looped absolute arpeggio: the chord never sounds.
            let looped = semitones(device, 0, notes(), vec![drawn(7, &[12], Some(0))], 5);
            assert_eq!(looped, [12; 5], "device {device}");
            // Finite absolute arpeggio: the chord takes over once it has finished.
            let finite = semitones(device, 0, notes(), vec![drawn(7, &[12, 12], None)], 6);
            assert_eq!(finite, [12, 12, 7, 0, 4, 7], "device {device}");
            // Relative arpeggio accumulates on top of the cycling chord.
            let relative = semitones(device, 0, notes(), vec![drawn(12, &[1], Some(0))], 4);
            assert_eq!(relative, [1, 6, 10, 4], "device {device}");
        }
    }

    #[test]
    fn noise_chords_step_the_period_index() {
        let periods = |notes, modulators, frames| {
            let (mut s, ch) = synth(3, 0, notes, modulators);
            sample(&mut s, frames, move |s: &Synth| {
                let t = &s.tones[ch];
                cb_model::config::two_a03_noise_periods.iter().position(|&p| p == t.noise_clock.period).unwrap() as f64
            })
        };
        // Pitch 2 is period index 13; +3 pitches are 3 indices down (higher).
        assert_eq!(periods(vec![chord(&[8, 2, 5], 0, 96)], vec![], 5), [13., 10., 7., 13., 10.]);
        assert_eq!(periods(vec![chord(&[2, 5], 0, 96)], vec![drawn(7, &[1], Some(0))], 3), [12., 12., 12.]);
    }

    #[test]
    fn other_devices_keep_the_beepbox_chord_stage() {
        let (mut s, _) = synth(1, 0, vec![chord(&[24, 28, 31], 0, 96)], vec![]);
        s.synthesize(&mut [0.0; 64], &mut [0.0; 64]);
        assert!(!s.tones[0].chord_arp.active());
    }
}
