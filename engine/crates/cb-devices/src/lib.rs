//! MIT. Descriptor registry for model state, serialization and generated panels.
pub mod chip;
pub mod dpcm;
pub mod effects;
pub mod fm;
pub mod mod_targets;
pub mod modifiers;
pub mod noise;
pub mod ricoh_2a03;
mod schema;
pub mod shared;
pub mod song;
pub mod vrc6;
pub use schema::*;
use serde_json::Value;
pub fn registry() -> &'static Registry {
    static REGISTRY: std::sync::OnceLock<Registry> = std::sync::OnceLock::new();
    REGISTRY.get_or_init(build_registry)
}
fn build_registry() -> Registry {
    let mut params = shared::params();
    // Register each device once so its parameters and descriptor stay together.
    macro_rules! devices {
        ($($device:path),* $(,)?) => {{
            $(
                {
                    use $device as device;
                    params.extend(device::params());
                }
            )*
            vec![$({ use $device as device; device::descriptor() }),*]
        }};
    }
    let mut devices = devices![chip, fm, noise, ricoh_2a03::pulse, vrc6];
    params.extend(effects::params());
    params.sort_by_key(|p| p.key);
    let effects = effects::descriptors();
    effects::attach(&effects, &params, &mut devices);
    Registry {
        mod_targets: mod_targets::descriptors(),
        modifiers: modifiers::descriptors(),
        params,
        devices,
        effects,
        song_params: song::descriptors(),
    }
}
/// Test-harness-only fixture. Never registered or included in production song state.
#[cfg(any(test, feature = "test-fixture"))]
pub fn test_fixture() -> ParamDescriptor {
    let mut p = shared::param(
        65535,
        "test-only",
        "Test only",
        "",
        &[],
        0,
        8,
        Value::from(0),
        16,
    );
    p.legacy.field = "testOnly".into();
    p
}
#[cfg(test)]
mod tests;

pub mod config;
#[doc(hidden)]
pub mod legacy_view;
mod sound;
pub mod state;
