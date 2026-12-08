// proof of the post-mix insert path with the throwaway `test_insert`
// effect. Feature-only: `cargo test -p cb-engine --features test-fixture`.
#![cfg(feature = "test-fixture")]
use cb_engine::{PreparedSong, Synth};
use cb_model::{ParamValue, Song};
use std::path::PathBuf;

fn render(song: &Song, frames: usize) -> (Vec<f32>, Synth) {
    let mut s = Synth::new(song);
    s.enable_outro = true;
    s.loop_count = 1;
    let mut out = vec![];
    let (mut l, mut r) = (vec![0.0; 4096], vec![0.0; 4096]);
    let mut done = 0;
    while done < frames {
        let n = 4096.min(frames - done);
        s.synthesize(&mut l[..n], &mut r[..n]);
        out.extend_from_slice(&l[..n]);
        out.extend_from_slice(&r[..n]);
        done += n;
    }
    (out, s)
}

/// Fixtures hold bare links (the legacy decoder reads them bare); the model needs the "c" marker on versions 7-15.
fn link(url: &str) -> String {
    if matches!(url.as_bytes(), [b'7'..=b'9' | b'a'..=b'g', b'n', ..]) { format!("c{url}") } else { url.to_owned() }
}
#[test]
fn post_mix_insert_runs_per_channel_and_defaults_off() {
    let dir =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../../tests/engine-parity/fixtures");
    let manifest = std::fs::read_to_string(dir.join("chunks.tsv")).expect("run dump-fixtures.cjs");
    // First fixture song; channel 0 becomes a 2A03 pulse channel.
    let row = manifest.lines().next().unwrap();
    let mut song = Song::from_base64(&link(row.split('\t').nth(2).unwrap()));
    let ch = 0;
    for i in &mut song.channels[ch].instruments {
        i.state = cb_model::DeviceState::new(4);
        // T5: empty modulators use duty neutral 3, legacy defaults to 0.
        // Pin equal duties so this test still isolates the post-mix insert.
        i.state
            .set(
                "modulators",
                ParamValue::Mods(vec![cb_model::Modulator {
                    target: 1,
                    clock: cb_model::ModClock::Time(16667), // one frame; legacy tick times canonicalize to this
                    shape: cb_model::ModShape::Drawn {
                        values: vec![0],
                        loop_start: None,
                        release: None,
                    },
                }]),
            )
            .unwrap();
    }
    let frames = 44100;
    let (plain, s) = render(&song, frames);
    assert!(s.tones.iter().all(|t| t.inserts.test_insert.frames == 0));

    // The effect's param was appended to the 2A03 pulse device by the registry.
    for i in &mut song.channels[ch].instruments {
        i.state.set("test_insert_gain", ParamValue::Int(4)).unwrap();
    }
    let v16 = song.to_base64();
    assert_eq!(
        Song::from_base64(&v16),
        song,
        "generic v16 codec carries it"
    );
    let (boosted, s) = render(&song, frames);
    assert_ne!(plain, boosted, "insert changes the output");
    for (i, t) in s.tones.iter().enumerate() {
        assert_eq!(t.inserts.test_insert.frames > 0, i == ch, "channel {i}");
    }

    // A bare legacy view has no insert params: identical to the plain render.
    let mut legacy = Synth::new(&song);
    legacy.set_legacy_song(song.to_legacy());
    legacy.enable_outro = true;
    legacy.loop_count = 1;
    let mut out = vec![];
    let (mut l, mut r) = (vec![0.0; 4096], vec![0.0; 4096]);
    let mut done = 0;
    while done < frames {
        let n = 4096.min(frames - done);
        legacy.synthesize(&mut l[..n], &mut r[..n]);
        out.extend_from_slice(&l[..n]);
        out.extend_from_slice(&r[..n]);
        done += n;
    }
    assert_eq!(out, plain);

    // The prepared (WASM) path carries them.
    let mut prepared = Synth::new(&Song::from_base64(""));
    prepared.set_prepared(PreparedSong::new(&song));
    assert!(format!("{:?}", PreparedSong::new(&song).inserts[ch][0]).contains("gain: 4"));
}
