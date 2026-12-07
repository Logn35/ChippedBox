// MIT. Metadata for the existing chord stage.
use crate::ModifierDescriptor;
pub(crate) fn descriptor() -> ModifierDescriptor {
    super::modifier(
        "chord",
        "Chord",
        20,
        &["chorus"],
        &["chip", "2a03_pulse", "vrc6"],
    )
}
