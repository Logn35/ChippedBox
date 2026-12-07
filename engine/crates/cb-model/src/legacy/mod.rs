// MIT. Frozen v2-v15 compatibility model; not application storage.
use crate::{Note, NotePin, Pattern};
pub use cb_devices::legacy_view::{LegacyInstrument as Instrument, Operator};
use serde::{Deserialize, Serialize};
pub(crate) mod decode;
mod json;
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Channel {
    pub octave: i32,
    pub instruments: Vec<Instrument>,
    pub patterns: Vec<Pattern>,
    pub bars: Vec<i32>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Song {
    pub scale: i32,
    pub key: i32,
    #[serde(default, skip_serializing_if = "crate::is_zero")]
    pub octave: i32,
    pub tempo: i32,
    pub reverb: i32,
    pub beats_per_bar: i32,
    pub bar_count: i32,
    pub patterns_per_channel: i32,
    pub parts_per_beat: i32,
    pub instruments_per_channel: i32,
    pub loop_start: i32,
    pub loop_length: i32,
    pub pitch_channel_count: i32,
    pub drum_channel_count: i32,
    pub channels: Vec<Channel>,
}
impl Default for Song {
    fn default() -> Self {
        Self {
            scale: 0,
            key: 11,
            octave: 0,
            tempo: 7,
            reverb: 0,
            beats_per_bar: 8,
            bar_count: 16,
            patterns_per_channel: 8,
            parts_per_beat: 4,
            instruments_per_channel: 1,
            loop_start: 0,
            loop_length: 4,
            pitch_channel_count: 3,
            drum_channel_count: 1,
            channels: (0..4)
                .map(|i| Channel {
                    octave: 3 - i,
                    instruments: vec![Instrument::default()],
                    patterns: vec![Pattern::default(); 8],
                    bars: vec![0; 16],
                })
                .collect(),
        }
    }
}
impl Song {
    pub fn channel_count(&self) -> usize {
        (self.pitch_channel_count + self.drum_channel_count).max(0) as usize
    }
    pub fn beats_per_minute(&self) -> f64 {
        (120.0 * 2f64.powf((-4.0 + self.tempo as f64) / 9.0)).round()
    }
}
#[cfg(test)]
mod compatibility_tests {
    use super::*;
    #[test]
    fn legacy_default_notes_and_json_fallback() {
        let s = Song::default();
        assert!(s
            .to_base64()
            .starts_with("fn31s0kbl00e03t7m0a7g0fj7i0r1o3210"));
        assert_eq!(s.channels[0].instruments[0].pulse_sequence, vec![3; 64]);
        assert_eq!(s.beats_per_minute(), 151.0);
        assert_eq!(
            Song::from_base64(&s.to_base64()).to_json(true, 1, true),
            s.to_json(true, 1, true)
        );
        assert_eq!(
            Song::from_base64(&format!(" \n#{}", s.to_base64())).to_base64(),
            s.to_base64()
        );
        assert_eq!(Song::from_base64(""), s);
        assert_eq!(Song::from_base64("1"), s);
        assert_eq!(
            Song::from_base64(&format!("#{}", s.to_json(true, 1, true))).to_json(true, 1, true),
            s.to_json(true, 1, true)
        );
        assert_eq!(Song::from_json(&serde_json::json!({})).scale, 11);
        let mut s = s;
        let mut n = Note::new(24, 2, 8, 3, false);
        n.pitches = vec![24, 28, 31];
        n.pins = vec![
            NotePin {
                interval: 0,
                time: 0,
                volume: 3,
            },
            NotePin {
                interval: 2,
                time: 3,
                volume: 2,
            },
            NotePin {
                interval: -1,
                time: 6,
                volume: 0,
            },
        ];
        s.channels[0].patterns[0].notes = vec![n.clone()];
        s.channels[0].patterns[1].notes = vec![n];
        assert_eq!(
            Song::from_base64(&s.to_base64()).channels[0].patterns,
            s.channels[0].patterns
        );
    }
    #[test]
    fn deterministic_malformed_legacy_fragments() {
        for input in [
            "{",
            "#",
            "\u{1f3b5}",
            "fpppppp",
            "fn__i_j_g__p5_____",
            "2p0800",
            "fT3x",
            "6n10j0i0p1_",
        ] {
            let s = Song::from_base64(input);
            let _ = s.to_json(true, 1, true);
            let _ = s.to_base64();
        }
        let mut seed = 123456789u32;
        let alphabet = b"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_#{}";
        for case in 0..1000 {
            let mut input = String::new();
            for _ in 0..case % 128 {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                input.push(alphabet[seed as usize % alphabet.len()] as char);
            }
            let s = Song::from_base64(&input);
            let _ = s.to_json(true, 1, true);
            let _ = s.to_base64();
        }
    }
}
