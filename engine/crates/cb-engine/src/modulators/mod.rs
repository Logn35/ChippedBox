pub mod clock;
pub mod note_arp;
pub mod sequences;

pub(crate) mod chord;
pub(crate) mod transition;
pub(crate) mod vibrato;

/// Logical stage order; calls stay at their legacy evaluation sites.
pub const ORDER: &[&str] = &["transition", "chord", "vibrato", "sequences"];
#[cfg(test)]
mod tests {
    #[test]
    fn modifier_order_matches_descriptors() {
        let r = cb_devices::registry();
        let ids: Vec<&str> = r.modifiers.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, super::ORDER);
        assert!(r.modifiers.windows(2).all(|w| w[0].order < w[1].order));
        for m in &r.modifiers {
            for host in &m.devices {
                let d = r.devices.iter().find(|d| &d.id == host).unwrap();
                for param in &m.params {
                    assert!(d.params.iter().any(|u| &u.param == param));
                }
            }
        }
    }
}
