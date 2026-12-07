use std::path::PathBuf;
fn read(name: &str) -> Vec<u8> {
    std::fs::read(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../../../tests/engine-parity/tables")
            .join(format!("{name}.bin")),
    )
    .expect("run node tests/engine-parity/dump-tables.cjs first")
}
#[test]
fn drum_tables() {
    for i in 0..5 {
        let got = cb_engine::drums::deterministic(i);
        let bytes: Vec<u8> = got.iter().flat_map(|x| x.to_le_bytes()).collect();
        let expected = read(&format!("drum-{i}"));
        let first = bytes
            .chunks_exact(4)
            .zip(expected.chunks_exact(4))
            .position(|(a, b)| a != b);
        assert_eq!(first, None, "drum {i}");
    }
}
#[test]
fn two_a03_tables() {
    for i in 0..2 {
        let got = cb_model::two_a03_noise_wave(i);
        let bytes: Vec<u8> = got.iter().flat_map(|x| x.to_le_bytes()).collect();
        assert_eq!(bytes, read(&format!("2a03-{i}")));
    }
}
fn check64(name: &str, a: &[f64]) {
    let bytes: Vec<u8> = a.iter().flat_map(|x| x.to_le_bytes()).collect();
    assert_eq!(bytes, read(name), "{name}");
}
#[test]
fn fixed_tables() {
    use cb_engine::tables::*;
    for (name, a) in [
        ("SINE", SINE.as_slice()),
        ("FIR", FIR.as_slice()),
        ("FIXED", FIXED.as_slice()),
        ("FILTER_BASE", FILTER_BASE.as_slice()),
        ("CHORUS_A", CHORUS_A.as_slice()),
        ("CHORUS_B", CHORUS_B.as_slice()),
        ("VIBRATO", VIBRATO.as_slice()),
        ("VOLUME", VOLUME.as_slice()),
        ("REVERB", REVERB.as_slice()),
    ] {
        check64(name, a);
    }
}
#[test]
fn model_wave_tables() {
    use cb_model::config as c;
    for (i, w) in c::waves.iter().enumerate() {
        check64(&format!("chip-{i}"), w);
    }
    for (i, w) in c::pulse_waves.iter().enumerate() {
        check64(&format!("pulse-{i}"), w);
    }
    for (i, w) in c::vrc6_pulse_waves.iter().enumerate() {
        check64(&format!("vrc6-{i}"), w);
    }
    check64("triangle", c::nes_triangle_wave32);
    check64("saw", c::vrc6_saw_wave);
}
#[test]
fn finite_pow_tables() {
    use cb_engine::tables::*;
    for (name, a) in [
        ("HARMONY", HARMONY.as_slice()),
        ("HARMONY_VOL_24", HARMONY_VOL_24.as_slice()),
        ("HARMONY_VOL_48", HARMONY_VOL_48.as_slice()),
        ("HARMONY_VOL_60", HARMONY_VOL_60.as_slice()),
        ("PULSE_PITCH", PULSE_PITCH.as_slice()),
        ("OPERATOR_AMPLITUDE", OPERATOR_AMPLITUDE.as_slice()),
    ] {
        check64(name, a);
    }
}
