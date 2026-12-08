// Config tables from legacy synth.ts:64-458. Numeric audio tables retain JS f64 precision.
// scaleNames
#[allow(non_upper_case_globals)]
pub const scale_names: &'static [&'static str] = &[
    "easy :)",
    "easy :(",
    "island :)",
    "island :(",
    "blues :)",
    "blues :(",
    "normal :)",
    "normal :(",
    "dbl harmonic :)",
    "dbl harmonic :(",
    "enigma",
    "expert",
];
// scaleFlags
#[allow(non_upper_case_globals)]
pub const scale_flags: &'static [&'static [bool]] = &[
    &[
        true, false, true, false, true, false, false, true, false, true, false, false,
    ],
    &[
        true, false, false, true, false, true, false, true, false, false, true, false,
    ],
    &[
        true, false, false, false, true, true, false, true, false, false, false, true,
    ],
    &[
        true, true, false, true, false, false, false, true, true, false, false, false,
    ],
    &[
        true, false, true, true, true, false, false, true, false, true, false, false,
    ],
    &[
        true, false, false, true, false, true, true, true, false, false, true, false,
    ],
    &[
        true, false, true, false, true, true, false, true, false, true, false, true,
    ],
    &[
        true, false, true, true, false, true, false, true, true, false, true, false,
    ],
    &[
        true, true, false, false, true, true, false, true, true, false, false, true,
    ],
    &[
        true, false, true, true, false, false, true, true, true, false, false, true,
    ],
    &[
        true, false, true, false, true, false, true, false, true, false, true, false,
    ],
    &[
        true, true, true, true, true, true, true, true, true, true, true, true,
    ],
];
// pianoScaleFlags
#[allow(non_upper_case_globals)]
pub const piano_scale_flags: &'static [bool] = &[
    true, false, true, false, true, true, false, true, false, true, false, true,
];
// blackKeyNameParents
#[allow(non_upper_case_globals)]
pub const black_key_name_parents: &'static [f64] = &[
    -1.0, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0, -1.0, 1.0, -1.0, 1.0, -1.0,
];
// keyNames
#[allow(non_upper_case_globals)]
pub const key_names: &'static [&'static str] = &[
    "B", "A♯", "A", "G♯", "G", "F♯", "F", "E", "D♯", "D", "C♯", "C",
];
// keyTransposes
#[allow(non_upper_case_globals)]
pub const key_transposes: &'static [f64] = &[
    23.0, 22.0, 21.0, 20.0, 19.0, 18.0, 17.0, 16.0, 15.0, 14.0, 13.0, 12.0,
];
// tempoSteps
#[allow(non_upper_case_globals)]
pub const tempo_steps: f64 = 15.0;
// reverbRange
#[allow(non_upper_case_globals)]
pub const reverb_range: f64 = 4.0;
// beatsPerBarMin
#[allow(non_upper_case_globals)]
pub const beats_per_bar_min: f64 = 3.0;
// beatsPerBarMax
#[allow(non_upper_case_globals)]
pub const beats_per_bar_max: f64 = 16.0;
// barCountMin
#[allow(non_upper_case_globals)]
pub const bar_count_min: f64 = 1.0;
// barCountMax
#[allow(non_upper_case_globals)]
pub const bar_count_max: f64 = 128.0;
// patternsPerChannelMin
#[allow(non_upper_case_globals)]
pub const patterns_per_channel_min: f64 = 1.0;
// patternsPerChannelMax
#[allow(non_upper_case_globals)]
pub const patterns_per_channel_max: f64 = 64.0;
// instrumentsPerChannelMin
#[allow(non_upper_case_globals)]
pub const instruments_per_channel_min: f64 = 1.0;
// instrumentsPerChannelMax
#[allow(non_upper_case_globals)]
pub const instruments_per_channel_max: f64 = 10.0;
// partNames
#[allow(non_upper_case_globals)]
pub const part_names: &'static [&'static str] = &["÷3 (triplets)", "÷4 (standard)", "÷6", "÷8"];
// partCounts
#[allow(non_upper_case_globals)]
pub const part_counts: &'static [f64] = &[3.0, 4.0, 6.0, 8.0, 12.0, 24.0];
// waveNames
#[allow(non_upper_case_globals)]
pub const wave_names: &'static [&'static str] = &[
    "triangle",
    "square",
    "pulse wide",
    "pulse narrow",
    "sawtooth",
    "double saw",
    "double pulse",
    "spiky",
    "plateau",
];
// waveVolumes
#[allow(non_upper_case_globals)]
pub const wave_volumes: &'static [f64] = &[1.0, 0.5, 0.5, 0.5, 0.65, 0.5, 0.4, 0.4, 0.94];
// nesTriangleWave32
#[allow(non_upper_case_globals)]
pub const nes_triangle_wave32: &'static [f64] = &[
    1.0,
    0.8666666666666667,
    0.7333333333333334,
    0.6000000000000001,
    0.46666666666666656,
    0.33333333333333326,
    0.19999999999999996,
    0.06666666666666665,
    -0.06666666666666665,
    -0.19999999999999996,
    -0.33333333333333337,
    -0.4666666666666667,
    -0.6,
    -0.7333333333333334,
    -0.8666666666666667,
    -1.0,
    -1.0,
    -0.8666666666666667,
    -0.7333333333333334,
    -0.6,
    -0.4666666666666667,
    -0.33333333333333337,
    -0.19999999999999996,
    -0.06666666666666665,
    0.06666666666666665,
    0.19999999999999996,
    0.33333333333333326,
    0.46666666666666656,
    0.6000000000000001,
    0.7333333333333334,
    0.8666666666666667,
    1.0,
];
// noiseTypeNames
#[allow(non_upper_case_globals)]
pub const noise_type_names: &'static [&'static str] = &["basic noise", "2A03 noise"];
// noiseModeNames
#[allow(non_upper_case_globals)]
pub const noise_mode_names: &'static [&'static str] = &["short", "long"];
// drumNames
#[allow(non_upper_case_globals)]
pub const drum_names: &'static [&'static str] = &["retro", "white", "clang", "buzz", "hollow"];
// drumVolumes
#[allow(non_upper_case_globals)]
pub const drum_volumes: &'static [f64] = &[0.25, 1.0, 0.4, 0.3, 1.5];
// drumBasePitches
#[allow(non_upper_case_globals)]
pub const drum_base_pitches: &'static [f64] = &[69.0, 69.0, 69.0, 69.0, 96.0];
// drumPitchFilterMult
#[allow(non_upper_case_globals)]
pub const drum_pitch_filter_mult: &'static [f64] = &[100.0, 8.0, 100.0, 100.0, 1.0];
// drumWaveIsSoft
#[allow(non_upper_case_globals)]
pub const drum_wave_is_soft: &'static [bool] = &[false, true, false, false, true];
// filterNames
#[allow(non_upper_case_globals)]
pub const filter_names: &'static [&'static str] = &[
    "none",
    "bright",
    "medium",
    "soft",
    "decay bright",
    "decay medium",
    "decay soft",
];
// filterBases
#[allow(non_upper_case_globals)]
pub const filter_bases: &'static [f64] = &[0.0, 2.0, 3.5, 5.0, 1.0, 2.5, 4.0];
// filterDecays
#[allow(non_upper_case_globals)]
pub const filter_decays: &'static [f64] = &[0.0, 0.0, 0.0, 0.0, 10.0, 7.0, 4.0];
// filterVolumes
#[allow(non_upper_case_globals)]
pub const filter_volumes: &'static [f64] = &[0.2, 0.4, 0.7, 1.0, 0.5, 0.75, 1.0];
// transitionNames
#[allow(non_upper_case_globals)]
pub const transition_names: &'static [&'static str] =
    &["seamless", "sudden", "smooth", "slide", "portamento", "continue"];
// effectNames
#[allow(non_upper_case_globals)]
pub const effect_names: &'static [&'static str] = &[
    "none",
    "vibrato light",
    "vibrato delayed",
    "vibrato heavy",
    "tremolo light",
    "tremolo heavy",
];
// effectVibratos
#[allow(non_upper_case_globals)]
pub const effect_vibratos: &'static [f64] = &[0.0, 0.15, 0.3, 0.45, 0.0, 0.0];
// effectTremolos
#[allow(non_upper_case_globals)]
pub const effect_tremolos: &'static [f64] = &[0.0, 0.0, 0.0, 0.0, 0.25, 0.5];
// effectVibratoDelays
#[allow(non_upper_case_globals)]
pub const effect_vibrato_delays: &'static [f64] = &[0.0, 0.0, 3.0, 0.0, 0.0, 0.0];
// chorusNames
#[allow(non_upper_case_globals)]
pub const chorus_names: &'static [&'static str] = &[
    "union",
    "shimmer",
    "hum",
    "honky tonk",
    "dissonant",
    "fifths",
    "octaves",
    "bowed",
    "custom harmony",
    "none",
];
// chorusIntervals
#[allow(non_upper_case_globals)]
pub const chorus_intervals: &'static [f64] = &[0.0, 0.02, 0.05, 0.1, 0.25, 3.5, 6.0, 0.02, 0.05, 0.0];
// chorusOffsets
#[allow(non_upper_case_globals)]
pub const chorus_offsets: &'static [f64] = &[0.0, 0.0, 0.0, 0.0, 0.0, 3.5, 6.0, 0.0, 0.0, 0.0];
// chorusVolumes
#[allow(non_upper_case_globals)]
pub const chorus_volumes: &'static [f64] = &[0.7, 0.8, 1.0, 1.0, 0.9, 0.9, 0.8, 1.0, 1.0, 1.4];
// chorusSigns
#[allow(non_upper_case_globals)]
pub const chorus_signs: &'static [f64] = &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0, 1.0, 0.0];
// chorusHarmonizes
#[allow(non_upper_case_globals)]
pub const chorus_harmonizes: &'static [bool] =
    &[false, false, false, false, false, false, false, false, true, false];
// volumeNames
#[allow(non_upper_case_globals)]
pub const volume_names: &'static [&'static str] =
    &["loudest", "loud", "medium", "quiet", "quietest", "mute"];
// volumeValues
#[allow(non_upper_case_globals)]
pub const volume_values: &'static [f64] = &[0.0, 0.5, 1.0, 1.5, 2.0, -1.0];
// panMax
#[allow(non_upper_case_globals)]
pub const pan_max: f64 = 8.0;
// panCenter
#[allow(non_upper_case_globals)]
pub const pan_center: f64 = 4.0;
// drumVolumeMult
#[allow(non_upper_case_globals)]
pub const drum_volume_mult: f64 = 0.19;
// operatorCount
#[allow(non_upper_case_globals)]
pub const operator_count: f64 = 4.0;
// operatorAlgorithmNames
#[allow(non_upper_case_globals)]
pub const operator_algorithm_names: &'static [&'static str] = &[
    "1←(2 3 4)",
    "1←(2 3←4)",
    "1←2←(3 4)",
    "1←(2 3)←4",
    "1←2←3←4",
    "1←3 2←4",
    "1 2←(3 4)",
    "1 2←3←4",
    "(1 2)←3←4",
    "(1 2)←(3 4)",
    "1 2 3←4",
    "(1 2 3)←4",
    "1 2 3 4",
];
// midiAlgorithmNames
#[allow(non_upper_case_globals)]
pub const midi_algorithm_names: &'static [&'static str] = &[
    "1<(2 3 4)",
    "1<(2 3<4)",
    "1<2<(3 4)",
    "1<(2 3)<4",
    "1<2<3<4",
    "1<3 2<4",
    "1 2<(3 4)",
    "1 2<3<4",
    "(1 2)<3<4",
    "(1 2)<(3 4)",
    "1 2 3<4",
    "(1 2 3)<4",
    "1 2 3 4",
];
// operatorModulatedBy
#[allow(non_upper_case_globals)]
pub const operator_modulated_by: &'static [&'static [&'static [f64]]] = &[
    &[&[2.0, 3.0, 4.0], &[], &[], &[]],
    &[&[2.0, 3.0], &[], &[4.0], &[]],
    &[&[2.0], &[3.0, 4.0], &[], &[]],
    &[&[2.0, 3.0], &[4.0], &[4.0], &[]],
    &[&[2.0], &[3.0], &[4.0], &[]],
    &[&[3.0], &[4.0], &[], &[]],
    &[&[], &[3.0, 4.0], &[], &[]],
    &[&[], &[3.0], &[4.0], &[]],
    &[&[3.0], &[3.0], &[4.0], &[]],
    &[&[3.0, 4.0], &[3.0, 4.0], &[], &[]],
    &[&[], &[], &[4.0], &[]],
    &[&[4.0], &[4.0], &[4.0], &[]],
    &[&[], &[], &[], &[]],
];
// operatorAssociatedCarrier
#[allow(non_upper_case_globals)]
pub const operator_associated_carrier: &'static [&'static [f64]] = &[
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 1.0, 1.0, 1.0],
    &[1.0, 2.0, 1.0, 2.0],
    &[1.0, 2.0, 2.0, 2.0],
    &[1.0, 2.0, 2.0, 2.0],
    &[1.0, 2.0, 2.0, 2.0],
    &[1.0, 2.0, 2.0, 2.0],
    &[1.0, 2.0, 3.0, 3.0],
    &[1.0, 2.0, 3.0, 3.0],
    &[1.0, 2.0, 3.0, 4.0],
];
// operatorCarrierCounts
#[allow(non_upper_case_globals)]
pub const operator_carrier_counts: &'static [f64] = &[
    1.0, 1.0, 1.0, 1.0, 1.0, 2.0, 2.0, 2.0, 2.0, 2.0, 3.0, 3.0, 4.0,
];
// operatorCarrierChorus
#[allow(non_upper_case_globals)]
pub const operator_carrier_chorus: &'static [f64] = &[0.0, 0.04, -0.073, 0.091];
// operatorAmplitudeMax
#[allow(non_upper_case_globals)]
pub const operator_amplitude_max: f64 = 15.0;
// operatorFrequencyNames
#[allow(non_upper_case_globals)]
pub const operator_frequency_names: &'static [&'static str] = &[
    "1×", "~1×", "2×", "~2×", "3×", "4×", "5×", "6×", "7×", "8×", "9×", "11×", "13×", "16×", "20×",
];
// midiFrequencyNames
#[allow(non_upper_case_globals)]
pub const midi_frequency_names: &'static [&'static str] = &[
    "1x", "~1x", "2x", "~2x", "3x", "4x", "5x", "6x", "7x", "8x", "9x", "11x", "13x", "16x", "20x",
];
// operatorFrequencies
#[allow(non_upper_case_globals)]
pub const operator_frequencies: &'static [f64] = &[
    1.0, 1.0, 2.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 11.0, 13.0, 16.0, 20.0,
];
// operatorHzOffsets
#[allow(non_upper_case_globals)]
pub const operator_hz_offsets: &'static [f64] = &[
    0.0, 1.5, 0.0, -1.3, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
];
// operatorAmplitudeSigns
#[allow(non_upper_case_globals)]
pub const operator_amplitude_signs: &'static [f64] = &[
    1.0, -1.0, 1.0, -1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
];
// operatorEnvelopeNames
#[allow(non_upper_case_globals)]
pub const operator_envelope_names: &'static [&'static str] = &[
    "custom", "steady", "punch", "flare 1", "flare 2", "flare 3", "pluck 1", "pluck 2", "pluck 3",
    "swell 1", "swell 2", "swell 3", "tremolo1", "tremolo2", "tremolo3",
];
// operatorEnvelopeType
#[allow(non_upper_case_globals)]
pub const operator_envelope_type: &'static [f64] = &[
    0.0, 1.0, 2.0, 3.0, 3.0, 3.0, 4.0, 4.0, 4.0, 4.0, 4.0, 4.0, 5.0, 5.0, 5.0,
];
// operatorEnvelopeSpeed
#[allow(non_upper_case_globals)]
pub const operator_envelope_speed: &'static [f64] = &[
    0.0, 0.0, 0.0, 32.0, 8.0, 2.0, 32.0, 8.0, 2.0, 32.0, 8.0, 2.0, 4.0, 2.0, 1.0,
];
// operatorEnvelopeInverted
#[allow(non_upper_case_globals)]
pub const operator_envelope_inverted: &'static [bool] = &[
    false, false, false, false, false, false, false, false, false, true, true, true, false, false,
    false,
];
// operatorFeedbackNames
#[allow(non_upper_case_globals)]
pub const operator_feedback_names: &'static [&'static str] = &[
    "1⟲",
    "2⟲",
    "3⟲",
    "4⟲",
    "1⟲ 2⟲",
    "3⟲ 4⟲",
    "1⟲ 2⟲ 3⟲",
    "2⟲ 3⟲ 4⟲",
    "1⟲ 2⟲ 3⟲ 4⟲",
    "1→2",
    "1→3",
    "1→4",
    "2→3",
    "2→4",
    "3→4",
    "1→3 2→4",
    "1→4 2→3",
    "1→2→3→4",
];
// midiFeedbackNames
#[allow(non_upper_case_globals)]
pub const midi_feedback_names: &'static [&'static str] = &[
    "1", "2", "3", "4", "1 2", "3 4", "1 2 3", "2 3 4", "1 2 3 4", "1>2", "1>3", "1>4", "2>3",
    "2>4", "3>4", "1>3 2>4", "1>4 2>3", "1>2>3>4",
];
// operatorFeedbackIndices
#[allow(non_upper_case_globals)]
pub const operator_feedback_indices: &'static [&'static [&'static [f64]]] = &[
    &[&[1.0], &[], &[], &[]],
    &[&[], &[2.0], &[], &[]],
    &[&[], &[], &[3.0], &[]],
    &[&[], &[], &[], &[4.0]],
    &[&[1.0], &[2.0], &[], &[]],
    &[&[], &[], &[3.0], &[4.0]],
    &[&[1.0], &[2.0], &[3.0], &[]],
    &[&[], &[2.0], &[3.0], &[4.0]],
    &[&[1.0], &[2.0], &[3.0], &[4.0]],
    &[&[], &[1.0], &[], &[]],
    &[&[], &[], &[1.0], &[]],
    &[&[], &[], &[], &[1.0]],
    &[&[], &[], &[2.0], &[]],
    &[&[], &[], &[], &[2.0]],
    &[&[], &[], &[], &[3.0]],
    &[&[], &[], &[1.0], &[2.0]],
    &[&[], &[], &[2.0], &[1.0]],
    &[&[], &[1.0], &[2.0], &[3.0]],
];
// pitchChannelTypeNames
#[allow(non_upper_case_globals)]
pub const pitch_channel_type_names: &'static [&'static str] =
    &["chip", "2A03", "VRC6", "FM (expert)"];
// pitchChannelTypeValues
#[allow(non_upper_case_globals)]
pub const pitch_channel_type_values: &'static [f64] = &[0.0, 3.0, 4.0, 1.0];
// instrumentTypeNames
#[allow(non_upper_case_globals)]
pub const instrument_type_names: &'static [&'static str] =
    &["chip", "FM", "noise", "pulse", "vrc6"];
// pitchChannelColorsDim
#[allow(non_upper_case_globals)]
pub const pitch_channel_colors_dim: &'static [&'static str] = &[
    "#0099a1", "#a1a100", "#c75000", "#00a100", "#d020d0", "#7777b0", "#2b5fd0", "#00995f",
    "#b08a00", "#b25915", "#a1005f", "#7a3fb0",
];
// pitchChannelColorsBright
#[allow(non_upper_case_globals)]
pub const pitch_channel_colors_bright: &'static [&'static str] = &[
    "#25f3ff", "#ffff25", "#ff9752", "#50ff50", "#ff90ff", "#a0a0ff", "#5c8cff", "#00ff9f",
    "#ffbf00", "#ff7f2a", "#ff3fb8", "#c26afc",
];
// pitchNoteColorsDim
#[allow(non_upper_case_globals)]
pub const pitch_note_colors_dim: &'static [&'static str] = &[
    "#00bdc7", "#c7c700", "#ff771c", "#00c700", "#e040e0", "#8888d0", "#3b6fe0", "#00c77a",
    "#d6a300", "#d86a20", "#d0107f", "#9b55d6",
];
// pitchNoteColorsBright
#[allow(non_upper_case_globals)]
pub const pitch_note_colors_bright: &'static [&'static str] = &[
    "#92f9ff", "#ffff92", "#ffcdab", "#a0ffa0", "#ffc0ff", "#d0d0ff", "#a8c2ff", "#a0ffd8",
    "#ffe08a", "#ffc090", "#ff99d6", "#e2bfff",
];
// drumChannelColorsDim
#[allow(non_upper_case_globals)]
pub const drum_channel_colors_dim: &'static [&'static str] =
    &["#6f6f6f", "#996633", "#991010", "#5869bd"];
// drumChannelColorsBright
#[allow(non_upper_case_globals)]
pub const drum_channel_colors_bright: &'static [&'static str] =
    &["#aaaaaa", "#ddaa77", "#ff4040", "#8f9dff"];
// drumNoteColorsDim
#[allow(non_upper_case_globals)]
pub const drum_note_colors_dim: &'static [&'static str] =
    &["#aaaaaa", "#cc9966", "#cc3333", "#7080d0"];
// drumNoteColorsBright
#[allow(non_upper_case_globals)]
pub const drum_note_colors_bright: &'static [&'static str] =
    &["#eeeeee", "#f0d0bb", "#ff9a9a", "#c4cbff"];
// midiPitchChannelNames
#[allow(non_upper_case_globals)]
pub const midi_pitch_channel_names: &'static [&'static str] = &[
    "cyan channel",
    "yellow channel",
    "orange channel",
    "green channel",
    "purple channel",
    "blue channel",
    "royal blue channel",
    "mint channel",
    "amber channel",
    "rust channel",
    "magenta channel",
    "violet channel",
];
// midiDrumChannelNames
#[allow(non_upper_case_globals)]
pub const midi_drum_channel_names: &'static [&'static str] = &[
    "gray channel",
    "brown channel",
    "red channel",
    "periwinkle channel",
];
// midiSustainInstruments
#[allow(non_upper_case_globals)]
pub const midi_sustain_instruments: &'static [f64] =
    &[71.0, 80.0, 70.0, 68.0, 81.0, 81.0, 81.0, 81.0, 74.0];
// midiDecayInstruments
#[allow(non_upper_case_globals)]
pub const midi_decay_instruments: &'static [f64] =
    &[46.0, 46.0, 6.0, 24.0, 25.0, 25.0, 106.0, 106.0, 33.0];
// drumInterval
#[allow(non_upper_case_globals)]
pub const drum_interval: f64 = 6.0;
// drumCount
#[allow(non_upper_case_globals)]
pub const drum_count: f64 = 16.0;
// pitchCount
#[allow(non_upper_case_globals)]
pub const pitch_count: f64 = 37.0;
// maxPitch
#[allow(non_upper_case_globals)]
pub const max_pitch: f64 = 84.0;
// pitchOctaves
#[allow(non_upper_case_globals)]
pub const pitch_octaves: f64 = 7.0;
// pitchChannelCountMin
#[allow(non_upper_case_globals)]
pub const pitch_channel_count_min: f64 = 1.0;
// pitchChannelCountMax
#[allow(non_upper_case_globals)]
pub const pitch_channel_count_max: f64 = 12.0;
// drumChannelCountMin
#[allow(non_upper_case_globals)]
pub const drum_channel_count_min: f64 = 0.0;
// drumChannelCountMax
#[allow(non_upper_case_globals)]
pub const drum_channel_count_max: f64 = 4.0;
// waves
#[allow(non_upper_case_globals)]
pub const waves: &'static [&'static [f64]] = &[
    &[
        0.06666666666666671,
        0.20000000000000004,
        0.33333333333333337,
        0.46666666666666673,
        0.6,
        0.7333333333333333,
        0.8666666666666667,
        1.0,
        1.0,
        0.8666666666666667,
        0.7333333333333333,
        0.6,
        0.46666666666666673,
        0.33333333333333337,
        0.20000000000000004,
        0.06666666666666671,
        -0.06666666666666662,
        -0.19999999999999998,
        -0.33333333333333326,
        -0.4666666666666666,
        -0.6,
        -0.7333333333333333,
        -0.8666666666666667,
        -1.0,
        -1.0,
        -0.8666666666666667,
        -0.7333333333333333,
        -0.6,
        -0.4666666666666666,
        -0.33333333333333326,
        -0.19999999999999998,
        -0.06666666666666662,
    ],
    &[1.0, -1.0],
    &[1.5, -0.5, -0.5, -0.5],
    &[1.75, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25, -0.25],
    &[
        0.03225806451612905,
        0.09677419354838712,
        0.16129032258064518,
        0.22580645161290325,
        0.2903225806451613,
        0.3548387096774194,
        0.41935483870967744,
        0.4838709677419355,
        0.5483870967741935,
        0.6129032258064516,
        0.6774193548387096,
        0.7419354838709677,
        0.8064516129032258,
        0.8709677419354839,
        0.9354838709677419,
        1.0,
        -1.0,
        -0.9354838709677419,
        -0.8709677419354839,
        -0.8064516129032258,
        -0.7419354838709677,
        -0.6774193548387096,
        -0.6129032258064516,
        -0.5483870967741935,
        -0.4838709677419355,
        -0.41935483870967744,
        -0.3548387096774194,
        -0.2903225806451613,
        -0.2258064516129032,
        -0.16129032258064513,
        -0.09677419354838707,
        -0.03225806451612901,
    ],
    &[
        0.06250000000000001,
        -0.1375,
        -0.3375,
        -0.5375,
        -0.7375,
        -0.9375,
        1.0625,
        -0.7375,
        -0.5375,
        -0.3375,
        -0.1375,
        1.0625,
        0.8625,
        0.6625,
        0.4625,
        0.2625,
    ],
    &[
        0.875, 0.875, 0.875, 0.875, 0.875, -1.125, -1.125, -1.125, 0.875, 0.875, 0.875, 0.875,
        -1.125, -1.125, -1.125, -1.125,
    ],
    &[
        0.8333333333333334,
        -1.1666666666666667,
        0.8333333333333334,
        -1.1666666666666667,
        0.8333333333333334,
        -0.16666666666666666,
    ],
    &[
        -0.062499999999999986,
        0.1375,
        0.3375,
        0.4375,
        0.5375,
        0.6375,
        0.7375,
        0.7875,
        0.8375,
        0.8875,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.9375,
        0.8875,
        0.8375,
        0.7875,
        0.7375,
        0.6375,
        0.5375,
        0.4375,
        0.3375,
        0.1375,
        -0.062499999999999986,
        -0.2625,
        -0.4625,
        -0.5625,
        -0.6625,
        -0.7625,
        -0.8625,
        -0.9125,
        -0.9625,
        -1.0125,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0625,
        -1.0125,
        -0.9625,
        -0.9125,
        -0.8625,
        -0.7625,
        -0.6625,
        -0.5625,
        -0.4625,
        -0.2625,
    ],
];
// pulseWidthRange
#[allow(non_upper_case_globals)]
pub const pulse_width_range: f64 = 4.0;
// vrc6PulseWidthRange
#[allow(non_upper_case_globals)]
pub const vrc6_pulse_width_range: f64 = 8.0;
// pulseVolumeRange
#[allow(non_upper_case_globals)]
pub const pulse_volume_range: f64 = 16.0;
// pulseVolumeMax
#[allow(non_upper_case_globals)]
pub const pulse_volume_max: f64 = 15.0;
// pulsePitchRange
#[allow(non_upper_case_globals)]
pub const pulse_pitch_range: f64 = 17.0;
// pulsePitchCenter
#[allow(non_upper_case_globals)]
pub const pulse_pitch_center: f64 = 8.0;
// pulseHiPitchRange
#[allow(non_upper_case_globals)]
pub const pulse_hi_pitch_range: f64 = 25.0;
// pulseHiPitchCenter
#[allow(non_upper_case_globals)]
pub const pulse_hi_pitch_center: f64 = 12.0;
// pulseTickMsOptions
#[allow(non_upper_case_globals)]
pub const pulse_tick_ms_options: &'static [f64] = &[
    2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 12.0, 13.0, 14.0, 15.0, 16.0, 17.0, 18.0, 19.0,
    20.0,
];
// pulseTickMsDefault
#[allow(non_upper_case_globals)]
pub const pulse_tick_ms_default: f64 = 16.0;
// pulseTickDefaultIndex
#[allow(non_upper_case_globals)]
pub const pulse_tick_default_index: f64 = 13.0;
// pulseStepRate
#[allow(non_upper_case_globals)]
pub const pulse_step_rate: f64 = 16.0;
// pulseStepsMax
#[allow(non_upper_case_globals)]
pub const pulse_steps_max: f64 = 64.0;
// pulseStepsMaxLegacy
#[allow(non_upper_case_globals)]
pub const pulse_steps_max_legacy: f64 = 12.0;
// pulseSequenceLengthLegacy
#[allow(non_upper_case_globals)]
pub const pulse_sequence_length_legacy: f64 = 16.0;
// pulseVolumeBoost
#[allow(non_upper_case_globals)]
pub const pulse_volume_boost: f64 = 5.0;
// pulseTriangleVolumeBoost
#[allow(non_upper_case_globals)]
pub const pulse_triangle_volume_boost: f64 = 0.8;
// nesCpuFrequencyHz
#[allow(non_upper_case_globals)]
pub const nes_cpu_frequency_hz: f64 = 1789773.0;
// twoA03NoisePeriods
#[allow(non_upper_case_globals)]
pub const two_a03_noise_periods: &'static [f64] = &[
    4.0, 8.0, 16.0, 32.0, 64.0, 96.0, 128.0, 160.0, 202.0, 254.0, 380.0, 508.0, 762.0, 1016.0,
    2034.0, 4068.0,
];
// vrc6SawWave
#[allow(non_upper_case_globals)]
pub const vrc6_saw_wave: &'static [f64] = &[
    -0.9715639810426542,
    -0.9715639810426542,
    -0.9715639810426542,
    -0.9715639810426542,
    -0.9715639810426542,
    -0.8199052132701423,
    -0.8199052132701423,
    -0.8199052132701423,
    -0.8199052132701423,
    -0.8199052132701423,
    -0.6682464454976303,
    -0.6682464454976303,
    -0.6682464454976303,
    -0.6682464454976303,
    -0.5165876777251185,
    -0.5165876777251185,
    -0.5165876777251185,
    -0.5165876777251185,
    -0.5165876777251185,
    -0.3649289099526067,
    -0.3649289099526067,
    -0.3649289099526067,
    -0.3649289099526067,
    -0.21327014218009482,
    -0.21327014218009482,
    -0.21327014218009482,
    -0.21327014218009482,
    -0.21327014218009482,
    -0.06161137440758297,
    -0.06161137440758297,
    -0.06161137440758297,
    -0.06161137440758297,
    0.09004739336492878,
    0.09004739336492878,
    0.09004739336492878,
    0.09004739336492878,
    0.09004739336492878,
    0.24170616113744076,
    0.24170616113744076,
    0.24170616113744076,
    0.24170616113744076,
    0.24170616113744076,
    0.39336492890995256,
    0.39336492890995256,
    0.39336492890995256,
    0.39336492890995256,
    0.5450236966824645,
    0.5450236966824645,
    0.5450236966824645,
    0.5450236966824645,
    0.5450236966824645,
    0.6966824644549763,
    0.6966824644549763,
    0.6966824644549763,
    0.6966824644549763,
    0.8483412322274883,
    0.8483412322274883,
    0.8483412322274883,
    0.8483412322274883,
    0.8483412322274883,
    1.0,
    1.0,
    1.0,
    1.0,
];
// sineWaveLength
#[allow(non_upper_case_globals)]
pub const sine_wave_length: f64 = 256.0;
// sineWaveMask
#[allow(non_upper_case_globals)]
pub const sine_wave_mask: f64 = 255.0;
// sineWave
#[allow(non_upper_case_globals)]
pub const sine_wave: &'static [f64] = &[
    0.0,
    0.024541228522912288,
    0.049067674327418015,
    0.07356456359966743,
    0.0980171403295606,
    0.1224106751992162,
    0.14673047445536175,
    0.17096188876030122,
    0.19509032201612825,
    0.2191012401568698,
    0.24298017990326387,
    0.26671275747489837,
    0.29028467725446233,
    0.3136817403988915,
    0.33688985339222005,
    0.3598950365349881,
    0.3826834323650898,
    0.40524131400498986,
    0.4275550934302821,
    0.44961132965460654,
    0.47139673682599764,
    0.49289819222978404,
    0.5141027441932217,
    0.5349976198870972,
    0.5555702330196022,
    0.5758081914178453,
    0.5956993044924334,
    0.6152315905806268,
    0.6343932841636455,
    0.6531728429537768,
    0.6715589548470183,
    0.6895405447370668,
    0.7071067811865475,
    0.7242470829514669,
    0.7409511253549591,
    0.7572088465064846,
    0.7730104533627369,
    0.7883464276266062,
    0.8032075314806448,
    0.8175848131515837,
    0.8314696123025452,
    0.844853565249707,
    0.8577286100002721,
    0.8700869911087113,
    0.8819212643483549,
    0.8932243011955153,
    0.9039892931234433,
    0.9142097557035307,
    0.9238795325112867,
    0.9329927988347388,
    0.9415440651830208,
    0.9495281805930367,
    0.9569403357322089,
    0.9637760657954398,
    0.970031253194544,
    0.9757021300385286,
    0.9807852804032304,
    0.9852776423889412,
    0.989176509964781,
    0.99247953459871,
    0.9951847266721968,
    0.9972904566786902,
    0.9987954562051724,
    0.9996988186962042,
    1.0,
    0.9996988186962042,
    0.9987954562051724,
    0.9972904566786902,
    0.9951847266721969,
    0.99247953459871,
    0.989176509964781,
    0.9852776423889412,
    0.9807852804032304,
    0.9757021300385286,
    0.970031253194544,
    0.9637760657954398,
    0.9569403357322089,
    0.9495281805930367,
    0.9415440651830208,
    0.9329927988347388,
    0.9238795325112867,
    0.9142097557035307,
    0.9039892931234434,
    0.8932243011955152,
    0.881921264348355,
    0.8700869911087115,
    0.8577286100002721,
    0.8448535652497072,
    0.8314696123025453,
    0.8175848131515837,
    0.8032075314806449,
    0.7883464276266063,
    0.7730104533627371,
    0.7572088465064847,
    0.740951125354959,
    0.7242470829514669,
    0.7071067811865476,
    0.689540544737067,
    0.6715589548470186,
    0.6531728429537766,
    0.6343932841636455,
    0.6152315905806269,
    0.5956993044924335,
    0.5758081914178454,
    0.5555702330196022,
    0.5349976198870972,
    0.5141027441932218,
    0.49289819222978415,
    0.47139673682599786,
    0.4496113296546069,
    0.42755509343028203,
    0.4052413140049899,
    0.3826834323650899,
    0.35989503653498833,
    0.33688985339222033,
    0.3136817403988914,
    0.2902846772544624,
    0.2667127574748985,
    0.24298017990326407,
    0.21910124015687005,
    0.1950903220161286,
    0.17096188876030122,
    0.1467304744553618,
    0.12241067519921635,
    0.09801714032956083,
    0.07356456359966773,
    0.049067674327417966,
    0.024541228522912326,
    1.2246467991473532e-16,
    -0.02454122852291208,
    -0.049067674327417724,
    -0.0735645635996675,
    -0.09801714032956059,
    -0.1224106751992161,
    -0.14673047445536158,
    -0.17096188876030097,
    -0.19509032201612836,
    -0.2191012401568698,
    -0.24298017990326382,
    -0.26671275747489825,
    -0.2902846772544621,
    -0.3136817403988912,
    -0.33688985339222005,
    -0.3598950365349881,
    -0.38268343236508967,
    -0.4052413140049897,
    -0.4275550934302818,
    -0.44961132965460665,
    -0.47139673682599764,
    -0.4928981922297839,
    -0.5141027441932216,
    -0.5349976198870969,
    -0.555570233019602,
    -0.5758081914178453,
    -0.5956993044924332,
    -0.6152315905806267,
    -0.6343932841636453,
    -0.6531728429537765,
    -0.6715589548470184,
    -0.6895405447370668,
    -0.7071067811865475,
    -0.7242470829514668,
    -0.7409511253549589,
    -0.7572088465064842,
    -0.7730104533627367,
    -0.7883464276266059,
    -0.803207531480645,
    -0.8175848131515838,
    -0.8314696123025452,
    -0.8448535652497071,
    -0.857728610000272,
    -0.8700869911087113,
    -0.8819212643483549,
    -0.8932243011955152,
    -0.9039892931234431,
    -0.9142097557035305,
    -0.9238795325112865,
    -0.932992798834739,
    -0.9415440651830208,
    -0.9495281805930367,
    -0.9569403357322088,
    -0.9637760657954398,
    -0.970031253194544,
    -0.9757021300385285,
    -0.9807852804032303,
    -0.9852776423889411,
    -0.9891765099647809,
    -0.9924795345987101,
    -0.9951847266721969,
    -0.9972904566786902,
    -0.9987954562051724,
    -0.9996988186962042,
    -1.0,
    -0.9996988186962042,
    -0.9987954562051724,
    -0.9972904566786902,
    -0.9951847266721969,
    -0.9924795345987101,
    -0.9891765099647809,
    -0.9852776423889412,
    -0.9807852804032304,
    -0.9757021300385286,
    -0.970031253194544,
    -0.96377606579544,
    -0.9569403357322089,
    -0.9495281805930368,
    -0.9415440651830209,
    -0.9329927988347391,
    -0.9238795325112866,
    -0.9142097557035306,
    -0.9039892931234433,
    -0.8932243011955153,
    -0.881921264348355,
    -0.8700869911087115,
    -0.8577286100002722,
    -0.8448535652497072,
    -0.8314696123025455,
    -0.8175848131515839,
    -0.8032075314806453,
    -0.7883464276266061,
    -0.7730104533627369,
    -0.7572088465064846,
    -0.7409511253549591,
    -0.724247082951467,
    -0.7071067811865477,
    -0.6895405447370672,
    -0.6715589548470187,
    -0.6531728429537771,
    -0.6343932841636459,
    -0.6152315905806274,
    -0.5956993044924332,
    -0.5758081914178452,
    -0.5555702330196022,
    -0.5349976198870973,
    -0.5141027441932219,
    -0.49289819222978426,
    -0.4713967368259979,
    -0.449611329654607,
    -0.42755509343028253,
    -0.4052413140049904,
    -0.3826834323650904,
    -0.359895036534988,
    -0.33688985339222,
    -0.3136817403988915,
    -0.2902846772544625,
    -0.2667127574748986,
    -0.24298017990326418,
    -0.21910124015687016,
    -0.19509032201612872,
    -0.17096188876030177,
    -0.1467304744553624,
    -0.12241067519921603,
    -0.0980171403295605,
    -0.07356456359966741,
    -0.04906767432741809,
    -0.024541228522912448,
    -2.4492935982947064e-16,
];
// pulseWaves
#[allow(non_upper_case_globals)]
pub const pulse_waves: &'static [&'static [f64]] = &[
    &[
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
        -0.14285714285714285,
    ],
    &[
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        1.0,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
        -0.3333333333333333,
    ],
    &[
        1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
        1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0, -1.0, -1.0,
        -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0,
        -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0,
    ],
    &[
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
    ],
];
// vrc6PulseWaves
#[allow(non_upper_case_globals)]
pub const vrc6_pulse_waves: &'static [&'static [f64]] = &[
    &[
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
        0.06666666666666667,
    ],
    &[
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
        0.14285714285714285,
    ],
    &[
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
        0.23076923076923078,
    ],
    &[
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
        0.3333333333333333,
    ],
    &[
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
        0.45454545454545453,
    ],
    &[
        -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0,
        -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6,
        0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6,
        0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6,
    ],
    &[
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        -1.0,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
        0.7777777777777778,
    ],
    &[
        -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0,
        -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0,
        -1.0, -1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
        1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
    ],
];

pub use crate::sound::{two_a03_noise_hz, two_a03_noise_wave};
