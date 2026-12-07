// MIT. Song-level params stored in the v16 song-param chunk (key, value varints).
// Keys are stable and locked in tests/devices/keys.lock.json.
use serde::Serialize;

/// BPM of each frozen legacy tempo index (`round(120 * 2^((i-4)/9))`), hard-coded so
/// that index decoding never depends on `pow`. Every value is an integer.
pub const LEGACY_TEMPO_BPM: [u32; 15] = [88, 95, 103, 111, 120, 130, 140, 151, 163, 176, 190, 206, 222, 240, 259];
/// Song BPM is stored as integer hundredths ("centi-BPM").
pub const BPM_MIN_CENTI: u32 = 100;
pub const BPM_MAX_CENTI: u32 = 99999;
pub const BPM_DEFAULT_CENTI: u32 = 15100;
/// Whole-BPM range of the tempo slider; the number box reaches the full range.
pub const BPM_SLIDER_MIN: u32 = 1;
pub const BPM_SLIDER_MAX: u32 = 500;
pub const KEY_BPM: u16 = 0;
/// Retired v16 filter key: accepted and ignored; never written or reused.
pub const KEY_NES_FILTER: u16 = 1;

#[derive(Clone, Debug, Serialize)]
pub struct SongParam {
    pub id: &'static str,
    pub key: u16,
    pub name: &'static str,
    pub min: u32,
    pub max: u32,
    pub default: u32,
    /// Decimal scale of the stored integer (100: hundredths).
    pub scale: u32,
    /// Enum params: one name per value (empty for numbers).
    pub options: Vec<&'static str>,
}
pub fn descriptors() -> Vec<SongParam> {
    vec![SongParam {
        id: "bpm",
        key: KEY_BPM,
        name: "Tempo",
        min: BPM_MIN_CENTI,
        max: BPM_MAX_CENTI,
        default: BPM_DEFAULT_CENTI,
        scale: 100,
        options: vec![],
    }]
}
/// Centi-BPM of a frozen tempo index (clipped like the legacy decoder).
pub fn legacy_tempo_centi(index: i32) -> u32 {
    LEGACY_TEMPO_BPM[index.clamp(0, 14) as usize] * 100
}
/// Nearest legacy tempo index; ties go to the lower index.
pub fn nearest_legacy_tempo(centi: u32) -> i32 {
    let mut best = 0;
    for (i, &bpm) in LEGACY_TEMPO_BPM.iter().enumerate() {
        if (bpm * 100).abs_diff(centi) < (LEGACY_TEMPO_BPM[best] * 100).abs_diff(centi) {
            best = i;
        }
    }
    best as i32
}
/// Round a typed/imported BPM to hundredths (half away from zero) and clamp.
/// Returns None for NaN/infinite input.
pub fn centi_from_bpm(bpm: f64) -> Option<u32> {
    if !bpm.is_finite() {
        return None;
    }
    let c = (bpm * 100.0).round();
    Some(c.clamp(BPM_MIN_CENTI as f64, BPM_MAX_CENTI as f64) as u32)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn table_matches_legacy_formula_and_nearest() {
        for (i, &bpm) in LEGACY_TEMPO_BPM.iter().enumerate() {
            assert_eq!((120.0 * 2f64.powf((i as f64 - 4.0) / 9.0)).round(), bpm as f64);
            assert_eq!(nearest_legacy_tempo(bpm * 100), i as i32);
        }
        assert_eq!(nearest_legacy_tempo(3000), 0);
        assert_eq!(nearest_legacy_tempo(99999), 14);
        assert_eq!(nearest_legacy_tempo(23226), 13);
        // 91.5 is equidistant from 88 and 95: lower index.
        assert_eq!(nearest_legacy_tempo(9150), 0);
        assert_eq!(centi_from_bpm(232.26), Some(23226));
        assert_eq!(centi_from_bpm(1e9), Some(99999));
        assert_eq!(centi_from_bpm(1.0), Some(100));
        assert_eq!(centi_from_bpm(0.5), Some(100));
        assert_eq!(centi_from_bpm(0.0), Some(100));
        assert_eq!(centi_from_bpm(1000.0), Some(99999));
        assert_eq!(nearest_legacy_tempo(100), 0);
        assert_eq!(centi_from_bpm(f64::NAN), None);
    }
}
