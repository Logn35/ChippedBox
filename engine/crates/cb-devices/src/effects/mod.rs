// MIT. Instrument effects (): the signal chain is
//   device (instrument) -> note modifiers -> effects,
// and effects run in ONE fixed canonical order, given by `descriptors()`
// below (BeepBox style: each effect toggles on/off, no user reordering yet;
// `order` keeps a reorderable chain possible later).
//
// Adding an effect = one module here declaring its params + descriptor, one
// line in `descriptors()`/`params()`, and its DSP in cb-engine `effects/`.
// `attach` appends any of its params a hosting device lacks (stored in
// DeviceState, encoded by the generic v16 codec, shown by the generated panel
// as advanced rows), so no model/codec/panel code is needed.
use crate::*;

pub mod filter;
#[cfg(feature = "test-fixture")]
pub mod test_insert;
pub mod tremolo;

/// Params owned by effects.
pub(crate) fn params() -> Vec<ParamDescriptor> {
    #[allow(unused_mut)]
    let mut p = filter::params();
    #[cfg(feature = "test-fixture")]
    p.extend(test_insert::params());
    p
}

/// THE canonical effect order.
pub(crate) fn descriptors() -> Vec<EffectDescriptor> {
    let mut e = vec![tremolo::descriptor(), filter::descriptor()];
    #[cfg(feature = "test-fixture")]
    e.push(test_insert::descriptor());
    e.sort_by_key(|e| (e.placement == Placement::PostMix, e.order));
    e
}

pub(crate) fn effect(
    id: &str,
    name: &str,
    placement: Placement,
    order: u16,
    params: &[&str],
    devices: &[&str],
) -> EffectDescriptor {
    EffectDescriptor {
        id: id.into(),
        name: name.into(),
        placement,
        order,
        params: params.iter().map(|s| s.to_string()).collect(),
        shared_params: vec![],
        devices: devices.iter().map(|s| s.to_string()).collect(),
        enabled_when: None,
    }
}

/// Make every hosting device use the effect's params. Existing uses keep
/// their position (and therefore v16/legacy layout and panel rows).
pub(crate) fn attach(
    effects: &[EffectDescriptor],
    params: &[ParamDescriptor],
    devices: &mut [DeviceDescriptor],
) {
    for e in effects {
        for id in e.params.iter().chain(&e.shared_params) {
            assert!(params.iter().any(|p| &p.id == id), "effect param {id}");
        }
        for host in &e.devices {
            let d = devices
                .iter_mut()
                .find(|d| &d.id == host)
                .unwrap_or_else(|| panic!("effect {} host {host}", e.id));
            for id in e.params.iter().chain(&e.shared_params) {
                if d.params.iter().any(|u| &u.param == id) {
                    continue;
                }
                d.params.push(DeviceUse {
                    param: id.clone(),
                    default: None,
                    min: None,
                    max: None,
                    labels: None,
                    visible_when: None,
                    inert: false,
                });
                d.rows.push(shared::row(id));
            }
        }
    }
}
