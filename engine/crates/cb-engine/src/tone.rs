#[derive(Clone, Debug)]
pub struct Tone {
    pub dmc: crate::devices::ricoh_2a03::dpcm::Dmc,
    pub dmc_key: usize,
    pub dmc_gain: f64,
    pub dmc_trigger: bool,
    pub dmc_bend: [f64;2],
    pub rate: crate::rate::Rate,
    pub active: bool,
    /// BeepBox forced continuation: elapsed parts carried from preceding bars.
    pub continuation_parts: i32,
    pub sample: f64,
    pub phases: [f64; 4],
    pub phase_deltas: [f64; 4],
    pub volume_starts: [f64; 4],
    pub volume_deltas: [f64; 4],
    pub phase_delta_scale: f64,
    pub filter: f64,
    pub filter_scale: f64,
    pub vibrato_scale: f64,
    pub harmony_mult: f64,
    pub harmony_volume_mult: f64,
    pub noise_register: i32,
    /// The 2A03 noise LFSR persists per channel across notes (hardware
    /// keeps shifting). Mirror of noise_clock.state; not cleared by `reset`.
    pub noise_lfsr: i32,
    pub noise_clock: crate::devices::ricoh_2a03::noise::NoiseClock,
    pub noise_timer: f64,
    pub noise_period: f64,
    pub noise_tap: i32,
    pub hp_in: [f64; 2],
    pub hp_out: [f64; 2],
    // Clock order: duty, volume, pitch, high pitch. Legacy constructor defaults.
    pub sequences: crate::modulators::sequences::Sequences,
    pub has_mod_release: bool,
    pub runners: [crate::modulators::sequences::Runner; crate::modulators::sequences::SLOTS],
    pub release_age: Option<usize>,
    pub sequence_instrument: usize,
    pub sequence_tick: crate::modulators::clock::TickRate,
    pub sequence_generation: u64,
    // Only note resets preserve triangle phase; transport resets clear it.
    pub triangle_mode: bool,
    pub triangle_halted: bool,
    /// Frozen waveform gain and second oscillator sign while the DAC is halted.
    pub triangle_hold: Option<(f64, f64)>,
    /// Output-chain high-pass decay of a halted triangle's held DC (1 while it plays).
    pub triangle_hold_env: f64,
    /// Slow average of the playing triangle's output and residual tap: the level the bus
    /// high-pass has settled on, which a decaying held DC must approach.
    pub triangle_dc: [f64; 2],
    pub reconstruction: [crate::devices::ricoh_2a03::reconstruction::Step; 2],
    pub pulse_fir_index: usize,
    pub pulse_fir_history: [f64; 15],
    pub pulse_fir_len: usize,
    pub pulse_transient: f64,
    pub pulse_release_remaining: i32,
    /// Frame clock and the quantised 2A03 phase delta it holds.
    pub period_clock: crate::modulators::clock::StepClock,
    pub period_delta: f64,
    pub period_dirty: bool,
    /// 2A03 noise: period index of the note before the arpeggio sequence.
    pub noise_index: i32,
    /// Linear note volume V (0-15) of the current run.
    pub ft_volume: i32,
    /// Last written period high byte (-1 after silence).
    pub period_high: i32,
    /// Pitch (note-editor units) the current note sounds before bends and arpeggio: base of the Fixed arpeggio mode.
    pub note_pitch: f64,
    /// Chord of a monophonic chip device, played as a frame-rate arpeggio.
    pub chord_arp: crate::modulators::note_arp::NoteArp,
    /// This instrument's sweep settings and the voice's divider state.
    pub sweep: crate::devices::ricoh_2a03::sweep::Sweep,
    pub sweep_state: crate::devices::ricoh_2a03::sweep::SweepState,
    /// This instrument's pitch shift and detune settings.
    pub pitch_offset: crate::effects::pitch::PitchOffset,
    pub live_input_serial: i32,
    pub feedback_outputs: [f64; 4],
    pub feedback_mult: f64,
    pub feedback_delta: f64,
    /// Per-channel post-mix insert state (). Not touched by `reset`.
    pub inserts: crate::effects::InsertState,
}
impl Default for Tone {
    fn default() -> Self {
        Self {
            dmc: Default::default(), dmc_key:usize::MAX, dmc_gain:1.0, dmc_trigger:false,dmc_bend:[0.0;2],
            rate: crate::rate::Rate::default(),
            active: false,
            continuation_parts: 0,
            sample: 0.0,
            phases: [0.0; 4],
            phase_deltas: [0.0; 4],
            volume_starts: [0.0; 4],
            volume_deltas: [0.0; 4],
            phase_delta_scale: 0.0,
            filter: 0.0,
            filter_scale: 0.0,
            vibrato_scale: 0.0,
            harmony_mult: 0.0,
            harmony_volume_mult: 1.0,
            noise_register: 1,
            noise_lfsr: if cfg!(feature = "pre-e") { 1 } else { crate::devices::ricoh_2a03::noise::STARTUP_STATE },
            noise_clock: Default::default(),
            noise_timer: 0.0,
            noise_period: 4.0,
            noise_tap: 1,
            hp_in: [0.0; 2],
            hp_out: [0.0; 2],
            sequences: crate::modulators::sequences::Sequences::neutral(false),
            has_mod_release: false,
            runners: [Default::default(); crate::modulators::sequences::SLOTS],
            release_age: None,
            sequence_instrument: 0,
            sequence_tick: Default::default(),
            sequence_generation: 0,
            triangle_mode: false,
            triangle_halted: false,
            triangle_hold: None,
            triangle_hold_env: 1.0,
            triangle_dc: [0.0; 2],
            reconstruction: Default::default(),
            pulse_fir_index: 0,
            pulse_fir_history: [0.0; 15],
            pulse_fir_len: 0,
            pulse_transient: 0.0,
            pulse_release_remaining: 0,
            period_clock: Default::default(),
            period_delta: 0.0,
            period_dirty: true,
            noise_index: 0,
            ft_volume: 15,
            period_high: -1,
            note_pitch: 0.0,
            chord_arp: Default::default(),
            sweep: Default::default(),
            sweep_state: Default::default(),
            pitch_offset: Default::default(),
            live_input_serial: -1,
            feedback_outputs: [0.0; 4],
            feedback_mult: 0.0,
            feedback_delta: 0.0,
            inserts: Default::default(),
        }
    }
}
impl Tone {
    /// A transport start resets the chip, unlike a note trigger (which preserves
    /// free-running noise and triangle state). No history replay or preroll.
    pub fn restart_chip(&mut self) {
        // A note reset intentionally preserves cached clock configuration and
        // other voice state. A chip start must instead match the constructor,
        // including those caches. Fixed-size state: no allocation or replay.
        let rate = self.rate;
        let inserts = std::mem::take(&mut self.inserts);
        *self = Self { rate, inserts, ..Self::default() };
    }

    pub fn reset(&mut self) {
        self.triangle_mode = false;
        self.triangle_halted = false;
        self.triangle_hold = None;
        self.triangle_hold_env = 1.0;
        self.triangle_dc = [0.0; 2];
        self.sample = 0.0;
        self.phases = [0.0; 4];
        self.noise_register = 1;
        self.noise_timer = 0.0;
        self.noise_period = 4.0;
        self.noise_tap = 1;
        self.hp_in = [0.0; 2];
        self.hp_out = [0.0; 2];
        for runner in &mut self.runners {
            runner.reset();
        }
        self.release_age = None;
        self.reconstruction = Default::default();
        self.pulse_fir_index = 0;
        self.pulse_fir_len = 0;
        self.pulse_transient = 0.0;
        self.pulse_release_remaining = 0;
        self.period_clock.reset();
        self.chord_arp.retrigger();
        self.period_dirty = true;
        self.period_high = -1;
        self.live_input_serial = -1;
        self.feedback_outputs = [0.0; 4];
    }
}
