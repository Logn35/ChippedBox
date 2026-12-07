// MIT. Legacy chord selection and harmony stage.
use crate::{jsmath::pow, tables, tone::Tone};
use cb_model::{config as c, legacy::Instrument};
#[inline(always)]
pub(crate) fn apply(
    t: &mut Tone,
    ins: &Instrument,
    pitches: &[i32],
    arp: i32,
    damping: f64,
) -> f64 {
    let mut pitch = pitches[0] as f64;
    if c::chorus_harmonizes[ins.chorus as usize] {
        let off = match pitches.len() {
            2 => pitches[1] - pitches[0],
            3 => pitches[(arp >> 1) as usize + 1] - pitches[0],
            4 => pitches[if arp == 3 { 2 } else { arp as usize + 1 }] - pitches[0],
            _ => 0,
        } as f64;
        if (-84.0..=84.0).contains(&off) {
            let i = (off + 84.0) as usize;
            t.harmony_mult = tables::harmony(i);
            t.harmony_volume_mult = if damping == 24.0 {
                tables::harmony_vol_24(i)
            } else if damping == 60.0 {
                tables::harmony_vol_60(i)
            } else {
                tables::harmony_vol_48(i)
            };
        } else {
            t.harmony_mult = pow(2.0, off / 12.0);
            t.harmony_volume_mult = pow(2.0, -off / damping);
        }
    } else {
        pitch = pitches[match pitches.len() {
            2 => (arp >> 1) as usize,
            3 => {
                if arp == 3 {
                    1
                } else {
                    arp as usize
                }
            }
            4 => arp as usize,
            _ => 0,
        }] as f64;
    }
    pitch
}
