// MIT. Per-note low-pass filter with its per-note decay sweep (per-voice,
// always on where hosted). Bit-exact legacy; DSP in cb-engine `effects/filter.rs`.
use crate::*;

pub(crate) fn params() -> Vec<ParamDescriptor> {
    let mut p = shared::param(
        18,
        "filter",
        "Filter",
        "f",
        crate::config::filter_names,
        0,
        6,
        serde_json::json!(1),
        2,
    );
    p.json.default_on_unknown = 1;
    shared::portable(
        &mut p,
        "filter",
        "raw",
        crate::config::filter_names,
        &[
            ("sustain sharp", 1),
            ("sustain medium", 2),
            ("sustain soft", 3),
            ("decay sharp", 4),
        ],
    );
    vec![p]
}

pub(crate) fn descriptor() -> EffectDescriptor {
    effects::effect(
        "filter",
        "Filter",
        Placement::Voice,
        20,
        &["filter"],
        &["chip", "2a03_pulse", "vrc6"],
    )
}
