// MIT. Throwaway post-mix insert proving the insert path (feature
// `test-fixture` only; never in production). DSP: cb-engine
// `effects/test_insert.rs`.
use crate::*;

pub(crate) fn params() -> Vec<ParamDescriptor> {
    let mut p = shared::param(
        65533,
        "test_insert_gain",
        "Test insert gain",
        "",
        &[],
        0,
        8,
        serde_json::json!(0),
        16,
    );
    p.advanced = true;
    p.legacy.field.clear();
    vec![p]
}

pub(crate) fn descriptor() -> EffectDescriptor {
    let mut e = effects::effect(
        "test_insert",
        "Test insert",
        Placement::PostMix,
        1000,
        &["test_insert_gain"],
        &["2a03_pulse"],
    );
    e.enabled_when = Some(Cond {
        param: "test_insert_gain".into(),
        values: (1..=8).collect(),
    });
    e
}
