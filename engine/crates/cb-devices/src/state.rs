// MIT. Descriptor-owned state shared by the model and the engine adapter.
use crate::legacy_view::LegacyInstrument;
use crate::{registry, Registry, Sanitize};
use serde::{Deserialize, Serialize};
use serde_json::Value;
pub type DeviceId = u16;
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Modulator {
    pub target: u16,
    pub clock: ModClock,
    pub shape: ModShape,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub enum ModClock {
    Tick(u8),
    Time(u32),
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub enum ModShape {
    Preset(u8),
    Drawn {
        values: Vec<i32>,
        loop_start: Option<u8>,
        release: Option<u8>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub enum ParamValue {
    Int(i32),
    Bool(bool),
    Seq(Vec<i32>),
    Mods(Vec<Modulator>),
    DpcmKit(Vec<Option<crate::dpcm::DpcmKey>>),
}
impl ParamValue {
    pub fn from_json(v: &Value) -> Option<Self> {
        if let Some(b) = v.as_bool() {
            Some(Self::Bool(b))
        } else if let Some(n) = v.as_i64() {
            i32::try_from(n).ok().map(Self::Int)
        } else {
            v.as_array()
                .and_then(|a| {
                    a.iter()
                        .map(|x| x.as_i64().and_then(|n| i32::try_from(n).ok()))
                        .collect::<Option<Vec<_>>>()
                })
                .map(Self::Seq)
        }
    }
    pub fn json(&self) -> Value {
        match self {
            Self::Int(v) => (*v).into(),
            Self::Bool(v) => (*v).into(),
            Self::Seq(v) => serde_json::json!(v),
            Self::Mods(v) => serde_json::json!(v),
            Self::DpcmKit(v) => serde_json::json!(v),
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct DeviceState {
    pub device: DeviceId,
    pub params: Vec<ParamValue>,
}
pub fn mixer(id: &str) -> bool {
    matches!(id, "volume" | "pan" | "muted")
}
impl Registry {
    pub fn default_state(&self, device: DeviceId) -> DeviceState {
        let d = self
            .devices
            .iter()
            .find(|d| d.key == device)
            .expect("registered device");
        DeviceState {
            device,
            params: d
                .params
                .iter()
                .filter(|u| !mixer(&u.param))
                .map(|u| {
                    let p = self.params.iter().find(|p| p.id == u.param).unwrap();
                    if p.kind == "dpcm_kit" {
                        ParamValue::DpcmKit(vec![])
                    } else if p.kind == "mods" {
                        ParamValue::Mods(vec![])
                    } else {
                        ParamValue::from_json(u.default.as_ref().unwrap_or(&p.default)).unwrap()
                    }
                })
                .collect(),
        }
    }
}
impl DeviceState {
    pub fn new(device: DeviceId) -> Self {
        registry().default_state(device)
    }
    pub fn get(&self, id: &str) -> Option<&ParamValue> {
        let r = registry();
        let d = r.devices.iter().find(|d| d.key == self.device)?;
        let index = d
            .params
            .iter()
            .filter(|u| !mixer(&u.param))
            .position(|u| u.param == id)?;
        self.params.get(index)
    }
    /// Atomic descriptor-driven edit. SeqLen selects active entries, never resizes stored tails.
    pub fn set(&mut self, id: &str, value: ParamValue) -> Result<(), String> {
        let r = registry();
        let d = r
            .devices
            .iter()
            .find(|d| d.key == self.device)
            .ok_or("unknown device")?;
        let uses: Vec<_> = d.params.iter().filter(|u| !mixer(&u.param)).collect();
        let index = uses
            .iter()
            .position(|u| u.param == id)
            .ok_or("unknown parameter")?;
        let u = uses[index];
        let p = r.params.iter().find(|p| p.id == id).unwrap();
        let min = u.min.unwrap_or(p.min);
        let max = u.max.unwrap_or(p.max);
        let scalar = |n: i32| match p.sanitize {
            Sanitize::Wrap => {
                ((n as i64 - min as i64).rem_euclid(max as i64 - min as i64 + 1) + min as i64)
                    as i32
            }
            Sanitize::Mask { mask } => (n as u32 & mask) as i32,
            _ => n.clamp(min, max),
        };
        let value = match (p.kind.as_str(), value) {
            ("dpcm_kit", ParamValue::DpcmKit(v)) if crate::dpcm::valid(&v) => ParamValue::DpcmKit(v),
            ("mods", ParamValue::Mods(v)) => {
                ParamValue::Mods(crate::mod_targets::sanitize(self.device, v))
            }
            ("bool", ParamValue::Bool(v)) => ParamValue::Bool(v),
            ("int" | "enum", ParamValue::Int(v)) => ParamValue::Int(scalar(v)),
            ("sequence", ParamValue::Seq(mut v)) => {
                let len = p.length.unwrap_or(v.len());
                let fill = u
                    .default
                    .as_ref()
                    .unwrap_or(&p.default)
                    .as_array()
                    .and_then(|a| a.first())
                    .and_then(Value::as_i64)
                    .unwrap_or(0) as i32;
                v.resize(len, fill);
                v.truncate(len);
                v.iter_mut().for_each(|n| *n = scalar(*n));
                ParamValue::Seq(v)
            }
            _ => return Err("wrong parameter kind".into()),
        };
        self.params[index] = value;
        Ok(())
    }
    pub fn from_legacy(i: &LegacyInstrument) -> Self {
        let r = registry();
        let d = r
            .devices
            .iter()
            .find(|d| d.legacy_type == i.instrument_type)
            .unwrap_or(&r.devices[0]);
        let value = serde_json::to_value(i).unwrap();
        // Preserve all 64 stored sequence values on import, including inactive tails.
        Self {
            device: d.key,
            params: d
                .params
                .iter()
                .filter(|u| !mixer(&u.param))
                .map(|u| {
                    let p = r.params.iter().find(|p| p.id == u.param).unwrap();
                    let value = if p.legacy.field.is_empty() {
                        u.default.as_ref().unwrap_or(&p.default)
                    } else {
                        value
                            .pointer(&crate::legacy_view::pointer(&p.legacy))
                            .expect("valid legacy binding")
                    };
                    if p.kind == "dpcm_kit" {
                        ParamValue::DpcmKit(vec![])
                    } else if p.kind == "mods" {
                        ParamValue::Mods(vec![])
                    } else {
                        ParamValue::from_json(value).unwrap()
                    }
                })
                .collect(),
        }
    }
}
