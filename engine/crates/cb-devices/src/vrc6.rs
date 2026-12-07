// MIT. vrc6 declarations.
use crate::shared::{construction_state, device, row};
use crate::*;
pub(crate) fn params() -> Vec<ParamDescriptor> {
    vec![]
}
pub fn default_state() -> crate::legacy_view::LegacyInstrument {
    let mut state = construction_state();
    state.instrument_type = 4;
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
        "vrc6",
        5,
        4,
        &[
            "volume",
            "pan",
            "muted",
            "transition",
            "wave",
            "pulse_waveform",
            "pulse_nes_accurate",
            "modulators",
            "filter",
            "effect",
            "chorus",
        ],
        default_state(),
    );
    for u in &mut d.params {
        // Hardware is unconditional outside `pre-e`: the NES flag stays readable from
        // historical URLs/JSON but is inert and never written (same as the 2A03).
        u.inert = u.param == "pulse_nes_accurate";
        if u.param == "wave" {
            u.max = Some(7);
            // ChippedBox-legacy/synth/synth.ts:403: (index + 1) / 16.
            u.labels = Some(vec![
                "6.25%".into(),
                "12.5%".into(),
                "18.75%".into(),
                "25%".into(),
                "31.25%".into(),
                "37.5%".into(),
                "43.75%".into(),
                "50%".into(),
            ]);
        }
    }
    d.params
        .iter_mut()
        .find(|u| u.param == "pulse_waveform")
        .unwrap()
        .labels = Some(vec!["pulse".into(), "sawtooth".into()]);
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
    // Saw only: the editor shows this lane while the wave is sawtooth.
    d.rows.push(Row::Group {
        group: "saw_high_seq".into(),
        label_override: Some("Volume high bit".into()),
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
    for (group, label) in [("period_pitch_seq", "Pitch"), ("period_hi_pitch_seq", "Hi Pitch")] {
        d.rows.push(Row::Group {
            group: group.into(),
            label_override: Some(label.into()),
            css_class: "selectRow".into(),
        });
    }
    for (group, label) in [("arp_seq", "Arpeggio"), ("arp_fixed_seq", "Arpeggio (fixed)"), ("arp_relative_seq", "Arpeggio (relative)")] {
        d.rows.push(Row::Group {
            group: group.into(),
            label_override: Some(label.into()),
            css_class: "selectRow".into(),
        });
    }
    d.label = "VRC6".into();
    d.json = serde_json::json!({"name": "VRC6 pulse", "type": "PWM", "importTypes": [], "duties": [6.25, 12.5, 18.75, 25, 31.25, 37.5, 43.75, 50], "rules": [{"when": {}, "remove": ["wave"]}, {"when": {"pulse_waveform": 1}, "writes": {"type": "chip", "wave": "sawtooth"}}]});
    d
}

#[cfg(test)]
mod tests {
    #[test]
    fn nes_flag_is_inert_and_has_no_row() {
        let d=super::descriptor();
        assert!(d.params.iter().any(|u|u.param=="pulse_nes_accurate"&&u.inert));
        assert!(!d.rows.iter().any(|row|matches!(row,crate::Row::Param{param,..} if param=="pulse_nes_accurate")));
    }
    #[test]
    fn accepted_arpeggio_has_an_editable_lane() {
        let d=super::descriptor();
        assert!(crate::mod_targets::descriptors().iter().any(|t|t.key==7&&t.devices.contains(&"vrc6")));
        assert!(d.rows.iter().any(|row|matches!(row,crate::Row::Group{group,..} if group=="arp_seq")));
        assert!(d.rows.iter().any(|row|matches!(row,crate::Row::Group{group,..} if group=="saw_high_seq")));
    }
}
