// MIT. noise declarations.
use crate::shared::{construction_state, device, row};
use crate::*;
pub(crate) fn params() -> Vec<ParamDescriptor> {
    vec![
        shared::param(
            2,
            "noise_type",
            "Noise type",
            "N",
            crate::config::noise_type_names,
            0,
            1,
            serde_json::json!(0),
            6,
        ),
        shared::param(
            3,
            "noise_mode",
            "Noise mode",
            "O",
            crate::config::noise_mode_names,
            0,
            1,
            serde_json::json!(1),
            6,
        ),
    ]
}
pub fn default_state() -> crate::legacy_view::LegacyInstrument {
    let mut state = construction_state();
    state.instrument_type = 2;
    state
}
pub(crate) fn descriptor() -> DeviceDescriptor {
    let mut d = device(
        "noise",
        3,
        2,
        &[
            "volume",
            "pan",
            "muted",
            "transition",
            "wave",
            "noise_type",
            "noise_mode",
            "pulse_nes_accurate",
            "modulators",
        ],
        default_state(),
    );
    for u in &mut d.params {
        if u.param == "wave" {
            u.max = Some(4);
            u.labels = Some(
                crate::config::drum_names
                    .iter()
                    .map(|s| s.to_string())
                    .collect(),
            );
        }
        if u.param == "wave" {
            u.visible_when = Some(Cond {
                param: "noise_type".into(),
                values: vec![0],
            });
        }
        u.inert = u.param == "pulse_nes_accurate";
        if u.param == "noise_mode" || u.param == "pulse_nes_accurate" || u.param == "modulators" {
            u.visible_when = Some(Cond {
                param: "noise_type".into(),
                values: vec![1],
            });
        }
    }
    // Exact first-switch reset fields from frozen Instrument.setTypeAndReset.
    d.switch_reset = [
        "wave",
        "noise_type",
        "noise_mode",
        "pulse_nes_accurate",
        "transition",
        "effect",
        "volume",
        "algorithm",
        "feedback_type",
        "feedback_amplitude",
        "feedback_envelope",
        "operators.0.frequency",
        "operators.0.amplitude",
        "operators.0.envelope",
        "operators.1.frequency",
        "operators.1.amplitude",
        "operators.1.envelope",
        "operators.2.frequency",
        "operators.2.amplitude",
        "operators.2.envelope",
        "operators.3.frequency",
        "operators.3.amplitude",
        "operators.3.envelope",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    d.rows = vec![
        row("volume"),
        Row::Param {
            param: "noise_type".into(),
            control_style: None,
            label_override: Some("Type".into()),
            css_class: "selectRow".into(),
        },
        Row::Param {
            param: "wave".into(),
            control_style: Some("display: none;".into()),
            label_override: Some("Noise".into()),
            css_class: "selectRow".into(),
        },
        Row::Param {
            param: "noise_mode".into(),
            control_style: None,
            label_override: Some("Noise".into()),
            css_class: "selectRow".into(),
        },
        row("transition"),
    ];
    // 2A03 noise sequences (shown for the 2A03 noise type only).
    for (group, label) in [("volume_seq", "Volume"), ("arp_seq", "Arpeggio"), ("noise_mode_seq", "Mode")] {
        d.rows.push(Row::Group {
            group: group.into(),
            label_override: Some(label.into()),
            css_class: "selectRow".into(),
        });
    }
    d.label = "Noise".into();
    d.json = serde_json::json!({"name": "noise", "type": "noise", "importTypes": ["noise"], "rules": [{"when": {"noise_type": 1, "noise_mode": 0}, "writes": {"wave": "buzz"}}, {"when": {"noise_type": 1, "noise_mode": 1}, "writes": {"wave": "white"}}]});
    d
}
