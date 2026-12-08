//! DPCM kit parameters. Original PCM frame trim bounds, gain in centi-dB.
use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum SampleReference {
    Sound { entry: u32, sound: u32 },
    Preset { entry: u32, preset: u32 },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct DpcmKey {
    pub sound: SampleReference,
    #[serde(default = "full_rate")]
    pub pitch: u8,
    #[serde(default = "full_rate")]
    pub quality: u8,
    #[serde(default)]
    pub gain: i16,
    #[serde(default, rename = "loop")]
    pub looped: bool,
    #[serde(default)]
    pub start: Option<u8>,
    #[serde(default)]
    pub trim_start: u32,
    #[serde(default)]
    pub trim_end: Option<u32>,
}
/// A kit key with this sample entry plays nothing: it loads the DAC counter with its start
/// level (a `$4011` write).
pub const DAC_LOAD_ENTRY: u32 = u32::MAX;
impl DpcmKey {
    pub fn dac_load(&self) -> Option<u8> {
        self.start.filter(|_| matches!(self.sound, SampleReference::Sound { entry: DAC_LOAD_ENTRY, .. }))
    }
}
fn full_rate() -> u8 {
    15
}
pub fn valid(keys: &[Option<DpcmKey>]) -> bool {
    keys.len() <= 85
        && keys.iter().flatten().all(|k| {
            k.pitch <= 15
                && k.quality <= 15
                && (-1200..=1200).contains(&k.gain)
                && k.start.is_none_or(|n| n <= 127)
                && k.trim_end.is_none_or(|n| n > k.trim_start)
        })
}
