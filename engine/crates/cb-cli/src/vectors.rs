// MIT. Rust song-state JSON -> reference v16 vectors (legacy JSON also included).
use cb_model::{ParamValue, Song};
use serde_json::{json, Value};
use std::path::PathBuf;
fn vector(id: String, category: &str, s: Song, legacy: Option<&str>) -> Value {
    // params that are inert on a device are not written, so the pinned state
    // is the canonical (written-and-read) one.
    let s = Song::from_base64(&s.to_base64());
    json!({"id":id,"category":category,"song":s,"legacyJson":s.to_legacy().to_json(true,1,true),"legacyUrl":legacy,"url":s.to_base64()})
}
pub fn run(check: bool) -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../..");
    if cfg!(feature = "test-fixture") {
        #[cfg(feature = "test-fixture")]
        return mod_vectors(check, &root);
    }
    let mut vectors = Vec::new();
    let mut files: Vec<_> = std::fs::read_dir(root.join("tests/corpus"))?
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect();
    files.sort();
    for file in files {
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&file)?)?;
        if let Some(songs) = v["songs"].as_array() {
            for s in songs {
                let fragment = s["fragment"].as_str().unwrap_or("");
                vectors.push(vector(
                    format!(
                        "corpus:{}:{}",
                        file.file_name().unwrap().to_string_lossy(),
                        s["name"].as_str().unwrap_or("")
                    ),
                    "corpus",
                    Song::from_base64(&super::fixture_link(fragment)),
                    Some(fragment),
                ));
            }
        }
    }
    let r = cb_devices::registry();
    let mut seed = 0xc41bb0u32;
    for case in 0..325 {
        // Historical fixtures retain union in untouched channels, independent
        // of the new-song construction policy (which explicitly selects none).
        let mut song = Song::from_legacy(cb_model::legacy::Song::default());
        let d = &r.devices[case % r.devices.len()];
        let i = &mut song.channels[0].instruments[0];
        i.state = r.default_state(d.key);
        let retired: Vec<cb_devices::ParamDescriptor> = serde_json::from_str(include_str!(
            "../../../../web/src/model/legacy/sequence-descriptors.json"
        ))?;
        let mut uses = Vec::new();
        for u in d
            .params
            .iter()
            .filter(|u| !cb_devices::state::mixer(&u.param) && u.param != "modulators")
        {
            if d.key >= 4 && u.param == "pulse_nes_accurate" {
                for p in &retired[..8] {
                    uses.push((p, Some(d.defaults[&p.id].clone()), None, None));
                }
            }
            uses.push((
                r.params.iter().find(|p| p.id == u.param).unwrap(),
                u.default.clone(),
                u.min,
                u.max,
            ));
            if d.key >= 4 && u.param == "pulse_nes_accurate" {
                for p in &retired[8..] {
                    uses.push((
                        p,
                        Some(d.defaults[&p.id].clone()),
                        None,
                        if d.key == 4 && p.id == "pulse_sequence" {
                            Some(3)
                        } else {
                            None
                        },
                    ));
                }
            }
        }
        let mut legacy_value = d.defaults.clone();
        for (p, override_default, override_min, override_max) in uses {
            let u = cb_devices::DeviceUse {
                param: p.id.clone(),
                default: override_default,
                min: override_min,
                max: override_max,
                labels: None,
                visible_when: None,
                inert: false,
            };
            let default = u.default.as_ref().unwrap_or(&p.default);
            let min = u.min.unwrap_or(p.min);
            // Historical vectors must never generate values unavailable to the frozen writer.
            let max = if p.id == "chorus" { 8 } else if d.key == 5 && p.id == "pulse_waveform" { 1 } else { u.max.unwrap_or(p.max) };
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            let n = if case >= 320 {
                if default.as_i64() == Some(max as i64) {
                    min
                } else {
                    max
                }
            } else {
                min + (seed % (max - min + 1) as u32) as i32
            };
            let v = match p.kind.as_str() {
                "bool" => ParamValue::Bool(if case >= 320 {
                    !default.as_bool().unwrap()
                } else {
                    seed & 1 != 0
                }),
                "sequence" => {
                    let a = default.as_array().unwrap();
                    let mut seq: Vec<_> = a
                        .iter()
                        .map(|v| {
                            let x = v.as_i64().unwrap() as i32;
                            if case >= 320 {
                                if x == max {
                                    min
                                } else {
                                    max
                                }
                            } else {
                                n
                            }
                        })
                        .collect();
                    if let cb_devices::Sanitize::SeqLen { ref len_param } = p.sanitize {
                        if let Some(ParamValue::Int(n)) = i.state.get(len_param) {
                            seq.resize(*n as usize, min);
                        }
                    }
                    ParamValue::Seq(seq)
                }
                _ => ParamValue::Int(n),
            };
            if !p.legacy.field.is_empty() {
                *legacy_value
                    .pointer_mut(&cb_devices::legacy_view::pointer(&p.legacy))
                    .unwrap() = v.json();
            }
        }
        *i = cb_model::Instrument::from_legacy(&serde_json::from_value(legacy_value)?);
        i.volume = 3;
        i.pan = 7;
        i.muted = true;
        vectors.push(vector(
            format!(
                "{}:{}",
                if case >= 320 { "nondefault" } else { "fuzz" },
                case
            ),
            if case >= 320 {
                "every-param-non-default"
            } else {
                "fuzz"
            },
            song,
            None,
        ));
    }
    // Precise BPM (): song-param chunk boundaries and decimals; legacy-valued BPMs write no chunk.
    for (k, centi) in [3000u32, 3001, 8800, 15100, 15150, 23226, 25900, 25901, 30000, 99999].into_iter().enumerate() {
        let mut song = Song::from_legacy(cb_model::legacy::Song::default());
        song.bpm = centi;
        song.parts_per_beat = [3, 4, 6, 8][k % 4];
        vectors.push(vector(format!("bpm:{centi}"), "precise-bpm", song, None));
    }
    for v in &vectors {
        let expected: Song = serde_json::from_value(v["song"].clone())?;
        if Song::from_base64(v["url"].as_str().unwrap()) != expected {
            return Err(format!("vector roundtrip failed: {}", v["id"]).into());
        }
    }
    let out = root.join("tests/devices/v16-vectors.json");
    let text = serde_json::to_string_pretty(&json!({"version":16,"vectors":vectors}))? + "\n";
    if check {
        if std::fs::read_to_string(&out)? != text {
            return Err("stale v16 vectors".into());
        }
    } else {
        std::fs::write(&out, text)?;
    }
    println!("{} vectors: {}", vectors.len(), out.display());
    Ok(())
}

#[cfg(feature = "test-fixture")]
fn mod_vectors(check: bool, root: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    use cb_model::{ModClock, ModShape, Modulator};
    let mut vectors = vec![];
    for case in 0..256usize {
        let mut song = Song::from_legacy(cb_model::legacy::Song::default());
        let i = &mut song.channels[0].instruments[0];
        i.state = cb_devices::registry().default_state(4);
        let mods = (1..=(case % 5) as u16)
            .map(|target| {
                let r = cb_devices::registry();
                let t = &r.mod_targets[target as usize - 1];
                Modulator {
                    target,
                    clock: match (case + target as usize) % 4 {
                        0 => ModClock::Tick((case % 16 + 1) as u8),
                        1 => ModClock::Time(16667),
                        2 => ModClock::Time(
                            (cb_devices::config::pulse_tick_ms_options[case % 18] * 1000.) as u32,
                        ),
                        _ => ModClock::Time(if case % 2 == 0 { u32::MAX } else { 12345 }),
                    },
                    shape: if case % 7 == 0 {
                        ModShape::Preset(case as u8)
                    } else {
                        let len = case % 64 + 1;
                        ModShape::Drawn {
                            values: (0..len)
                                .map(|n| t.min + ((n + case) % (t.max - t.min + 1) as usize) as i32)
                                .collect(),
                            loop_start: if case % 2 == 0 {
                                Some((len - 1) as u8)
                            } else {
                                None
                            },
                            release: if case % 3 == 0 { Some(0) } else { None },
                        }
                    },
                }
            })
            .collect();
        i.state.set("modulators", ParamValue::Mods(mods))?;
        let url = song.to_base64();
        let song = Song::from_base64(&url);
        if song.to_base64() != url { return Err("mod vector canonical roundtrip".into()); }
        vectors.push(json!({"id":format!("mods:{case}"),"song":song,"url":url,"json":cb_model::json::export(&song,true,1,true)}));
    }
    let out = root.join("tests/devices/v16-mod-vectors.json");
    let text = serde_json::to_string_pretty(
        &json!({"version":16,"registry":cb_devices::registry(),"vectors":vectors}),
    )? + "\n";
    if check {
        if std::fs::read_to_string(&out)? != text {
            return Err("stale mod vectors".into());
        }
    } else {
        std::fs::write(&out, text)?;
    }
    println!("{} modulator vectors: {}", vectors.len(), out.display());
    Ok(())
}
