// MIT. shared declarations.
use crate::legacy_view::{LegacyInstrument as Instrument, Operator};
use crate::*;
pub fn construction_state() -> Instrument {
    Instrument {
        instrument_type: 0,
        wave: 1,
        noise_type: 0,
        noise_mode: 1,
        pulse_waveform: 0,
        pulse_steps: 64,
        pulse_volume_steps: 64,
        pulse_pitch_steps: 64,
        pulse_hi_pitch_steps: 64,
        pulse_duty_tick: 13,
        pulse_volume_tick: 13,
        pulse_pitch_tick: 13,
        pulse_hi_pitch_tick: 13,
        pulse_nes_accurate: false,
        pulse_sequence: vec![3; 64],
        pulse_volume_sequence: vec![15; 64],
        pulse_pitch_sequence: vec![8; 64],
        pulse_hi_pitch_sequence: vec![12; 64],
        filter: 1,
        transition: 1,
        effect: 0,
        chorus: 0,
        volume: 0,
        pan: 4,
        muted: false,
        algorithm: 0,
        feedback_type: 0,
        feedback_amplitude: 0,
        feedback_envelope: 1,
        operators: vec![
            Operator {
                frequency: 0,
                amplitude: 15,
                envelope: 0,
            },
            Operator {
                frequency: 0,
                amplitude: 15,
                envelope: 1,
            },
            Operator {
                frequency: 0,
                amplitude: 0,
                envelope: 1,
            },
            Operator {
                frequency: 0,
                amplitude: 0,
                envelope: 1,
            },
        ],
    }
}

pub(crate) fn param(
    key: u16,
    id: &str,
    name: &str,
    tag: &str,
    labels: &[&str],
    min: i32,
    max: i32,
    default: Value,
    since_version: u8,
) -> ParamDescriptor {
    let kind = if default.is_boolean() {
        "bool"
    } else if default.is_array() {
        "sequence"
    } else if !labels.is_empty() {
        "enum"
    } else {
        "int"
    };
    let field = id
        .split('_')
        .enumerate()
        .map(|(i, s)| {
            if i == 0 {
                s.to_owned()
            } else {
                s[..1].to_uppercase() + &s[1..]
            }
        })
        .collect();
    ParamDescriptor {
        id: id.into(), key, name: name.into(), kind: kind.into(),
        labels: labels.iter().map(|s| s.to_string()).collect(), min, max,
        length: default.as_array().map(Vec::len), default,
        sanitize: Sanitize::Clamp, visible_when: None, group: None,
        modulatable: false, advanced: false,
        widget: match kind { "bool" => "checkbox", "sequence" => "legacy-sequence", "enum" => "select", _ => "slider" }.into(),
        json: json_binding(id, labels),
        legacy: LegacyBinding {
            field, url_tag: tag.into(), offset: if id.ends_with("steps") { -1 } else { 0 },
            write_mask: if id == "pulse_waveform" { 3 } else { 63 },
            since_version, until_version: 15, payload_index: None,
            json_name: None, json_transform: None,
            note: "Historical migrations remain in cb-model/src/legacy/decode.rs; public JSON is owned by ParamDescriptor.json.".into(),
        },
    }
}
pub(crate) fn device(
    id: &str,
    key: u16,
    t: i32,
    ids: &[&str],
    state: Instrument,
) -> DeviceDescriptor {
    DeviceDescriptor {
        label: id.into(),
        json: serde_json::json!({}),
        id: id.into(),
        key,
        legacy_type: t,
        switch_reset: vec![],
        params: ids
            .iter()
            .map(|id| DeviceUse {
                param: (*id).into(),
                default: state.get_param(id),
                min: None,
                max: None,
                labels: None,
                visible_when: None,
                inert: false,
            })
            .collect(),
        rows: vec![],
        defaults: serde_json::to_value(state).unwrap(),
    }
}
pub(crate) fn row(id: &str) -> Row {
    Row::Param {
        param: id.into(),
        control_style: None,
        label_override: None,
        css_class: "selectRow".into(),
    }
}
pub(crate) fn params() -> Vec<ParamDescriptor> {
    let mut params = vec![
        shared::param(
            1,
            "wave",
            "Wave",
            "w",
            crate::config::wave_names,
            0,
            8,
            serde_json::json!(1),
            2,
        ),
        shared::param(
            19,
            "transition",
            "Transition",
            "d",
            crate::config::transition_names,
            0,
            5,
            serde_json::json!(1),
            2,
        ),
        shared::param(
            20,
            "effect",
            "Effect",
            "c",
            crate::config::effect_names,
            0,
            5,
            serde_json::json!(0),
            2,
        ),
        shared::param(
            21,
            "chorus",
            "Chorus",
            "h",
            crate::config::chorus_names,
            0,
            9,
            serde_json::json!(0),
            2,
        ),
        shared::param(
            22,
            "volume",
            "Volume",
            "v",
            &[],
            -25,
            25,
            serde_json::json!(0),
            2,
        ),
        shared::param(23, "pan", "Pan", "Y", &[], 0, 100, serde_json::json!(50), 6),
        shared::param(
            24,
            "muted",
            "Mute",
            "U",
            &[],
            0,
            1,
            serde_json::json!(false),
            6,
        ),
    ];
    for p in &mut params {
        p.json.default_on_unknown = p.default.as_i64().unwrap_or(0) as i32;
        match p.id.as_str() {
            "wave" => portable(
                p,
                "wave",
                "raw",
                &[
                    "triangle",
                    "square",
                    "1/4 pulse",
                    "1/8 pulse",
                    "sawtooth",
                    "double saw",
                    "double pulse",
                    "spiky",
                    "rounded",
                ],
                &[("pulse wide", 2), ("pulse narrow", 3), ("plateau", 8)],
            ),
            "volume" => {
                p.json.labels.clear();
                portable(p, "volume", "bbVolume", &[], &[]);
            }
            "pan" => portable(p, "pan", "pan100", &[], &[]),
            "transition" => {
                portable(
                    p,
                    "transition",
                    "raw",
                    &["normal", "interrupt", "continue", "slide", "slide", "continue"],
                    &[
                        ("seamless", 0),
                        ("binary", 0),
                        ("sudden", 1),
                        ("smooth", 2),
                        ("portamento", 4),
                    ],
                );
                let b = p.json.portable.as_mut().unwrap();
                b.read_keys = vec!["envelope".into()];
                b.effect = Some("transition type".into());
            }
            "chorus" => {
                portable(
                    p,
                    "unison",
                    "raw",
                    &[
                        "none",
                        "shimmer",
                        "hum",
                        "honky tonk",
                        "dissonant",
                        "fifth",
                        "octave",
                        "bowed",
                        "none",
                        "none",
                    ],
                    &[
                        ("union", 0),
                        ("fifths", 5),
                        ("octaves", 6),
                        ("custom harmony", 8),
                        ("none", 9),
                    ],
                );
                p.json.portable.as_mut().unwrap().read_keys =
                    vec!["chorus".into(), "interval".into()];
            }
            "effect" => {
                portable(
                    p,
                    "vibrato",
                    "raw",
                    &["none", "light", "delayed", "heavy", "none", "none"],
                    &[
                        ("vibrato light", 1),
                        ("vibrato delayed", 2),
                        ("vibrato heavy", 3),
                        ("tremolo light", 4),
                        ("tremolo heavy", 5),
                    ],
                );
                let b = p.json.portable.as_mut().unwrap();
                b.read_keys = vec!["effect".into()];
                b.effect = Some("vibrato".into());
            }
            _ => {}
        }
    }
    params
}

/// Default exact binding: adding any parameter automatically preserves it in public JSON.
pub(crate) fn json_binding(id: &str, labels: &[&str]) -> JsonBinding {
    let key = id
        .split('_')
        .enumerate()
        .map(|(i, s)| {
            if i == 0 {
                s.into()
            } else {
                s[..1].to_uppercase() + &s[1..]
            }
        })
        .collect::<String>();
    JsonBinding {
        key: format!("chippedbox.{key}"),
        labels: labels.iter().map(|s| s.to_string()).collect(),
        import_aliases: Default::default(),
        read_keys: vec![],
        transform: "raw".into(),
        default_on_unknown: 0,
        portable: None,
        effect: None,
        envelope_target: None,
        index: None,
    }
}
pub(crate) fn portable(
    p: &mut ParamDescriptor,
    key: &str,
    transform: &str,
    labels: &[&str],
    aliases: &[(&str, usize)],
) {
    let mut b = json_binding(&p.id, labels);
    b.key = key.into();
    b.transform = transform.into();
    b.default_on_unknown = p.default.as_i64().unwrap_or(0) as i32;
    b.import_aliases = aliases.iter().map(|(s, i)| (s.to_string(), *i)).collect();
    p.json.portable = Some(Box::new(b));
}
