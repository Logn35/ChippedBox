// MIT. Descriptor schema shared by the model and generated panels.
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Sanitize {
    Clamp,
    Wrap,
    Mask { mask: u32 },
    SeqLen { len_param: String },
    Custom { hook: String },
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Cond {
    pub param: String,
    pub values: Vec<i32>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LegacyBinding {
    pub field: String,
    pub url_tag: String,
    pub offset: i32,
    pub write_mask: u32,
    pub since_version: u8,
    pub until_version: u8,
    pub payload_index: Option<usize>,
    /// Historical binding slots retained for registry compatibility; public JSON uses ParamDescriptor.json.
    pub json_name: Option<String>,
    pub json_transform: Option<String>,
    pub note: String,
}
/// JSON bindings are independent of historical URL bindings. Paths use dot-separated array indices.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct JsonBinding {
    pub key: String,
    pub labels: Vec<String>,
    pub import_aliases: std::collections::BTreeMap<String, usize>,
    pub read_keys: Vec<String>,
    pub transform: String,
    pub default_on_unknown: i32,
    pub portable: Option<Box<JsonBinding>>,
    pub effect: Option<String>,
    pub envelope_target: Option<String>,
    pub index: Option<usize>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ParamDescriptor {
    pub id: String,
    pub key: u16,
    pub name: String,
    pub kind: String,
    pub labels: Vec<String>,
    pub min: i32,
    pub max: i32,
    pub length: Option<usize>,
    pub default: Value,
    pub sanitize: Sanitize,
    pub visible_when: Option<Cond>,
    pub group: Option<String>,
    pub modulatable: bool,
    pub advanced: bool,
    pub widget: String,
    pub legacy: LegacyBinding,
    pub json: JsonBinding,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DeviceUse {
    pub param: String,
    pub default: Option<Value>,
    pub min: Option<i32>,
    pub max: Option<i32>,
    pub labels: Option<Vec<String>>,
    pub visible_when: Option<Cond>,
    /// Kept in state and still read from old URLs/JSON, but inert on this
    /// device (hardware behaviour is always on) and never written.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub inert: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Row {
    Param {
        param: String,
        /// Legacy control-level style (the basic-noise menu remains hidden after pitch selection).
        #[serde(skip_serializing_if = "Option::is_none")]
        control_style: Option<String>,
        label_override: Option<String>,
        css_class: String,
    },
    Group {
        group: String,
        label_override: Option<String>,
        css_class: String,
    },
    Indexed {
        count: usize,
        params: Vec<String>,
        label_override: Option<String>,
        css_class: String,
    },
}
#[derive(Clone, Debug, Serialize)]
pub struct DeviceDescriptor {
    /// Display name ("2A03").
    pub label: String,
    /// Declarative portable type, import names, duty ratios and fallback rules.
    pub json: Value,
    /// Legacy fields reset on the first switch, including inactive session params.
    pub switch_reset: Vec<String>,
    pub id: String,
    pub key: u16,
    pub legacy_type: i32,
    pub params: Vec<DeviceUse>,
    pub rows: Vec<Row>,
    /// Full legacy snapshot, including inactive fields, retained for existing tooling.
    pub defaults: Value,
}
/// Where an effect runs ().
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Placement {
    /// On each note's samples before notes are summed; state lives with the tone.
    Voice,
    /// On the instrument's summed buffer, per channel, before panning.
    PostMix,
}
/// An instrument effect: owns its params, runs in a fixed canonical order.
#[derive(Clone, Debug, Serialize)]
pub struct EffectDescriptor {
    pub id: String,
    pub name: String,
    pub placement: Placement,
    /// Canonical position; `Registry::effects` is sorted by it.
    pub order: u16,
    /// Params this effect reads. Owned params are declared in its module;
    /// `shared_params` are owned elsewhere (e.g. `effect`, shared with vibrato).
    pub params: Vec<String>,
    pub shared_params: Vec<String>,
    /// Devices hosting this effect. Missing params are appended to them
    /// (stored, encoded and shown generically, advanced row).
    pub devices: Vec<String>,
    /// When the effect is active; None = always on while hosted.
    pub enabled_when: Option<Cond>,
}
/// A note-modifier stage. References existing params without attaching or moving them.
#[derive(Clone, Debug, Serialize)]
pub struct ModifierDescriptor {
    pub id: String,
    pub name: String,
    pub order: u16,
    pub params: Vec<String>,
    pub devices: Vec<String>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Registry {
    pub mod_targets: Vec<crate::mod_targets::ModTarget>,
    pub modifiers: Vec<ModifierDescriptor>,
    pub params: Vec<ParamDescriptor>,
    pub devices: Vec<DeviceDescriptor>,
    /// Effects in canonical order (per-voice, then post-mix).
    pub effects: Vec<EffectDescriptor>,
    /// Song-level params in the v16 song-param chunk.
    pub song_params: Vec<crate::song::SongParam>,
}
