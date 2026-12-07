// MIT. fm declarations.
use crate::shared::{construction_state, device, row};
use crate::*;
pub(crate) fn params() -> Vec<ParamDescriptor> {
    let mut params = vec![
        shared::param(
            25,
            "algorithm",
            "Algorithm",
            "A",
            crate::config::operator_algorithm_names,
            0,
            12,
            serde_json::json!(0),
            6,
        ),
        shared::param(
            26,
            "feedback_type",
            "Feedback",
            "F",
            crate::config::operator_feedback_names,
            0,
            17,
            serde_json::json!(0),
            6,
        ),
        shared::param(
            27,
            "feedback_amplitude",
            "Feedback amplitude",
            "B",
            &[],
            0,
            15,
            serde_json::json!(0),
            6,
        ),
        shared::param(
            28,
            "feedback_envelope",
            "Feedback envelope",
            "V",
            crate::config::operator_envelope_names,
            0,
            14,
            serde_json::json!(1),
            6,
        ),
    ];
    for p in &mut params {
        if p.id == "feedback_amplitude" || p.id == "feedback_envelope" {
            p.group = Some("feedback".into());
        }
    }
    // Stable keys are laid out in operator-major order; one template declares all four.
    for index in 0..4 {
        for (offset, field, tag, labels, max, default) in [
            (
                0,
                "frequency",
                "Q",
                crate::config::operator_frequency_names,
                14,
                0,
            ),
            (
                1,
                "amplitude",
                "P",
                &[][..],
                15,
                if index <= 1 { 15 } else { 0 },
            ),
            (
                2,
                "envelope",
                "E",
                crate::config::operator_envelope_names,
                14,
                if index == 0 { 0 } else { 1 },
            ),
        ] {
            let id = format!("operators.{index}.{field}");
            let mut p = shared::param(
                29 + index * 3 + offset,
                &id,
                field,
                tag,
                labels,
                0,
                max,
                serde_json::json!(default),
                6,
            );
            p.legacy.field = id;
            p.legacy.payload_index = Some(index as usize);
            params.push(p);
        }
    }
    for p in &mut params {
        p.json.default_on_unknown = 0;
        let key = p.legacy.field.clone();
        let labels = p.labels.iter().map(String::as_str).collect::<Vec<_>>();
        let mut b = json_binding_fm(&key, &labels);
        if key.ends_with("envelope") || key == "feedbackEnvelope" {
            b.envelope_target = Some(
                if key.starts_with("operators") {
                    "operatorAmplitude"
                } else {
                    "feedbackAmplitude"
                }
                .into(),
            );
            b.index = p.legacy.payload_index;
            if let Some(index) = b.index {
                p.json.key = format!("chippedbox.operatorEnvelopes.{index}");
            }
            b.import_aliases = [
                ("custom", 0),
                ("steady", 1),
                ("pluck 1", 6),
                ("pluck 2", 7),
                ("pluck 3", 8),
            ]
            .iter()
            .map(|(s, i)| (s.to_string(), *i))
            .collect();
            b.labels = crate::config::operator_envelope_names
                .iter()
                .map(|s| match *s {
                    "custom" => "note size".into(),
                    "steady" => "none".into(),
                    "pluck 1" => "twang 1".into(),
                    "pluck 2" => "twang 2".into(),
                    "pluck 3" => "twang 3".into(),
                    _ => s.to_string(),
                })
                .collect();
        }
        p.json.portable = Some(Box::new(b));
    }
    params
}
fn json_binding_fm(key: &str, labels: &[&str]) -> JsonBinding {
    let mut b = shared::json_binding(key, labels);
    b.key = key.into();
    b
}
pub fn default_state() -> crate::legacy_view::LegacyInstrument {
    let mut state = construction_state();
    state.instrument_type = 1;
    state
}
pub(crate) fn descriptor() -> DeviceDescriptor {
    let mut d = device(
        "fm",
        2,
        1,
        &[
            "volume",
            "pan",
            "muted",
            "transition",
            "effect",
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
        ],
        default_state(),
    );
    // Exact first-switch reset fields from frozen Instrument.setTypeAndReset.
    d.switch_reset = ["wave", "transition", "volume"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    d.rows = vec![row("transition"), row("effect"), row("algorithm")];
    d.rows.push(Row::Indexed {
        count: 4,
        params: vec!["frequency".into(), "amplitude".into(), "envelope".into()],
        label_override: None,
        css_class: "operatorRow".into(),
    });
    d.rows.extend([
        row("feedback_type"),
        Row::Group {
            group: "feedback".into(),
            label_override: None,
            css_class: "operatorRow".into(),
        },
    ]);
    d.label = "FM".into();
    d.json = serde_json::json!({"name": "FM", "type": "FM", "importTypes": ["FM"], "rules": []});
    d
}
