// MIT. Metadata for the existing vibrato stage.
use crate::ModifierDescriptor;
pub(crate) fn descriptor() -> ModifierDescriptor {
    super::modifier(
        "vibrato",
        "Vibrato",
        30,
        &["effect"],
        &["chip", "fm", "2a03_pulse", "vrc6"],
    )
}
