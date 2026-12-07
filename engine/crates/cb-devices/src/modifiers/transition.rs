// MIT. Metadata for the existing transition stage.
use crate::ModifierDescriptor;
pub(crate) fn descriptor() -> ModifierDescriptor {
    super::modifier(
        "transition",
        "Transition",
        10,
        &["transition"],
        &["chip", "fm", "noise", "2a03_pulse", "vrc6"],
    )
}
