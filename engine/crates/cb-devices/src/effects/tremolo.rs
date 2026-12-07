// MIT. Tremolo (per-voice gain stage). Its depth is the tremolo half of the
// legacy `effect` param, which it shares with the vibrato note modifier, so it
// declares no param of its own. DSP in cb-engine `effects/tremolo.rs`.
use crate::*;

pub(crate) fn descriptor() -> EffectDescriptor {
    let mut e = effects::effect(
        "tremolo",
        "Tremolo",
        Placement::Voice,
        10,
        &[],
        &["chip", "fm", "2a03_pulse", "vrc6"],
    );
    e.shared_params = vec!["effect".into()];
    e.enabled_when = Some(Cond {
        param: "effect".into(),
        values: crate::config::effect_tremolos
            .iter()
            .enumerate()
            .filter(|(_, d)| **d != 0.0)
            .map(|(i, _)| i as i32)
            .collect(),
    });
    e
}
