// instrument effects. Signal chain per channel:
//   device (instrument) -> note modifiers -> effects
// Note-modifier stages live in `modulators/`; their calls retain the legacy
// evaluation sites. The device loops still apply the per-sample vibrato factor.
//
// Two placements, one fixed canonical order. The single source of the order
// is the effect registry in `cb-devices/src/effects/mod.rs`; `ORDER` below
// mirrors it and `engine_order_matches_descriptors` keeps them in sync.
//
// * Per-voice: runs on each note's samples before notes are summed. Its state
//   lives with the tone. Devices call the effect's inlined step at the point
//   of their sample loop where legacy applied it, so float operation order
//   (and therefore output) stays bit-exact. Stage kinds: `gain` (multiplies
//   the source amplitude; tremolo) and `process` (sample -> sample; filter).
// * Post-mix insert: runs on the instrument's rendered channel buffer, after
//   the device and before panning/bus mixing. State is per channel (on the
//   tone, never reset by notes). No production insert ships yet; the
//   `test-fixture` feature registers a throwaway one to prove the path.
//
// Adding a post-mix effect: one module here implementing `InsertEffect`, one
// line in the `inserts!` list and in `ORDER`, plus its descriptor module in
// cb-devices (params + devices + order). Adding a per-voice effect: one module
// with an inlined step, called from the device loops that host it.
use cb_model::DeviceState;

pub mod filter;
pub mod lfo;
pub mod pitch;
#[cfg(feature = "test-fixture")]
pub mod test_insert;
pub mod tremolo;

/// Canonical effect order (per-voice first, then post-mix inserts).
pub const ORDER: &[&str] = &[
    pitch::SHIFT_ID,
    pitch::DETUNE_ID,
    tremolo::ID,
    filter::ID,
    #[cfg(feature = "test-fixture")]
    test_insert::ID,
];

/// A post-mix insert effect (static dispatch through `inserts!`).
pub trait InsertEffect {
    const ID: &'static str;
    /// Per-instrument parameters, resolved from DeviceState off the audio thread.
    type Params: Copy + Default + core::fmt::Debug;
    /// Per-channel running state.
    type State: Clone + Default + core::fmt::Debug;
    fn params(state: &DeviceState) -> Self::Params;
    fn enabled(p: &Self::Params) -> bool;
    fn process(p: &Self::Params, s: &mut Self::State, buf: &mut [f32]);
}

macro_rules! inserts {
    ($($(#[$m:meta])* $field:ident : $E:ty),* $(,)?) => {
        /// Resolved insert parameters of one instrument, in canonical order.
        #[derive(Clone, Copy, Debug, Default)]
        pub struct InsertParams { $($(#[$m])* pub $field: <$E as InsertEffect>::Params,)* }
        /// Per-channel insert state, in canonical order.
        #[derive(Clone, Debug, Default)]
        pub struct InsertState { $($(#[$m])* pub $field: <$E as InsertEffect>::State,)* }
        impl InsertParams {
            pub fn from_state(state: &DeviceState) -> Self {
                let _ = state;
                Self { $($(#[$m])* $field: <$E>::params(state),)* }
            }
            /// Run the enabled inserts on one channel buffer, in order.
            #[inline]
            pub fn process(&self, s: &mut InsertState, buf: &mut [f32]) {
                let _ = (&s, &buf);
                $($(#[$m])* if <$E>::enabled(&self.$field) { <$E>::process(&self.$field, &mut s.$field, buf); })*
            }
        }
    };
}

// THE post-mix insert list, in canonical order. Empty in production.
inserts! {
    #[cfg(feature = "test-fixture")]
    test_insert: test_insert::TestInsert,
}

/// Insert parameters for every channel/instrument of a song.
pub type InsertTable = Vec<Vec<InsertParams>>;

pub fn insert_table(song: &cb_model::Song) -> InsertTable {
    song.channels
        .iter()
        .map(|c| {
            c.instruments
                .iter()
                .map(|i| InsertParams::from_state(&i.state))
                .collect()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn engine_order_matches_descriptors() {
        let r = cb_devices::registry();
        let ids: Vec<&str> = r.effects.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, super::ORDER);
    }
}
