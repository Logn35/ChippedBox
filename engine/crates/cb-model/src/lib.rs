#![forbid(unsafe_code)]
pub mod scales;
pub mod mixer;
mod bits;
mod container;
pub mod device_state;
pub mod json;
pub mod legacy;
pub mod samples;
pub use cb_devices::config;
pub use cb_devices::state::{ModClock, ModShape, Modulator};
pub use device_state::{DeviceId, DeviceState, Instrument, ParamValue};

pub use bits::{BitFieldReader, BitFieldWriter};
pub use config::{two_a03_noise_hz, two_a03_noise_wave};
use serde::{Deserialize, Serialize};
fn default_name() -> String { "Untitled".into() }
fn default_author() -> String { "Author".into() }
fn is_default_name(s: &String) -> bool { s.is_empty() || s == "Untitled" }
fn is_default_author(s: &String) -> bool { s.is_empty() || s == "Author" }
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct NotePin {
    pub interval: i32,
    pub time: i32,
    pub volume: i32,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Note {
    #[serde(default, rename = "continuesLastPattern", skip_serializing_if = "is_false")]
    pub continues_last_pattern: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instrument: Option<i32>,
    pub pitches: Vec<i32>,
    pub pins: Vec<NotePin>,
    pub start: i32,
    pub end: i32,
}
fn is_false(value: &bool) -> bool { !*value }
impl Note {
    pub fn new(pitch: i32, start: i32, end: i32, volume: i32, fadeout: bool) -> Self {
        Self {
            continues_last_pattern: false,
            instrument: None,
            pitches: vec![pitch],
            pins: vec![
                NotePin {
                    interval: 0,
                    time: 0,
                    volume,
                },
                NotePin {
                    interval: 0,
                    time: end - start,
                    volume: if fadeout { 0 } else { volume },
                },
            ],
            start,
            end,
        }
    }
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Pattern {
    pub notes: Vec<Note>,
    pub instrument: i32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub instruments: Vec<i32>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Channel {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
    /// The number a renamed channel keeps (web channel-names.ts); 0 = numbered automatically.
    #[serde(default, skip_serializing_if = "is_zero_u32")]
    pub number: u32,
    pub octave: i32,
    pub instruments: Vec<Instrument>,
    pub patterns: Vec<Pattern>,
    pub bars: Vec<i32>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Song {
    #[serde(default = "default_name", skip_serializing_if = "is_default_name")]
    pub name: String,
    #[serde(default = "default_author", skip_serializing_if = "is_default_author")]
    pub author: String,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub octave: i32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub samples: Vec<SampleEntry>,
    /// 0 one, 1 per pattern, 2 per pattern layered, 3 layered; 4 per note.
    #[serde(default = "default_instrument_mode", skip_serializing_if = "is_default_instrument_mode")]
    pub instrument_mode: u8,
    pub scale: i32,
    pub key: i32,
    /// Tempo in hundredths of a BPM (centi-BPM), 100..=99999.
    pub bpm: u32,
    pub reverb: i32,
    pub beats_per_bar: i32,
    pub bar_count: i32,
    pub patterns_per_channel: i32,
    /// Fixed 24-part note/pin storage. Historical fixture deserialization may use old units.
    pub parts_per_beat: i32,
    #[serde(default, skip_serializing_if = "is_zero")]
    /// Editing steps per beat (3, 4, 6, 8, 12, 24); zero infers old fixture units.
    pub rhythm: i32,
    #[serde(default, skip_serializing_if = "is_zero")]
    /// Original playback cadence, retained independently of the editing grid.
    pub voice_parts_per_beat: i32,
    pub instruments_per_channel: i32,
    pub loop_start: i32,
    pub loop_length: i32,
    pub pitch_channel_count: i32,
    pub drum_channel_count: i32,
    pub channels: Vec<Channel>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct SampleEntry {
    pub id: u32,
    pub url: String,
    pub hash: String,
}
pub use cb_devices::dpcm::{SampleReference, DpcmKey};
pub fn validate_samples(entries: &[SampleEntry]) -> bool {
    let mut ids = std::collections::HashSet::new();
    entries.len() <= 64
        && entries.iter().all(|e| {
            ids.insert(e.id) && e.url.len() <= 8192 && e.hash.len() <= 64
        })
}
fn default_instrument_mode() -> u8 {1}
fn is_default_instrument_mode(mode: &u8) -> bool {*mode==1}
impl Default for Song {
    fn default() -> Self {
        Self {
            octave: 0, name: "Untitled".into(), author: "Author".into(), samples: vec![],
            instrument_mode: 1,
            scale: 0,
            key: 11,
            bpm: cb_devices::song::BPM_DEFAULT_CENTI,
            reverb: 0,
            beats_per_bar: 8,
            bar_count: 16,
            patterns_per_channel: 8,
            parts_per_beat: 24,
            rhythm: 4,
            voice_parts_per_beat: 4,
            instruments_per_channel: 1,
            loop_start: 0,
            loop_length: 4,
            pitch_channel_count: 3,
            drum_channel_count: 1,
            channels: (0..4)
                .map(|i| Channel {
                    name: String::new(),
                    number: 0,
                    octave: 3 - i,
                    instruments: vec![if i == 3 {
                        Instrument {
                            state: {let mut state=DeviceState::new(3); device_state::clear_effects(&mut state); state},
                            ..Instrument::default()
                        }
                    } else {
                        Instrument::default()
                    }],
                    patterns: vec![Pattern::default(); 8],
                    bars: vec![0; 16],
                })
                .collect(),
        }
    }
}
impl Pattern {
    pub fn instrument_list(&self) -> Vec<i32> { if self.instruments.is_empty() {vec![self.instrument]} else {self.instruments.clone()} }
}
fn is_zero(n: &i32) -> bool { *n == 0 }
fn is_zero_u32(n: &u32) -> bool { *n == 0 }
impl Song {
    pub fn grid(&self) -> i32 { if self.rhythm == 0 {self.parts_per_beat} else {self.rhythm} }
    pub fn voice_parts(&self) -> i32 { if self.voice_parts_per_beat == 0 {self.parts_per_beat} else {self.voice_parts_per_beat} }
    pub fn rescale(&mut self, parts: i32) {
        let old=self.parts_per_beat;
        for c in &mut self.channels {for p in &mut c.patterns {for n in &mut p.notes {n.start=n.start*parts/old;n.end=n.end*parts/old;for pin in &mut n.pins {pin.time=pin.time*parts/old;}}}}
        self.parts_per_beat=parts;
    }
    pub fn wire_song(&self) -> Self {
        let mut s=self.clone();let voice=self.voice_parts();let old=self.parts_per_beat;
        let exact=self.channels.iter().all(|c|c.patterns.iter().all(|p|p.notes.iter().all(|n|n.start*voice%old==0 && n.end*voice%old==0 && n.pins.iter().all(|pin|pin.time*voice%old==0))));
        s.rhythm=self.grid();s.voice_parts_per_beat=voice;s.rescale(if exact {voice} else {24});s
    }
    pub fn channel_count(&self) -> usize {
        (self.pitch_channel_count + self.drum_channel_count).max(0) as usize
    }
    pub fn beats_per_minute(&self) -> f64 {
        self.bpm as f64 / 100.0
    }
}

impl Song {
    pub fn to_legacy(&self) -> legacy::Song {
        let projected=self.wire_song();let s=&projected;
        legacy::Song {
            channels: s
                .channels
                .iter()
                .map(|c| legacy::Channel {
                    octave: c.octave,
                    patterns: c.patterns.iter().cloned().map(|mut p|{for n in &mut p.notes {for pin in &mut n.pins {pin.volume=(pin.volume as f64/5.0).round() as i32;}}p}).collect(),
                    bars: c.bars.clone(),
                    instruments: c.instruments.iter().map(Instrument::to_legacy).collect(),
                })
                .collect(),
            scale: scales::legacy(s.scale),
            key: s.key,
            octave: s.octave,
            tempo: cb_devices::song::nearest_legacy_tempo(s.bpm),
            reverb: s.reverb,
            beats_per_bar: s.beats_per_bar,
            bar_count: s.bar_count,
            patterns_per_channel: s.patterns_per_channel,
            parts_per_beat: s.parts_per_beat,
            instruments_per_channel: s.instruments_per_channel,
            loop_start: s.loop_start,
            loop_length: s.loop_length,
            pitch_channel_count: s.pitch_channel_count,
            drum_channel_count: s.drum_channel_count,
        }
    }
    pub fn from_legacy(s: legacy::Song) -> Self {
        let mut result=Self {
            octave: 0, name: "Untitled".into(), author: "Author".into(), samples: vec![],
            instrument_mode: 1,
            channels: s
                .channels
                .into_iter()
                .enumerate()
                .map(|(ci, c)| Channel {
                    name: String::new(),
                    number: 0,
                    octave: c.octave,
                    patterns: c.patterns.into_iter().map(|mut p|{for n in &mut p.notes {for pin in &mut n.pins {pin.volume*=5;}}p}).collect(),
                    bars: c.bars,
                    instruments: c
                        .instruments
                        .into_iter()
                        .map(|mut i| {
                            if ci >= s.pitch_channel_count as usize {
                                i.instrument_type = 2;
                            }
                            Instrument::from_legacy(&i)
                        })
                        .collect(),
                })
                .collect(),
            scale: scales::migrate(s.scale),
            key: s.key,
            bpm: cb_devices::song::legacy_tempo_centi(s.tempo),
            reverb: s.reverb,
            beats_per_bar: s.beats_per_bar,
            bar_count: s.bar_count,
            patterns_per_channel: s.patterns_per_channel,
            parts_per_beat: s.parts_per_beat,
            rhythm: s.parts_per_beat,
            voice_parts_per_beat: s.parts_per_beat,
            instruments_per_channel: s.instruments_per_channel,
            loop_start: s.loop_start,
            loop_length: s.loop_length,
            pitch_channel_count: s.pitch_channel_count,
            drum_channel_count: s.drum_channel_count,
        };
        result.rescale(24);result
    }
    pub fn to_json(&self, intro: bool, loops: i32, outro: bool) -> serde_json::Value {
        json::export(self, intro, loops, outro)
    }
    pub fn from_json(v: &serde_json::Value) -> Self {
        json::import(v).0
    }
    /// Frozen v15 writer for existing tools. Application serialization is v16.
    pub fn to_legacy_base64(&self) -> String {
        self.to_legacy().to_base64()
    }
}

#[cfg(test)]
mod rhythm_tests {
    use super::*;
    #[test]
    fn historical_notes_and_pins_scale_without_changing_wire_or_cadence() {
        for parts in [3,4,6,8] {
            let mut old=legacy::Song::default();old.parts_per_beat=parts;
            old.channels[0].patterns[0].notes=vec![Note::new(36,1,parts,3,false)];
            let modern=Song::from_legacy(old.clone());
            assert_eq!(modern.parts_per_beat,24);
            assert_eq!(modern.channels[0].patterns[0].notes[0].start,24/parts);
            assert_eq!(modern.channels[0].patterns[0].notes[0].pins[1].time,(parts-1)*24/parts);
            let mut compact=modern.clone();compact.rescale(parts);
            assert_eq!(modern.to_base64(),compact.to_base64());
            assert_eq!(modern.to_legacy().channels[0].patterns[0].notes,old.channels[0].patterns[0].notes);
            let mut grid_only=modern.clone();grid_only.rhythm=12;
            assert_eq!(grid_only.to_legacy().parts_per_beat,parts);
            assert_eq!(Song::from_base64(&grid_only.to_base64()),grid_only);
        }
    }
    #[test]
    fn all_grids_roundtrip_fine_notes_at_24_parts() {
        for grid in [3,4,6,8,12,24] {
            let mut s=Song::default();s.rhythm=grid;
            s.channels[0].patterns[0].notes=vec![Note::new(36,1,23,15,false)];
            assert_eq!(s.wire_song().parts_per_beat,24);
            assert_eq!(Song::from_base64(&s.to_base64()),s);
            assert_eq!(Song::from_json(&s.to_json(true,1,true)),s);
        }
    }
}

#[cfg(test)]
mod continuation_tests {
    use super::*;
    #[test]
    fn continue_transition_round_trips() {
        let mut song=Song::default();let before=song.to_base64();
        song.channels[0].instruments[0].state.set("transition",ParamValue::Int(5)).unwrap();
        let url=song.to_base64();assert_ne!(url,before);assert_eq!(Song::from_base64(&url),song);
        let json=song.to_json(true,1,true);
        assert!(json.to_string().contains("\"continue\""));assert_eq!(Song::from_json(&json),song);
    }
    #[test]
    fn continuation_wire_and_json_only_at_bar_start() {
        for mode in [1,4] {
            let mut song=Song::default();song.instrument_mode=mode;
            let mut note=Note::new(24,0,24,15,false);note.continues_last_pattern=true;
            if mode==4 {note.instrument=Some(0);}
            song.channels[0].patterns[0].notes=vec![note.clone()];
            let url=song.to_base64();assert_eq!(Song::from_base64(&url),song);
            let json=song.to_json(true,1,true);assert_eq!(Song::from_json(&json),song);
            song.channels[0].patterns[0].notes[0].continues_last_pattern=false;
            assert_ne!(song.to_base64(),url);
            let plain=song.to_base64();
            song.channels[0].patterns[0].notes[0].start=6;
            let mut invalid=song.clone();invalid.channels[0].patterns[0].notes[0].continues_last_pattern=true;
            assert_eq!(song.to_base64(),invalid.to_base64());
            assert!(!Song::from_base64(&plain).channels[0].patterns[0].notes[0].continues_last_pattern);
        }
    }
}

#[cfg(test)] mod octave_tests {
 use super::*;
 #[test] fn optional_octave_roundtrips_without_changing_default_bytes() {
  let mut song=Song::default();let original=song.to_base64();let json=song.to_json(true,1,true);
  assert!(json.get("keyOctave").is_none());
  for octave in -2..=2 {song.octave=octave;let url=song.to_base64();assert_eq!(Song::from_base64(&url).octave,octave);assert_eq!(Song::from_json(&song.to_json(true,1,true)).octave,octave);}
  song.octave=0;assert_eq!(song.to_base64(),original);assert_eq!(song.to_json(true,1,true),json);
  assert_eq!(Song::from_legacy(legacy::Song::default()).octave,0);
 }
}
