use cb_model::Song;
use serde_json::{json, Value};
#[cfg(feature = "test-fixture")]
mod levels;
#[cfg(feature = "test-fixture")]
mod seek_check;
#[cfg(feature="test-fixture")]
mod sample_inputs;
#[cfg(feature = "test-fixture")]
mod trace;
mod render;
mod vectors;
/// Corpus/fixture fragments are BARE links (the frozen legacy decoder reads them bare); the model needs the
/// "c" ChippedBox marker on versions 7-15 and the v16 container (2026-12-06). BeepBox 2.x (2-6), JSON and
/// already-marked output are never touched (a bare link's 2nd char is always "n", a marked one's is a version char), so callers pass a fragment through this once.
pub(crate) fn fixture_link(s: &str) -> String {
    let t = s.trim_start_matches(|c: char| c as u32 <= 32);
    let t = t.strip_prefix('#').unwrap_or(t);
    if matches!(t.as_bytes(), [b'7'..=b'9' | b'a'..=b'g', b'n', ..]) { format!("c{t}") } else { s.to_owned() }
}
fn fragment(s: &str) -> Result<String, Box<dyn std::error::Error>> {
    Ok(fixture_link(&if let Some(path) = s.strip_prefix('@') {
        std::fs::read_to_string(path)?
    } else {
        s.to_owned()
    }))
}
fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}
fn run() -> Result<(), Box<dyn std::error::Error>> {
    let a: Vec<String> = std::env::args().collect();
    let cmd = a.get(1).map(String::as_str).unwrap_or("");
    #[cfg(feature = "test-fixture")]
    if cmd == "seek-check" { return seek_check::run(&a); }
    #[cfg(feature = "test-fixture")]
    if cmd == "trace" { return trace::run(&a); }
    #[cfg(feature = "test-fixture")]
    if cmd == "levels" {
        return levels::run(&a);
    }
    if matches!(
        cmd,
        "render" | "render-corpus" | "bench" | "json-render-check"
    ) {
        return render::run(&a);
    }
    #[cfg(feature = "test-fixture")]
    if cmd == "devices-test-fixture" {
        println!("{}", serde_json::to_string(&cb_devices::test_fixture())?);
        return Ok(());
    }
    if cmd == "devices" && a.iter().any(|s| s == "--vectors" || s == "--check-vectors") {
        return vectors::run(a.iter().any(|s| s == "--check-vectors"));
    }
    if cmd == "devices" {
        println!("{}", serde_json::to_string_pretty(&cb_devices::registry())?);
        return Ok(());
    }
    if cmd == "dpcm-vectors" {
        use cb_engine::devices::ricoh_2a03::dpcm_encode::{encode, Settings};
        let input: Vec<f32> = (0..1024)
            .map(|i| ((i % 64) as f32 - 32.0) / 128.0)
            .collect();
        let rows: Vec<_> = (0..16)
            .map(|quality| {
                let settings = Settings {
                    quality,
                    gain_centi_db: 300,
                    start_level: Some(31),
                    trim_start: 17,
                    trim_end: 1000,
                    looped: true,
                };
                let r = encode(&input, 44100, settings).unwrap();
                json!({"quality":quality,"bytes":r.bytes,"cut":r.cut_frame,"bits":r.encoded_bits})
            })
            .collect();
        println!("{}", serde_json::to_string(&rows)?);
        return Ok(());
    }
    let arg=a.get(2).ok_or("usage: cb-cli decode <fragment|@file> --json | reencode <fragment|@file> | batch <file.json>")?;
    match cmd {
        "json-batch" => {
            let input: Value = serde_json::from_str(&std::fs::read_to_string(arg)?)?;
            let out:Vec<_>=input.as_array().ok_or("expected array")?.iter().map(|v|{
                let (s,losses)=if v["input"].is_null(){(Song::from_base64(&fixture_link(v["fragment"].as_str().unwrap_or(""))),vec![])}else{cb_model::json::import(&v["input"])};
                let exported=s.to_json(true,1,true);let (roundtrip,roundtrip_losses)=cb_model::json::import(&exported);
                json!({"id":v["id"],"jsonText":serde_json::to_string(&exported).unwrap(),"json":exported,"losses":losses,"url":s.to_base64(),"roundtripUrl":roundtrip.to_base64(),"exact":s.to_base64()==roundtrip.to_base64(),"roundtripLosses":roundtrip_losses})
            }).collect();
            println!("{}", serde_json::to_string(&out)?);
        }
        "decode" => println!(
            "{}",
            Song::from_base64(&fragment(arg)?).to_json(true, 1, true)
        ),
        "reencode" => println!("{}", Song::from_base64(&fragment(arg)?).to_base64()),
        "batch" => {
            let input: Value = serde_json::from_str(&std::fs::read_to_string(arg)?)?;
            let out: Vec<Value> = input
                .as_array()
                .ok_or("expected array")?
                .iter()
                .map(|v| {
                    let s = Song::from_base64(&fixture_link(v["fragment"].as_str().unwrap_or("")));
                    json!({"id":v["id"],"json":s.to_legacy().to_json(true,1,true),"reencoded":s.to_base64(),"legacyReencoded":s.to_legacy_base64(),"jsonUnchanged":s.to_legacy().to_json(true,1,true)==cb_model::legacy::Song::from_base64(v["fragment"].as_str().unwrap_or("")).to_json(true,1,true),"state":s,"roundtripState":Song::from_base64(&s.to_base64()),"roundtripJson":Song::from_base64(&s.to_base64()).to_legacy().to_json(true,1,true)})
                })
                .collect();
            println!("{}", serde_json::to_string(&out)?);
        }
        _ => return Err("unknown command".into()),
    }
    Ok(())
}
