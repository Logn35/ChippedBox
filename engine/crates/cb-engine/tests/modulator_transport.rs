use cb_engine::Synth;
use cb_model::{DeviceState, ModClock, ModShape, Modulator, Note, ParamValue, Song};

#[test]
fn transport_discontinuities_clear_release_voices() {
    let mut song = Song::from_base64("");
    song.channels[0].instruments[0].state = DeviceState::new(4);
    song.channels[0].instruments[0]
        .state
        .set(
            "modulators",
            ParamValue::Mods(vec![Modulator {
                target: 2,
                clock: ModClock::Time(16000),
                shape: ModShape::Drawn {
                    values: vec![15, 15, 0],
                    loop_start: Some(0),
                    release: Some(1),
                },
            }]),
        )
        .unwrap();
    song.channels[0].bars[0] = 1;
    song.channels[0].patterns[0].notes = vec![Note::new(36, 0, 8, 3, false)];
    for action in 0..6 {
        let mut synth = Synth::new(&song);
        synth.play();
        let (mut l, mut r) = ([0.0; 2048], [0.0; 2048]);
        synth.process(&mut l, &mut r);
        assert!(l.iter().chain(r.iter()).any(|&v| v != 0.0));
        assert!(synth.tones[0].active && synth.tones[0].has_mod_release);
        match action {
            0 => synth.pause(),
            1 => synth.seek(0.5),
            2 => synth.snap_to_bar(0),
            3 => synth.set_song(song.clone()),
            4 => synth.next_bar(),
            _ => synth.prev_bar(),
        }
        assert!(!synth.tones.iter().any(|t| t.active && t.has_mod_release));
        synth.pause();
        for _ in 0..3 {
            synth.process(&mut l, &mut r);
            assert!(l.iter().chain(r.iter()).all(|&v| v == 0.0));
        }
    }
}

#[test]
fn loop_wrap_cuts_release_and_rearms_the_next_pass() {
    for device in [4, 5] {
        for hz in [44100, 48000] {
            let mut song = Song::from_base64("");
            song.bar_count = 2;
            song.loop_start = 0;
            song.loop_length = 2;
            song.beats_per_bar = 1;
            song.channels[0].instruments[0].state = DeviceState::new(device);
            song.channels[0].instruments[0]
                .state
                .set(
                    "modulators",
                    ParamValue::Mods(vec![Modulator {
                        target: 2,
                        clock: ModClock::Time(16000),
                        shape: ModShape::Drawn {
                            values: vec![15, 15, 15],
                            loop_start: Some(0),
                            release: Some(0),
                        },
                    }]),
                )
                .unwrap();
            song.channels[0].bars[0] = 0;
            song.channels[0].bars[1] = 1;
            song.channels[0].patterns[0].notes = vec![Note::new(36, 0, 1, 3, false)];
            let mut synth = Synth::new(&song);
            synth.rate = cb_engine::rate::Rate::new(hz as f64);
            // Bar and part lengths come from the precise-BPM tick grid (ticks differ by <= 1 sample).
            let ppb = song.parts_per_beat as u64;
            let bar0 = (synth.bar_start(1) - synth.bar_start(0)) as usize;
            let bar1 = (synth.bar_start(2) - synth.bar_start(1)) as usize;
            let (mut l, mut r) = ([0.; 1], [0.; 1]);
            for pass in 0..3 {
                for _ in 0..bar0 {
                    synth.synthesize(&mut l, &mut r);
                }
                let held = (synth.tick_start(4 * ppb + 4) - synth.tick_start(4 * ppb)) as usize + 1;
                for _ in 0..held {
                    synth.synthesize(&mut l, &mut r);
                }
                assert!(synth.tones[0].release_age.is_some(), "pass {pass}");
                for _ in held..bar1 {
                    synth.synthesize(&mut l, &mut r);
                }
                assert_eq!(synth.bar, 0);
                assert!(!synth.tones[0].active);
                assert!(synth.tones[0].release_age.is_none());
                assert!(synth.tones[0].has_mod_release);
            }
        }
    }
}
