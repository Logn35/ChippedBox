// MIT. Flat instrument projection used by DSP and legacy codecs.
use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Operator {
    pub frequency: i32,
    pub amplitude: i32,
    pub envelope: i32,
}
impl Operator {
    pub fn new(i: usize) -> Self {
        Self {
            frequency: 0,
            amplitude: if i <= 1 { 15 } else { 0 },
            envelope: if i == 0 { 0 } else { 1 },
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct LegacyInstrument {
    pub instrument_type: i32,
    pub wave: i32,
    pub noise_type: i32,
    pub noise_mode: i32,
    pub pulse_waveform: i32,
    pub pulse_steps: i32,
    pub pulse_volume_steps: i32,
    pub pulse_pitch_steps: i32,
    pub pulse_hi_pitch_steps: i32,
    pub pulse_duty_tick: i32,
    pub pulse_volume_tick: i32,
    pub pulse_pitch_tick: i32,
    pub pulse_hi_pitch_tick: i32,
    pub pulse_nes_accurate: bool,
    pub pulse_sequence: Vec<i32>,
    pub pulse_volume_sequence: Vec<i32>,
    pub pulse_pitch_sequence: Vec<i32>,
    pub pulse_hi_pitch_sequence: Vec<i32>,
    pub filter: i32,
    pub transition: i32,
    pub effect: i32,
    pub chorus: i32,
    pub volume: i32,
    pub pan: i32,
    pub muted: bool,
    pub algorithm: i32,
    pub feedback_type: i32,
    pub feedback_amplitude: i32,
    pub feedback_envelope: i32,
    pub operators: Vec<Operator>,
}
impl Default for LegacyInstrument {
    fn default() -> Self {
        Self {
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
            operators: (0..4).map(Operator::new).collect(),
        }
    }
}
impl LegacyInstrument {
    /// Structural parameter binding. Unknown ids and wrong value types fail atomically.
    pub fn get_param(&self, id: &str) -> Option<serde_json::Value> {
        let mut value = serde_json::to_value(self).ok()?;
        for key in id.split('.') {
            value = if let Ok(index) = key.parse::<usize>() {
                value.get(index)?.clone()
            } else {
                value.get(key)?.clone()
            };
        }
        Some(value)
    }
    pub fn set_param(&mut self, id: &str, value: serde_json::Value) -> Result<(), String> {
        let mut candidate = serde_json::to_value(&*self).map_err(|e| e.to_string())?;
        let mut target = &mut candidate;
        for key in id.split('.') {
            target = if let Ok(index) = key.parse::<usize>() {
                target.get_mut(index)
            } else {
                target.get_mut(key)
            }
            .ok_or_else(|| format!("unknown parameter: {id}"))?;
        }
        *target = value;
        *self = serde_json::from_value(candidate).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn reset_legacy_type(&mut self, t: i32) {
        // legacy synth.ts:1213: editor caches intentionally omitted.
        self.instrument_type = t;
        self.wave = 1;
        self.transition = 1;
        self.volume = 0;
        if t == 0 {
            self.pulse_steps = 64;
            self.pulse_volume_steps = 64;
            self.pulse_pitch_steps = 64;
            self.pulse_hi_pitch_steps = 64;
            self.pulse_sequence.fill(3);
            self.filter = 1;
            self.effect = 0;
            self.chorus = 0;
        }
        if t == 3 || t == 4 {
            self.wave = 0;
            self.pulse_steps = 1;
            self.pulse_volume_steps = 1;
            self.pulse_pitch_steps = 1;
            self.pulse_hi_pitch_steps = 1;
            self.pulse_sequence.fill(0);
            self.filter = 0;
            self.effect = 0;
            self.chorus = 0;
        }
        if t == 0 || t == 3 || t == 4 {
            self.pulse_duty_tick = 13;
            self.pulse_volume_tick = 13;
            self.pulse_pitch_tick = 13;
            self.pulse_hi_pitch_tick = 13;
            self.pulse_nes_accurate = false;
            self.pulse_volume_sequence.fill(15);
            self.pulse_pitch_sequence.fill(8);
            self.pulse_hi_pitch_sequence.fill(12);
        }
        if t == 2 {
            self.noise_type = 0;
            self.noise_mode = 1;
            self.pulse_nes_accurate = false;
            self.effect = 0;
            self.algorithm = 0;
            self.feedback_type = 0;
            self.feedback_amplitude = 0;
            self.feedback_envelope = 1;
            self.operators = (0..4).map(Operator::new).collect();
        }
    }
}
// MIT. Generic projection driven by the same ordered descriptor bindings as DeviceState.
pub fn to_legacy(state: &crate::state::DeviceState) -> LegacyInstrument {
    let r = crate::registry();
    let d = r
        .devices
        .iter()
        .find(|d| d.key == state.device)
        .expect("registered device");
    let mut value = d.defaults.clone();
    for (u, param) in d
        .params
        .iter()
        .filter(|u| !crate::state::mixer(&u.param))
        .zip(&state.params)
    {
        let binding = &r.params.iter().find(|p| p.id == u.param).unwrap().legacy;
        if binding.field.is_empty() {
            continue;
        }
        let pointer = pointer(binding);
        *value.pointer_mut(&pointer).expect("valid legacy binding") = param.json();
    }
    let mut i: LegacyInstrument = serde_json::from_value(value).expect("valid legacy projection");
    if let Some(crate::state::ParamValue::Mods(mods)) = state.get("modulators") {
        i.pulse_sequence.fill(if d.id == "vrc6" { 0 } else { 3 });
        i.pulse_volume_sequence.fill(15);
        i.pulse_pitch_sequence.fill(8);
        i.pulse_hi_pitch_sequence.fill(12);
        for m in mods {
            let crate::state::ModShape::Drawn { values, .. } = &m.shape else {
                continue;
            };
            let (seq, len, tick, center) = match m.target {
                1 => (
                    &mut i.pulse_sequence,
                    &mut i.pulse_steps,
                    &mut i.pulse_duty_tick,
                    0,
                ),
                2 => (
                    &mut i.pulse_volume_sequence,
                    &mut i.pulse_volume_steps,
                    &mut i.pulse_volume_tick,
                    0,
                ),
                3 => (
                    &mut i.pulse_pitch_sequence,
                    &mut i.pulse_pitch_steps,
                    &mut i.pulse_pitch_tick,
                    8,
                ),
                4 => (
                    &mut i.pulse_hi_pitch_sequence,
                    &mut i.pulse_hi_pitch_steps,
                    &mut i.pulse_hi_pitch_tick,
                    12,
                ),
                _ => continue,
            };
            *len = values.len() as i32;
            for (dest, src) in seq.iter_mut().zip(values) {
                *dest = *src + center;
            }
            if let crate::state::ModClock::Time(us) = m.clock {
                *tick = crate::config::pulse_tick_ms_options
                    .iter()
                    .position(|&ms| ms as u32 * 1000 == us)
                    .unwrap_or(13) as i32;
            }
        }
    }
    i
}

/// Structural Rust path from the legacy camelCase field binding (FM paths retain indices).
pub fn pointer(binding: &crate::LegacyBinding) -> String {
    let mut path = String::from("/");
    for c in binding.field.chars() {
        if c == '.' {
            path.push('/');
        } else if c.is_ascii_uppercase() {
            path.push('_');
            path.push(c.to_ascii_lowercase());
        } else {
            path.push(c);
        }
    }
    path
}
