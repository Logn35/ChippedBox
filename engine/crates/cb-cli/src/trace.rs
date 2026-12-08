// Test-only diagnostic: the chip state of every channel once per tracker frame.
//   cb-cli trace <song.json> <frames per part> <frame count>
// Each row is [active, Hz, FT volume, duty / noise mode, DAC level, DPCM key, instrument].
use cb_engine::modulators::sequences::NOISE_MODE;
use cb_engine::Synth;
use cb_model::Song;
use serde_json::{json, Value};
pub fn run(a: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(&a[2])?)?;
    let song = Song::from_json(&v);
    let frames_per_part: f64 = a[3].parse()?;
    let frames: usize = a[4].parse()?;
    let mut synth = Synth::new(&song);
    crate::sample_inputs::load(&mut synth, &song)?;
    synth.enable_outro = true;
    synth.loop_count = 1;
    synth.post.bypass = true;
    let mut out = vec![Vec::with_capacity(frames); song.channels.len()];
    let mut cursor = 0u64;
    for t in 0..frames {
        // Early in the frame: after its register writes, before a pin ramp has moved.
        let tick = 4.0 * (t as f64 + 0.1) / frames_per_part;
        let first = synth.tick_start(tick as u64);
        let at = first + (tick.fract() * (synth.tick_start(tick as u64 + 1) - first) as f64) as u64 + 1;
        while cursor < at {
            let n = (at - cursor).min(2048) as usize;
            let (mut l, mut r) = (vec![0.0; n], vec![0.0; n]);
            synth.synthesize(&mut l, &mut r);
            cursor += n as u64;
        }
        for (ch, rows) in out.iter_mut().enumerate() {
            let tone = &synth.tones[ch];
            let slot = if ch >= song.pitch_channel_count as usize { NOISE_MODE } else { 0 };
            rows.push(json!([
                // A gated triangle holds its DAC step and stays "active" without sounding.
                (tone.active && !tone.triangle_halted) as i32,
                tone.period_delta * tone.rate.hz,
                tone.ft_volume,
                tone.runners[slot].value(&tone.sequences.0[slot]),
                tone.dmc.level,
                if tone.dmc_key == usize::MAX { -1 } else { tone.dmc_key as i64 },
                tone.sequence_instrument,
            ]));
        }
    }
    println!("{}", json!({"channels": out}));
    Ok(())
}
