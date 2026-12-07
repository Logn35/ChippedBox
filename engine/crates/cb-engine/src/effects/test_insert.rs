// Throwaway post-mix insert proving the insert path. Feature `test-fixture`
// only; never in production. Scales the channel buffer by 1 + gain/8 and
// counts processed frames in its per-channel state.
use super::InsertEffect;
use cb_model::{DeviceState, ParamValue};

pub const ID: &str = "test_insert";

pub struct TestInsert;
#[derive(Clone, Copy, Debug, Default)]
pub struct Params {
    pub gain: i32,
}
#[derive(Clone, Debug, Default)]
pub struct State {
    pub frames: u64,
}
impl InsertEffect for TestInsert {
    const ID: &'static str = ID;
    type Params = Params;
    type State = State;
    fn params(state: &DeviceState) -> Params {
        Params {
            gain: match state.get("test_insert_gain") {
                Some(ParamValue::Int(v)) => *v,
                _ => 0,
            },
        }
    }
    fn enabled(p: &Params) -> bool {
        p.gain != 0
    }
    fn process(p: &Params, s: &mut State, buf: &mut [f32]) {
        let g = 1.0 + p.gain as f64 / 8.0;
        for x in buf.iter_mut() {
            *x = (*x as f64 * g) as f32;
        }
        s.frames += buf.len() as u64;
    }
}
