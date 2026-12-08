// MIT. Instrument application storage; flat fields are confined to the legacy boundary.
pub use cb_devices::state::{DeviceId, DeviceState, ParamValue};
use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Instrument {
    pub state: DeviceState,
    pub volume: i32,
    pub pan: i32,
    pub muted: bool,
    #[serde(skip)]
    pub stash: Vec<StashedDevice>,
}
// Legacy caches volume per type; pan and mute are global and never reset on switches.
#[derive(Clone, Debug, PartialEq)]
pub struct StashedDevice {
    pub device: DeviceId,
    pub state: DeviceState,
    pub volume: i32,
}
impl Default for Instrument {
    fn default() -> Self {
        // Construction uses neutral effects independently of historical wire defaults.
        let mut state = DeviceState::new(1);
        clear_effects(&mut state);
        Self {
            state,
            volume: 0,
            pan: 50,
            muted: false,
            stash: vec![],
        }
    }
}
impl Instrument {
    /// Generic model access includes global mixer fields, independently of serialization.
    pub fn get_param(&self, id: &str) -> Option<ParamValue> {
        match id {
            "volume" => Some(ParamValue::Int(self.volume)),
            "pan" => Some(ParamValue::Int(self.pan)),
            "muted" => Some(ParamValue::Bool(self.muted)),
            _ => self.state.get(id).cloned(),
        }
    }
    pub fn set_param(&mut self, id: &str, value: ParamValue) -> Result<(), String> {
        let p = cb_devices::registry()
            .params
            .iter()
            .find(|p| p.id == id)
            .ok_or("unknown parameter")?;
        match (id, value) {
            ("volume", ParamValue::Int(n)) => self.volume = n.clamp(p.min, p.max),
            ("pan", ParamValue::Int(n)) => self.pan = n.clamp(p.min, p.max),
            ("muted", ParamValue::Bool(n)) => self.muted = n,
            (id, value) => return self.state.set(id, value),
        }
        Ok(())
    }

    pub fn switch_device(&mut self, device: DeviceId) -> Result<(), String> {
        if !cb_devices::registry()
            .devices
            .iter()
            .any(|d| d.key == device)
        {
            return Err("unknown device".into());
        }
        if self.state.device == device {
            return Ok(());
        }
        let next = self
            .stash
            .iter()
            .position(|s| s.device == device)
            .map(|i| self.stash.remove(i))
            .unwrap_or_else(|| StashedDevice {
                device,
                state: {
                    let d = cb_devices::registry()
                        .devices
                        .iter()
                        .find(|d| d.key == device)
                        .unwrap();
                    let legacy = serde_json::from_value(d.defaults.clone()).unwrap();
                    { let mut state = Self::from_legacy(&legacy).state; if let Some(ParamValue::Mods(mods)) = state.get("modulators") { let mut mods = mods.clone(); for m in &mut mods { m.clock = crate::ModClock::Time(16667); } state.set("modulators", ParamValue::Mods(mods)).unwrap(); } clear_effects(&mut state); state }
                },
                volume: 0,
            });
        let old = std::mem::replace(&mut self.state, next.state);
        let volume = std::mem::replace(&mut self.volume, next.volume);
        self.stash.retain(|s| s.device != old.device);
        self.stash.push(StashedDevice {
            device: old.device,
            state: old,
            volume,
        });
        Ok(())
    }
    pub fn from_legacy(i: &cb_devices::legacy_view::LegacyInstrument) -> Self {
        let mut state = DeviceState::from_legacy(i);
        if state.get("modulators").is_some() {
            state
                .set(
                    "modulators",
                    ParamValue::Mods(crate::legacy::decode::sequence_modulators(i)),
                )
                .unwrap();
        }
        Self {
            state,
            volume: crate::mixer::migrate_volume(i.volume),
            pan: crate::mixer::migrate_pan(i.pan),
            muted: i.muted,
            stash: vec![],
        }
    }
    pub fn to_legacy(&self) -> cb_devices::legacy_view::LegacyInstrument {
        let mut i = cb_devices::legacy_view::to_legacy(&self.state);
        i.volume = crate::mixer::old_volume(self.volume);
        i.pan = (self.pan as f64*8.0/100.0+0.5).floor() as i32;
        i.muted = self.muted;
        i
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn type_switch_caches_volume_but_pan_and_mute_stay_global() {
        let mut i = Instrument::default();
        i.volume = 3;
        i.pan = 7;
        i.muted = true;
        i.switch_device(2).unwrap();
        assert_eq!((i.volume, i.pan, i.muted), (0, 7, true));
        i.volume = 1;
        i.pan = 2;
        i.muted = false;
        i.switch_device(1).unwrap();
        assert_eq!((i.volume, i.pan, i.muted), (3, 2, false));
        i.switch_device(2).unwrap();
        assert_eq!(i.volume, 1);
    }
    #[test]
    fn descriptor_defaults_project_exactly_and_invalid_edits_are_atomic() {
        let r = cb_devices::registry();
        for d in &r.devices {
            let s = r.default_state(d.key);
            let projected = cb_devices::legacy_view::to_legacy(&s);
            if d.key == 4 {
                assert_eq!(projected.pulse_sequence[0], 3);
            } else {
                assert_eq!(serde_json::to_value(&projected).unwrap(), d.defaults);
            }
            assert_eq!(
                DeviceState::from_legacy(&cb_devices::legacy_view::to_legacy(&s)),
                s
            );
        }
        let mut i = Instrument::default();
        let original = i.clone();
        assert!(i.switch_device(65535).is_err());
        assert!(i.state.set("wave", ParamValue::Bool(true)).is_err());
        assert!(i.state.set("volume", ParamValue::Int(3)).is_err());
        assert_eq!(i, original);
        i.switch_device(4).unwrap();
        assert!(i.state.set("pulse_steps", ParamValue::Int(1)).is_err());
        assert_eq!(i.to_legacy().pulse_sequence[0], 0);
        let mut expected = crate::legacy::decode::sequence_modulators(&i.to_legacy());
        for m in &mut expected { m.clock = crate::ModClock::Time(16667); }
        assert_eq!(i.state.get("modulators"), Some(&ParamValue::Mods(expected)));
    }
}

/// New instruments use neutral values; descriptor defaults remain the wire defaults.
pub(crate) fn clear_effects(state: &mut DeviceState) {
    use cb_devices::effects::{detune, pitch_shift};
    for (id, value) in [("transition", 0), ("chorus", 0), ("filter", 0), ("effect", 0), ("pitch_shift", pitch_shift::CENTER), ("detune", detune::CENTER)] {
        if state.get(id).is_some() { state.set(id, ParamValue::Int(value)).unwrap(); }
    }
}
