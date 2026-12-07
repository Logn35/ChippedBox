use cb_engine::Synth;
use cb_model::Song;
use std::path::PathBuf;
/// Fixtures hold bare links (the legacy decoder reads them bare); the model needs the "c" marker on versions 7-15.
fn link(url: &str) -> String {
    if matches!(url.as_bytes(), [b'7'..=b'9' | b'a'..=b'g', b'n', ..]) { format!("c{url}") } else { url.to_owned() }
}
#[test]
fn arbitrary_chunks_match_legacy() {
    let dir =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(if cfg!(feature = "legacy-mix") {
            "../../../../tests/engine-parity/fixtures"
        } else if cfg!(feature = "floor-ticks") {
            "../../../../tests/engine-parity/mix-b-floor-fixtures"
        } else {
            "../../../../tests/engine-parity/mixer-fixtures"
        });
    let manifest = std::fs::read_to_string(dir.join("chunks.tsv")).expect("run dump-fixtures.cjs");
    for row in manifest.lines() {
        let mut cols = row.split('\t');
        let id = cols.next().unwrap();
        let frames: usize = cols.next().unwrap().parse().unwrap();
        let song = Song::from_base64(&link(cols.next().unwrap()));
        let mut s = Synth::new(&song);
        s.enable_outro = true;
        s.loop_count = 1;
        let expected = std::fs::read(dir.join(format!("{id}.f32"))).unwrap();
        let (mut l, mut r) = (vec![0.0; 8192], vec![0.0; 8192]);
        let (mut offset, mut chunk) = (0, 0);
        let mut max = 0.0f64;
        while offset < frames {
            let n = [1, 3, 127, 4097, 8192, 17][chunk % 6].min(frames - offset);
            s.synthesize(&mut l[..n], &mut r[..n]);
            for i in 0..n {
                for (side, got) in [l[i], r[i]].iter().enumerate() {
                    let j = ((offset + i) * 2 + side) * 4;
                    let want = f32::from_le_bytes(expected[j..j + 4].try_into().unwrap());
                    assert!(got.is_finite());
                    max = max.max((*got as f64 - want as f64).abs());
                }
            }
            offset += n;
            chunk += 1;
        }
        assert!(max <= 1e-4, "{id}: {max}");
        println!("{id}: max diff {max}");
    }
}
