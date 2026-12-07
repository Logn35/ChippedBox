// MIT. Canonical note-modifier order. Params remain with their existing owners.
use crate::ModifierDescriptor;
pub mod chord;
pub mod sequences;
pub mod transition;
pub mod vibrato;
pub(crate) fn descriptors() -> Vec<ModifierDescriptor> {
    let mut stages = vec![
        transition::descriptor(),
        chord::descriptor(),
        vibrato::descriptor(),
        sequences::descriptor(),
    ];
    stages.sort_by_key(|m| m.order);
    stages
}
pub(crate) fn modifier(
    id: &str,
    name: &str,
    order: u16,
    params: &[&str],
    devices: &[&str],
) -> ModifierDescriptor {
    ModifierDescriptor {
        id: id.into(),
        name: name.into(),
        order,
        params: params.iter().map(|s| s.to_string()).collect(),
        devices: devices.iter().map(|s| s.to_string()).collect(),
    }
}
