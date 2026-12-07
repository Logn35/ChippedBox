//! Explicit test-tool URL -> local fixture mapping. No filesystem paths in songs.
use cb_engine::Synth;
use cb_model::{ParamValue, SampleReference, Song};
pub fn load(synth: &mut Synth, song: &Song) -> Result<(), Box<dyn std::error::Error>> {
    let Ok(path) = std::env::var("CB_SAMPLE_MAP") else {
        return Ok(());
    };
    let map: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path)?)?;
    synth.samples = cb_engine::samples::SampleStore::growing();
    for entry in &song.samples {
        let Some(source) = map.get(&entry.url) else {
            return Err(format!("unmapped sample URL {}", entry.url).into());
        };
        let bytes = std::fs::read(source["wav"].as_str().ok_or("missing wav")?)?;
        if bytes.get(0..4) != Some(b"RIFF") {
            return Err("expected RIFF".into());
        }
        let mut off = 12;
        let (mut rate, mut channels, mut bits, mut format) = (0, 0usize, 0, 0);
        let mut data = &[][..];
        while off + 8 <= bytes.len() {
            let len = u32::from_le_bytes(bytes[off + 4..off + 8].try_into()?) as usize;
            let end = (off + 8).checked_add(len).ok_or("WAV overflow")?;
            if end > bytes.len() {
                return Err("short WAV".into());
            }
            match &bytes[off..off + 4] {
                b"fmt " if len >= 16 => {
                    format = u16::from_le_bytes(bytes[off + 8..off + 10].try_into()?);
                    channels = u16::from_le_bytes(bytes[off + 10..off + 12].try_into()?) as usize;
                    rate = u32::from_le_bytes(bytes[off + 12..off + 16].try_into()?);
                    bits = u16::from_le_bytes(bytes[off + 22..off + 24].try_into()?);
                }
                b"data" => data = &bytes[off + 8..end],
                _ => {}
            }
            off = end + (len & 1);
        }
        if channels != 1 || format != 3 || bits != 32 || data.len() % 4 != 0 {
            return Err("fixture requires mono float WAV".into());
        }
        let token = synth
            .samples
            .prepare(entry.id, 0, rate, 1, data.len() / 4)
            .ok_or("sample capacity")?;
        for (x, b) in synth
            .samples
            .staging_mut(token)
            .unwrap()
            .iter_mut()
            .zip(data.chunks_exact(4))
        {
            *x = f32::from_le_bytes(b.try_into()?);
        }
        synth.samples.commit(token);
    }
    synth.prepare_samples();
    if std::env::var("MC_DPCM_RAW").as_deref() == Ok("1") {
        for c in &song.channels {
            for i in &c.instruments {
                if let Some(ParamValue::DpcmKit(keys)) = i.state.get("dpcm_kit") {
                    for key in keys.iter().flatten() {
                        let SampleReference::Sound { entry, .. } = key.sound else {
                            continue;
                        };
                        let url = &song
                            .samples
                            .iter()
                            .find(|e| e.id == entry)
                            .ok_or("missing entry")?
                            .url;
                        let raw =
                            std::fs::read(map[url]["dmc"].as_str().ok_or("missing raw DMC")?)?;
                        if !synth.samples.install_dpcm(key.clone(), &raw) {
                            return Err("invalid raw DMC".into());
                        }
                    }
                }
            }
        }
    }
    Ok(())
}
