// MIT. Pitch shift (modern BeepBox): a static just-intonation offset added to the
// note's pitch before any frequency or hardware period is computed.
// DSP in cb-engine `effects/pitch.rs`.
use crate::*;

/// BeepBox `justIntonationSemitones.length`: stored values are 0..24.
pub const RANGE: i32 = 25;
/// The stored value that leaves the pitch unchanged (off).
pub const CENTER: i32 = RANGE >> 1;

pub(crate) fn params() -> Vec<ParamDescriptor> {
    let mut p = shared::param(48, "pitch_shift", "Pitch Shift", "", &[], 0, RANGE - 1, serde_json::json!(CENTER), 16);
    p.legacy.field.clear();
    // BeepBox JSON: the raw stored index, only while the effect is listed.
    p.json.key = "pitchShiftSemitones".into();
    p.json.effect = Some("pitch shift".into());
    p.json.default_on_unknown = CENTER;
    vec![p]
}

pub(crate) fn descriptor() -> EffectDescriptor {
    let mut e = effects::effect("pitch_shift", "Pitch Shift", Placement::Voice, 1, &["pitch_shift"], effects::PITCH_HOSTS);
    e.enabled_when = Some(effects::pitched_wave());
    e
}
