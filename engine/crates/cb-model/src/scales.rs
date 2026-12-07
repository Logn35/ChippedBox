pub const NAMES: [&str;20] = ["Free", "Major", "Minor", "Mixolydian", "Lydian", "Dorian", "Phrygian", "Locrian", "Lydian Dominant", "Phrygian Dominant", "Harmonic Major", "Harmonic Minor", "Melodic Minor", "Blues", "Altered", "Major Pentatonic", "Minor Pentatonic", "Whole Tone", "Octatonic", "Hexatonic"];
pub const LEGACY: [i32;12] = [15,16,0,0,0,13,1,2,0,0,17,0];
pub fn migrate(index:i32)->i32 {LEGACY.get(index as usize).copied().unwrap_or(0)}
pub fn legacy(index:i32)->i32 {if index==0 {11} else {LEGACY.iter().position(|&n|n==index).map(|n|n as i32).unwrap_or(11)}}
pub fn json(value:&str)->Option<i32> {let value=match value {"major"=>"Major","minor"=>"Minor","chromatic"=>"Free",v=>v};NAMES.iter().position(|&n|n==value).map(|n|n as i32)}

#[cfg(test)] mod tests {
    use super::*;use crate::Song;
    #[test] fn old_scales_and_new_scales_roundtrip_without_changing_notes() {
        for old in 0..12 {let mut legacy=crate::legacy::Song::default();legacy.scale=old;let decoded=Song::from_base64(&format!("c{}",legacy.to_base64()));assert_eq!(decoded.scale,migrate(old));
            for scale in 0..20 {let mut song=decoded.clone();song.scale=scale;let restored=Song::from_base64(&song.to_base64());assert_eq!(restored.scale,scale);assert_eq!(restored.channels,song.channels);assert_eq!(Song::from_json(&song.to_json(true,1,true)).scale,scale);}
        }
    }
}
