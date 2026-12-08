// MIT. Detune (JummBox-style, as in modern BeepBox mods): a static offset in whole cents,
// -200..200, added to the note's pitch before any frequency or hardware period is computed.
// Stored as cents, so 0 is exactly no detune and BeepBox's uneven steps (0, 1, 3, 6 … 45 cents) import exactly.
// DSP in cb-engine `effects/pitch.rs`.
use crate::*;

/// The stored value that leaves the pitch unchanged (off): 0 cents.
pub const CENTER: i32 = 0;
pub const MIN: i32 = -200;
pub const MAX: i32 = 200;

pub(crate) fn params() -> Vec<ParamDescriptor> {
    let mut p = shared::param(49, "detune", "Detune", "", &[], MIN, MAX, serde_json::json!(CENTER), 16);
    p.legacy.field.clear();
    // BeepBox and JummBox JSON both store cents, so the value maps one to one.
    p.json.key = "detuneCents".into();
    p.json.effect = Some("detune".into());
    p.json.default_on_unknown = CENTER;
    vec![p]
}

pub(crate) fn descriptor() -> EffectDescriptor {
    let mut e = effects::effect("detune", "Detune", Placement::Voice, 2, &["detune"], effects::PITCH_HOSTS);
    e.enabled_when = Some(effects::pitched_wave());
    e
}
