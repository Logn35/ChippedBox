// MIT. Pin declarations against the still-present legacy model, including inactive fields.
use super::*;
use crate::legacy_view::LegacyInstrument as Instrument;
use std::collections::HashSet;
#[test]
fn declared_defaults_match_legacy_field_for_field() {
    assert_eq!(shared::construction_state(), Instrument::default());
    let states = [
        chip::default_state(),
        fm::default_state(),
        noise::default_state(),
        ricoh_2a03::pulse::default_state(),
        vrc6::default_state(),
    ];
    for (t, state) in states.into_iter().enumerate() {
        let mut old = Instrument::default();
        old.reset_legacy_type(t as i32);
        assert_eq!(state, old, "device {t}");
        assert_eq!(
            registry().devices[t].defaults,
            serde_json::to_value(old).unwrap()
        );
    }
}
#[test]
fn keys_are_unique_and_locked() {
    let r = registry();
    let mut params = serde_json::Map::new();
    let mut devices = serde_json::Map::new();
    let mut seen = HashSet::new();
    for p in &r.params {
        assert!(seen.insert(p.key));
        assert!(params.insert(p.id.clone(), p.key.into()).is_none());
    }
    seen.clear();
    for d in &r.devices {
        assert!(seen.insert(d.key));
        assert!(devices.insert(d.id.clone(), d.key.into()).is_none());
    }
    let lock: Value =
        serde_json::from_str(include_str!("../../../../../tests/devices/keys.lock.json")).unwrap();
    #[cfg(feature = "test-fixture")]
    {
        params.remove("test_gain");
        params.remove("test_insert_gain");
    }
    for key in lock["retired_params"].as_object().unwrap().values() {
        assert!(!params.values().any(|v| v == key), "retired key reused");
    }
    let targets: serde_json::Map<String, Value> = r
        .mod_targets
        .iter()
        .map(|t| (t.id.into(), t.key.into()))
        .collect();
    for key in lock["retired_mod_targets"].as_object().unwrap().values() {
        assert!(!targets.values().any(|v| v == key), "retired target reused");
    }
    let song: serde_json::Map<String, Value> = r
        .song_params
        .iter()
        .map(|p| (p.id.into(), p.key.into()))
        .collect();
    assert_eq!(
        serde_json::json!({"mixer_units":{"song_chunk":9,"enabled":1,"volume_bits":6,"pan_bits":7},"fine_pin_volume":{"song_chunk":6,"enabled":1,"bits":4},"song_metadata":{"name":7,"author":8,"max_code_points":64},"instrument_modes":{"song_chunk":3,"values":{"one":0,"pattern":1,"pattern_layered":2,"layered":3,"per_note_reserved":4}},"rhythm_storage":{"song_chunk":4,"parts_per_beat":24,"grids":[3,4,6,8,12,24]},"sample_bank":{"song_chunk":2},"params":params,"devices":devices,"mod_targets":targets,"song_params":song,"retired_params":lock["retired_params"],"retired_mod_targets":{"period_offset":5,"hi_period_offset":6},"retired_song_params": {"nes_filter": crate::song::KEY_NES_FILTER}}),
        lock
    );
}
fn leaves(value: &Value, prefix: String, out: &mut HashSet<String>) {
    match value {
        Value::Object(o) => {
            for (k, v) in o {
                leaves(
                    v,
                    if prefix.is_empty() {
                        k.clone()
                    } else {
                        format!("{prefix}.{k}")
                    },
                    out,
                )
            }
        }
        Value::Array(a) if prefix == "operators" => {
            for (i, v) in a.iter().enumerate() {
                leaves(v, format!("{prefix}.{i}"), out)
            }
        }
        _ => {
            out.insert(prefix);
        }
    }
}
#[test]
fn every_legacy_field_is_bound_and_defaults_resolve() {
    let r = registry();
    let old = Instrument::default();
    let mut fields = HashSet::new();
    leaves(
        &serde_json::to_value(&old).unwrap(),
        String::new(),
        &mut fields,
    );
    // Device identity is bound by DeviceDescriptor.legacy_type, not a parameter.
    assert!(fields.remove("instrument_type"));
    for p in r.params.iter().filter(|p| !p.legacy.field.is_empty()) {
        assert!(fields.remove(&p.id), "duplicate or unknown {}", p.id);
        assert_eq!(old.get_param(&p.id), Some(if p.id=="pan" {serde_json::json!(4)} else {p.default.clone()}));
        assert!(!p.legacy.field.is_empty());
        assert_eq!(p.legacy.url_tag.len(), 1);
        assert!(p.legacy.since_version <= p.legacy.until_version);
        assert_eq!(p.legacy.until_version, 15);
        assert!(p.legacy.json_name.is_none() && p.legacy.json_transform.is_none());
    }
    for key in [
        "pulse_steps",
        "pulse_volume_steps",
        "pulse_pitch_steps",
        "pulse_hi_pitch_steps",
        "pulse_duty_tick",
        "pulse_volume_tick",
        "pulse_pitch_tick",
        "pulse_hi_pitch_tick",
        "pulse_sequence",
        "pulse_volume_sequence",
        "pulse_pitch_sequence",
        "pulse_hi_pitch_sequence",
    ] {
        assert!(fields.remove(key));
    }
    assert!(fields.is_empty(), "unbound: {fields:?}");
    for d in &r.devices {
        let mut ids = HashSet::new();
        for u in &d.params {
            assert!(ids.insert(&u.param));
            let p = r.params.iter().find(|p| p.id == u.param).unwrap();
            assert_eq!(
                u.default.as_ref(),
                d.defaults
                    .pointer(&format!("/{}", u.param.replace('.', "/")))
            );
            assert!(u.min.unwrap_or(p.min) <= u.max.unwrap_or(p.max));
        }
        for row in &d.rows {
            match row {
                Row::Param { param, .. } => assert!(ids.contains(param)),
                Row::Group { group, .. } => assert!(
                    ids.contains(&"modulators".to_string())
                        || r.params
                            .iter()
                            .any(|p| p.group.as_ref() == Some(group) && ids.contains(&p.id))
                ),
                Row::Indexed { count, params, .. } => {
                    for i in 0..*count {
                        for p in params {
                            assert!(ids.contains(&format!("operators.{i}.{p}")));
                        }
                    }
                }
            }
        }
    }
}
#[test]
fn fixture_stays_out_of_registry_and_invalid_sets_are_atomic() {
    let p = test_fixture();
    assert!(!registry().params.iter().any(|real| real.id == p.id));
    let container = serde_json::json!({p.id:3});
    assert_eq!(
        serde_json::from_str::<Value>(&container.to_string()).unwrap(),
        container
    );
    let mut i = Instrument::default();
    let before = i.clone();
    assert!(i.set_param("missing", 1.into()).is_err());
    assert!(i.set_param("volume", "invalid".into()).is_err());
    assert_eq!(i, before);
}

#[test]
fn overrides_and_sequence_dependencies_are_complete() {
    let r = registry();
    for (device, max) in [("2a03_pulse", 3), ("vrc6", 7), ("noise", 4)] {
        let d = r.devices.iter().find(|d| d.id == device).unwrap();
        let wave = d.params.iter().find(|u| u.param == "wave").unwrap();
        assert_eq!(wave.max, Some(max));
        assert_eq!(wave.labels.as_ref().unwrap().len(), (max + 1) as usize);
    }
    let vrc6 = r.devices.iter().find(|d| d.id == "vrc6").unwrap();
    let duty = vrc6
        .params
        .iter()
        .find(|u| u.param == "wave")
        .unwrap()
        .labels
        .as_ref()
        .unwrap();
    assert_eq!(
        duty,
        &["6.25%", "12.5%", "18.75%", "25%", "31.25%", "37.5%", "43.75%", "50%"]
    );
    for p in &r.params {
        if let Sanitize::SeqLen { len_param } = &p.sanitize {
            assert_eq!(p.kind, "sequence");
            let len = r.params.iter().find(|p| &p.id == len_param).unwrap();
            assert_eq!(p.group, len.group);
            assert_eq!(p.length, Some(len.max as usize));
        }
        if p.id.starts_with("operators.") {
            assert_eq!(p.legacy.field, p.id);
            assert_eq!(
                p.legacy.payload_index,
                p.id.split('.').nth(1).unwrap().parse().ok()
            );
        }
    }
    assert_eq!(
        r.params
            .iter()
            .filter(|p| matches!(p.sanitize, Sanitize::Custom { .. }))
            .count(),
        0
    );
}
