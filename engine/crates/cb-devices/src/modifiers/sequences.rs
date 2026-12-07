// MIT. Metadata for the existing sequences stage.
use crate::ModifierDescriptor;
pub(crate) fn descriptor() -> ModifierDescriptor {
    super::modifier(
        "sequences",
        "Sequences",
        40,
        &["modulators"],
        &["2a03_pulse", "vrc6"],
    )
}
