// MIT. Legacy transition stage; arithmetic and call position are preserved.
use cb_model::{legacy::Instrument, Note};
/// Index of "continue": a note that starts where the previous one ends sounds on from it
/// (no attack; elapsed time carries over). Otherwise it behaves like "seamless".
pub(crate) const CONTINUE: i32 = 5;
#[inline(always)]
pub(crate) fn apply(
    ins: &Instrument,
    note: &Note,
    prev: Option<&Note>,
    tick: f64,
    reset: &mut bool,
    tvs: &mut f64,
    its: &mut f64,
    dts: &mut f64,
    // Slides run between the lowest pitches (the base of a chip chord arpeggio).
    from_lowest: bool,
) {
    let root = |n: &Note| if from_lowest { n.pitches.iter().copied().min().unwrap_or(0) } else { n.pitches[0] };
    if tick == (note.start * 4) as f64 {
        match ins.transition {
            0 | CONTINUE => *reset = false,
            2 => *tvs = 0.0,
            3 | 4 => {
                if let Some(p) = prev {
                    if p.pins.last().unwrap().volume == 0 || note.pins[0].volume == 0 {
                        *tvs = 0.0;
                    } else {
                        *its = (root(p) + p.pins.last().unwrap().interval - root(note))
                            as f64;
                        if ins.transition == 3 {
                            *its *= 0.5;
                            *dts = p.pins.last().unwrap().time as f64 * 0.5;
                        }
                        *reset = false;
                    }
                } else {
                    *tvs = 0.0;
                }
            }
            _ => {}
        }
    }
}
