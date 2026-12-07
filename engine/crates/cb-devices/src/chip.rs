// MIT. chip declarations.
use crate::shared::{construction_state, device, row};
use crate::*;
pub(crate) fn params() -> Vec<ParamDescriptor> {
    vec![]
}
pub fn default_state() -> crate::legacy_view::LegacyInstrument {
    let mut state = construction_state();
    state.instrument_type = 0;
    state
}
pub(crate) fn descriptor() -> DeviceDescriptor {
    let mut d = device(
        "chip",
        1,
        0,
        &[
            "volume",
            "pan",
            "muted",
            "transition",
            "wave",
            "filter",
            "effect",
            "chorus",
        ],
        default_state(),
    );
    // Exact first-switch reset fields from frozen Instrument.setTypeAndReset.
    d.switch_reset = [
        "wave",
        "pulse_steps",
        "pulse_volume_steps",
        "pulse_pitch_steps",
        "pulse_hi_pitch_steps",
        "pulse_duty_tick",
        "pulse_volume_tick",
        "pulse_pitch_tick",
        "pulse_hi_pitch_tick",
        "pulse_nes_accurate",
        "pulse_sequence",
        "pulse_volume_sequence",
        "pulse_pitch_sequence",
        "pulse_hi_pitch_sequence",
        "filter",
        "transition",
        "effect",
        "chorus",
        "volume",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    d.rows = vec![
        row("volume"),
        row("wave"),
        row("transition"),
        row("filter"),
        row("chorus"),
        row("effect"),
    ];
    d.label = "Chip".into();
    d.json =
        serde_json::json!({"name": "chip", "type": "chip", "importTypes": ["chip"], "rules": []});
    d
}
