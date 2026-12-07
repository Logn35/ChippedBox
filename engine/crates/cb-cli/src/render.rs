use cb_engine::Synth;
use cb_model::Song;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    error::Error,
    path::{Path, PathBuf},
    time::Instant,
};
fn corpus() -> Result<Vec<(String, Song)>, Box<dyn Error>> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../tests/corpus");
    let mut files: Vec<_> = std::fs::read_dir(dir)?
        .map(|e| e.map(|e| e.path()))
        .collect::<Result<_, _>>()?;
    files.sort();
    let mut out = Vec::new();
    for file in files {
        if file.extension().and_then(|x| x.to_str()) != Some("json") {
            continue;
        }
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&file)?)?;
        for x in v["songs"].as_array().ok_or("songs array missing")? {
            let id = if let Some(id) = x["id"].as_str() {
                id.to_owned()
            } else {
                let name = x["name"].as_str().ok_or("name missing")?.to_lowercase();
                let mut slug = String::new();
                for c in name.chars() {
                    if c.is_ascii_alphanumeric() {
                        slug.push(c);
                    } else if !slug.ends_with('-') {
                        slug.push('-');
                    }
                }
                format!(
                    "{}-{}",
                    if file.file_name().unwrap() == "songs.json" {
                        "real"
                    } else {
                        file.file_stem().unwrap().to_str().unwrap()
                    },
                    slug.trim_matches('-')
                )
            };
            if id.is_empty()
                || !id
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
                || out.iter().any(|(old, _)| old == &id)
            {
                return Err("unsafe/duplicate corpus ID".into());
            }
            out.push((
                id,
                Song::from_base64(&super::fixture_link(x["fragment"].as_str().ok_or("fragment missing")?)),
            ));
        }
    }
    if std::env::var("CB_V16").as_deref() == Ok("1") {
        for (_, song) in &mut out {
            *song = Song::from_base64(&song.to_base64());
        }
    }
    Ok(out)
}
fn frames(song: &Song, cap: f64) -> usize {
    let mut s = Synth::new(song);
    s.enable_outro = true;
    s.loop_count = 1;
    s.total_samples().min((cap * 44100.0).floor() as u64) as usize
}
fn write(song: &Song, path: &Path, cap: f64, chunk: usize) -> Result<Value, Box<dyn Error>> {
    let n = frames(song, cap);
    let mut synth = Synth::new(song);
    #[cfg(feature="test-fixture")] crate::sample_inputs::load(&mut synth,song)?;
    synth.enable_outro = true;
    synth.loop_count = 1;
    let (mut l, mut r) = (vec![0.0; n], vec![0.0; n]);
    for offset in (0..n).step_by(chunk) {
        let end = (offset + chunk).min(n);
        synth.synthesize(&mut l[offset..end], &mut r[offset..end]);
    }
    let mut bytes = Vec::with_capacity(n * 8);
    let mut peak = 0.0f64;
    let mut sum = 0.0;
    for i in 0..n {
        if !l[i].is_finite() || !r[i].is_finite() {
            return Err(format!("non-finite frame {i}").into());
        }
        bytes.extend(l[i].to_le_bytes());
        bytes.extend(r[i].to_le_bytes());
        let a = l[i] as f64;
        let b = r[i] as f64;
        peak = peak.max(a.abs()).max(b.abs());
        sum += a * a + b * b;
    }
    let hash = format!("{:x}", Sha256::digest(&bytes));
    std::fs::write(path, bytes)?;
    Ok(json!({"frames":n,"sha256":hash,"peak":peak,"rms":(sum/(n*2) as f64).sqrt()}))
}
pub fn run(args: &[String]) -> Result<(), Box<dyn Error>> {
    let cmd = args[1].as_str();
    let cap = if let Some(i) = args.iter().position(|x| x == "--max-seconds") {
        args.get(i + 1)
            .ok_or("missing max seconds")?
            .parse::<f64>()?
    } else {
        20.0
    };
    if !cap.is_finite() || cap <= 0.0 {
        return Err("max-seconds must be finite and positive".into());
    }
    let chunk = if let Some(i) = args.iter().position(|x| x == "--chunk-size") {
        args.get(i + 1)
            .ok_or("missing chunk size")?
            .parse::<usize>()?
    } else {
        4096
    };
    if chunk == 0 {
        return Err("chunk-size must be positive".into());
    }
    if cmd == "json-render-check" {
        let out = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../tests/.tmp/json-audio");
        std::fs::create_dir_all(&out)?;
        let mut rows = vec![];
        for (id, song) in corpus()? {
            let imported = Song::from_json(&song.to_json(true, 1, true));
            // Inert device params and session caches are intentionally omitted
            // by both public formats. Match the v16 vector check's canonical
            // state, while still comparing audio from the original song below.
            let canonical = Song::from_base64(&song.to_base64());
            if canonical != imported {
                return Err(format!("JSON state differs: {id}").into());
            }
            let a = write(&song, &out.join("before.f32"), cap, chunk)?;
            let b = write(&imported, &out.join("after.f32"), cap, chunk)?;
            if a != b
                || std::fs::read(out.join("before.f32"))? != std::fs::read(out.join("after.f32"))?
            {
                return Err(format!("JSON render differs: {id}").into());
            }
            rows.push(json!({"id":id,"exact":true,"render":a}));
        }
        std::fs::write(
            out.join("results.json"),
            serde_json::to_string_pretty(&rows)?,
        )?;
        println!(
            "JSON corpus renders: {}/{} bit-exact, 4096-frame export blocks, cap {} seconds",
            rows.len(),
            rows.len(),
            cap
        );
        return Ok(());
    }
    if cmd == "render" {
        let f = super::fragment(args.get(2).ok_or("render <fragment|@file> <out.f32>")?)?;
        let m = write(
            &Song::from_base64(&f),
            Path::new(args.get(3).ok_or("output missing")?),
            cap,
            chunk,
        )?;
        println!("{m}");
        return Ok(());
    }
    let songs = corpus()?;
    if cmd == "bench" {
        let mut rows = Vec::new();
        let mut total_ms = 0.0;
        for (id, song) in &songs {
            let target = (cap * 44100.0) as usize;
            let work = || {
                #[cfg(feature = "profile")]
                let mut profile = [0u128; 11];
                let mut left = target;
                let mut l = [0.0; 4096];
                let mut r = [0.0; 4096];
                while left > 0 {
                    let mut s = Synth::new(song);
                    s.enable_outro = true;
                    s.loop_count = 1;
                    let take = (left as u64).min(s.total_samples()) as usize;
                    assert!(take > 0);
                    let mut done = 0;
                    while done < take {
                        let n = (take - done).min(4096);
                        s.synthesize(&mut l[..n], &mut r[..n]);
                        for x in l[..n].iter().chain(&r[..n]) {
                            assert!(x.is_finite());
                        }
                        done += n;
                    }
                    std::hint::black_box((&l, &r));
                    #[cfg(feature = "profile")]
                    for (total, value) in profile.iter_mut().zip(s.profile_ns) {
                        *total += value;
                    }
                    left -= take;
                }
                #[cfg(feature = "profile")]
                return profile;
            };
            work();
            let start = Instant::now();
            let measured = work();
            let ms = start.elapsed().as_secs_f64() * 1000.0;
            total_ms += ms;
            #[cfg(feature = "profile")]
            let profile = json!({"computeTone":measured[0],"chip":measured[1],"fm":measured[2],"noise":measured[3],"pulse":measured[4],"vrc6":measured[5],"nesFilteredPulseVrc6":measured[6],"reverbAndLimiter":measured[7],"dryMixAndLimiter":measured[8],"bus2a03Residual":measured[9],"bus2a03Filter":measured[10]});
            #[cfg(not(feature = "profile"))]
            let profile = {
                let _ = measured;
                json!(null)
            };
            rows.push(json!({"profileNanoseconds":profile,"id":id,"frames":target,"seconds":cap,"ms":ms,"realtimeFactor":cap*1000.0/ms}));
        }
        let legacy: Value = serde_json::from_str(&std::fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../tests/bench/legacy-baseline.json"),
        )?)?;
        let mut groups = serde_json::Map::new();
        for prefix in [
            "syn-chip-",
            "syn-fm-",
            "syn-noise-",
            "syn-pulse-",
            "syn-vrc6-",
        ] {
            let group: Vec<_> = rows
                .iter()
                .filter(|r| r["id"].as_str().unwrap().starts_with(prefix))
                .collect();
            let ms: f64 = group.iter().map(|r| r["ms"].as_f64().unwrap()).sum();
            groups.insert(
                prefix.to_owned(),
                json!({"songs":group.len(), "ms":ms,
                "realtimeFactor": cap * group.len() as f64 * 1000.0 / ms}),
            );
        }
        let result = json!({"groups":groups,"settings":{"maxSeconds":cap},"songs":rows,"aggregate":{"seconds":cap*songs.len() as f64,"ms":total_ms,"realtimeFactor":cap*songs.len() as f64*1000.0/total_ms},"legacyAggregate":{"realtimeFactor":legacy["realtimeFactor"],"ms":legacy["totalMs"]}});
        println!("{}", serde_json::to_string_pretty(&result)?);
        return Ok(());
    }
    let dir = PathBuf::from(args.get(2).ok_or("render-corpus <outDir>")?);
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join(".gitignore"), "*\n")?;
    let mut manifest = Vec::new();
    for (id, song) in songs {
        let mut row = write(&song, &dir.join(format!("{id}.f32")), cap, chunk)?;
        row["id"] = json!(id);
        manifest.push(row);
        eprintln!("rendered {id}");
    }
    std::fs::write(
        dir.join("manifest.json"),
        serde_json::to_string_pretty(&manifest)?,
    )?;
    Ok(())
}
