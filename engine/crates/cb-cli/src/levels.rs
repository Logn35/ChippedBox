// Level measurement: cb-cli levels <song.json> <out.f32> [--no-limit] [--trace trace.f32] [--max-seconds N]
use cb_engine::Synth;
use cb_model::Song;
use serde_json::{json, Value};
pub fn run(a: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(&a[2])?)?;
    let song = Song::from_json(&v);
    let cap = a.iter().position(|x| x == "--max-seconds").map(|i| a[i + 1].parse::<f64>().unwrap()).unwrap_or(600.0);
    let mut synth = Synth::new(&song);
    #[cfg(feature="test-fixture")] crate::sample_inputs::load(&mut synth,&song)?;
    synth.enable_outro = true;
    synth.loop_count = 1;
    // Test-fixture measurement only: render immediately from a requested bar.
    if let Some(i) = a.iter().position(|x| x == "--start-bar") {
        synth.seek(a[i + 1].parse()?);
    }
    let n = synth.total_samples().min((cap * 44100.0) as u64) as usize;
    synth.post.bypass = a.iter().any(|x| x == "--no-limit");
    synth.post.input_gain = a.iter().position(|x| x == "--input-gain").map(|i| a[i + 1].parse::<f64>().unwrap()).unwrap_or(1.0);
    let (mut l, mut r) = (vec![0.0f32; n], vec![0.0f32; n]);
    for off in (0..n).step_by(4096) {
        let e = (off + 4096).min(n);
        synth.synthesize(&mut l[off..e], &mut r[off..e]);
    }
    let mut bytes = Vec::with_capacity(n * 8);
    for i in 0..n { bytes.extend(l[i].to_le_bytes()); bytes.extend(r[i].to_le_bytes()); }
    std::fs::write(&a[3], bytes)?;
    if let Some(i) = a.iter().position(|x| x == "--trace") {
        let t: Vec<u8> = synth.post.trace.iter().take(n).flat_map(|x| x.to_le_bytes()).collect();
        std::fs::write(&a[i + 1], t)?;
    }
    println!("{}", json!({"frames": n}));
    Ok(())
}
