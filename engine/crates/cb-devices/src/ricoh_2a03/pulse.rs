// MIT. 2A03 pulse declarations (device key "2a03_pulse", legacy type 3 "pulse").
use crate::shared::{construction_state, device, row};
use crate::*;
pub(crate) fn params() -> Vec<ParamDescriptor> {
    let mut params = vec![
        shared::param(
            4,
            "pulse_waveform",
            "Waveform",
            "C",
            &[],
            0,
            2,
            serde_json::json!(0),
            10,
        ),
        shared::param(
            13,
            "pulse_nes_accurate",
            "NES accurate",
            "q",
            &[],
            0,
            1,
            serde_json::json!(false),
            7,
        ),
    ];
    for p in &mut params {
        let (key, transform) = match p.id.as_str() {
            "pulse_waveform" => ("waveform", "raw"),
            "pulse_nes_accurate" => ("nesAccurate", "raw"),
            _ => ("unknown", "raw"),
        };
        p.json.key = format!("chippedbox.{key}");
        p.json.transform = transform.into();
        p.json.read_keys = vec![key.into()];
    }
    // Hardware sweep unit. Advanced, v16-only (no legacy binding:
    // legacy import takes the defaults, compatibility export omits them).
    for (key, id, name, labels, max, default, json) in [
        (42, "sweep_enable", "Sweep", &[][..], 1, serde_json::json!(false), "sweepEnable"),
        (43, "sweep_period", "Sweep period", &[][..], 7, serde_json::json!(0), "sweepPeriod"),
        (44, "sweep_shift", "Sweep shift", &[][..], 7, serde_json::json!(0), "sweepShift"),
        (45, "sweep_negate", "Sweep negate", &[][..], 1, serde_json::json!(true), "sweepNegate"),
        (46, "sweep_channel", "Sweep negate as", &["pulse 1", "pulse 2"][..], 1, serde_json::json!(0), "sweepChannel"),
    ] {
        let mut p = shared::param(key, id, name, "", labels, 0, max, default, 16);
        p.advanced = true;
        p.legacy.field.clear();
        p.json.key = format!("chippedbox.{json}");
        p.json.transform = "raw".into();
        p.json.read_keys = vec![json.into()];
        params.push(p);
    }
    {
        let mut p = shared::param(47, "dpcm_kit", "DPCM kit", "", &[], 0, 0, serde_json::json!([]), 16);
        p.kind = "dpcm_kit".into(); p.legacy.field.clear();
        p.json.key = "chippedbox.dpcmKit".into();
        params.push(p);
    }
    // Throwaway T6 proof: feature-only, no legacy binding or DSP consumer.
    #[cfg(feature = "test-fixture")]
    {
        let mut p = shared::param(
            65534,
            "test_gain",
            "Test gain",
            "",
            &[],
            0,
            8,
            serde_json::json!(0),
            16,
        );
        p.advanced = true;
        p.legacy.field.clear();
        params.push(p);
    }
    {
        let mut p = shared::param(
            41,
            "modulators",
            "Modulators",
            "",
            &[],
            0,
            0,
            serde_json::json!([]),
            16,
        );
        p.kind = "mods".into();
        p.legacy.field.clear();
        p.json.key = "chippedbox.modulators".into();
        params.push(p);
    }
    params
}

pub fn default_state() -> crate::legacy_view::LegacyInstrument {
    let mut state = construction_state();
    state.instrument_type = 3;
    state.filter = 0;
    state.pulse_hi_pitch_steps = 1;
    state.pulse_pitch_steps = 1;
    state.pulse_sequence = vec![0; 64];
    state.pulse_steps = 1;
    state.pulse_volume_steps = 1;
    state.wave = 0;
    state
}
pub(crate) fn descriptor() -> DeviceDescriptor {
    let mut d = device(
        "2a03_pulse",
        4,
        3,
        &[
            "volume",
            "pan",
            "muted",
            "transition",
            "wave",
            "pulse_waveform",
            "dpcm_kit",
            "pulse_nes_accurate",
            "modulators",
            "filter",
            "effect",
            "chorus",
        ],
        default_state(),
    );
    for u in &mut d.params {
        u.inert = u.param == "pulse_nes_accurate";
        if u.param == "wave" {
            u.max = Some(3);
            u.labels = Some(vec![
                "12.5%".into(),
                "25%".into(),
                "50%".into(),
                "75%".into(),
            ]);
        }
    }
    d.params
        .iter_mut()
        .find(|u| u.param == "pulse_waveform")
        .unwrap()
        .labels = Some(vec!["pulse".into(), "triangle".into(), "DPCM".into()]);
    // Exact first-switch reset fields from frozen Instrument.setTypeAndReset.
    d.switch_reset = [
        "wave",
        "pulse_nes_accurate",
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
        Row::Param {
            param: "pulse_waveform".into(),
            control_style: None,
            label_override: Some("Wave".into()),
            css_class: "selectRow".into(),
        },
        row("filter"),
        row("effect"),
        row("transition"),
        row("chorus"),
    ];
    d.rows.push(Row::Group {
        group: "duty_seq".into(),
        label_override: Some("Duty Cycle".into()),
        css_class: "selectRow".into(),
    });
    d.rows.push(Row::Group {
        group: "volume_seq".into(),
        label_override: Some("Volume".into()),
        css_class: "selectRow".into(),
    });
    d.rows.push(Row::Group {
        group: "hi_pitch_seq".into(),
        label_override: Some("Hi Pitch".into()),
        css_class: "selectRow".into(),
    });
    d.rows.push(Row::Group {
        group: "pitch_seq".into(),
        label_override: Some("Pitch".into()),
        css_class: "selectRow".into(),
    });
    // FT-native accumulating period pitch (new keys 9/10; raw targets 5/6 stay retired).
    for (group, label) in [("period_pitch_seq", "Pitch"), ("period_hi_pitch_seq", "Hi Pitch")] {
        d.rows.push(Row::Group {
            group: group.into(),
            label_override: Some(label.into()),
            css_class: "selectRow".into(),
        });
    }
    // Absolute arpeggio sequence; raw period targets 5/6 are retired.
    for (group, label) in [("arp_seq", "Arpeggio"), ("arp_fixed_seq", "Arpeggio (fixed)"), ("arp_relative_seq", "Arpeggio (relative)")] {
        d.rows.push(Row::Group {
            group: group.into(),
            label_override: Some(label.into()),
            css_class: "selectRow".into(),
        });
    }
    for id in ["sweep_enable", "sweep_period", "sweep_shift", "sweep_negate", "sweep_channel"] {
        d.params.push(DeviceUse {
            param: id.into(),
            default: None,
            min: None,
            max: None,
            labels: None,
            // The triangle has no sweep unit.
            visible_when: Some(Cond {
                param: "pulse_waveform".into(),
                values: vec![0],
            }),
            inert: false,
        });
        d.rows.push(row(id));
    }
    #[cfg(feature = "test-fixture")]
    {
        d.params.push(DeviceUse {
            param: "test_gain".into(),
            default: None,
            min: None,
            max: None,
            labels: None,
            visible_when: None,
            inert: false,
        });
        d.rows.push(row("test_gain"));
    }
    d.label = "2A03".into();
    d.json = serde_json::json!({"name": "2a03_pulse", "importNames": ["2A03 pulse"], "type": "PWM", "importTypes": ["PWM"], "duties": [12.5, 25, 50, 75], "importLoss": "PWM approximated by 2A03 duty steps", "rules": [{"when": {}, "remove": ["wave"]}, {"when": {"pulse_waveform": 1}, "writes": {"type": "chip", "wave": "triangle"}}]});
    d
}
