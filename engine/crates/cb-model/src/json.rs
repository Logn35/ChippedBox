// MIT. Descriptor-driven public JSON, with a frozen historical importer.
use crate::{config, DeviceState, Instrument, ModClock, ModShape, Modulator, ParamValue, Song};
use cb_devices::{registry, JsonBinding, ParamDescriptor};
use serde_json::{json, Value};
fn array(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}
fn num(v: &Value, default: f64) -> f64 {
    v.as_f64().filter(|n| n.is_finite()).unwrap_or(default)
}
fn text(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}
fn get<'a>(v: &'a Value, path: &str) -> &'a Value {
    let mut v = v;
    for k in path.split('.') {
        v = if let Ok(i) = k.parse::<usize>() {
            &v[i]
        } else {
            &v[k]
        };
    }
    v
}
fn put(v: &mut Value, path: &str, value: Value) {
    fn rec(v: &mut Value, keys: &[&str], value: Value) {
        if keys.is_empty() {
            *v = value;
            return;
        }
        if let Ok(i) = keys[0].parse::<usize>() {
            if !v.is_array() {
                *v = json!([]);
            }
            let a = v.as_array_mut().unwrap();
            while a.len() <= i {
                a.push(Value::Null);
            }
            rec(&mut a[i], &keys[1..], value);
        } else {
            if !v.is_object() {
                *v = json!({});
            }
            rec(&mut v[keys[0]], &keys[1..], value);
        }
    }
    rec(v, &path.split('.').collect::<Vec<_>>(), value)
}
fn nearest(xs: &[f64], n: f64) -> usize {
    let mut best = 0;
    for i in 1..xs.len() {
        if (xs[i] - n).abs() < (xs[best] - n).abs() {
            best = i;
        }
    }
    best
}
fn round(n: f64) -> f64 {
    (n + 0.5).floor()
}
fn transform(n: f64, kind: &str, device: u16, write: bool) -> f64 {
    let duties: Vec<_> = registry()
        .devices
        .iter()
        .find(|d| d.key == device)
        .map(|d| {
            array(&d.json["duties"])
                .iter()
                .map(|n| num(n, 0.))
                .collect()
        })
        .unwrap_or_default();
    match kind {
        "bbVolume" => {
            if write {
                (5. - n) * 20.
            } else {
                round(5. - n / 20.)
            }
        }
        "pan100" => {
            if write {
                (n - 4.) * 25.
            } else {
                round(n / 25. + 4.)
            }
        }
        "pulseRatio" | "firstPulseRatio" => {
            if write {
                duties.get(n as usize).copied().unwrap_or(duties[0])
            } else {
                nearest(&duties, n) as f64
            }
        }
        "tickMs" => {
            if write {
                config::pulse_tick_ms_options
                    .get(n as usize)
                    .copied()
                    .unwrap_or(16.)
            } else {
                nearest(config::pulse_tick_ms_options, n) as f64
            }
        }
        "pitchSequence" => {
            if write {
                (n - 8.) / 8.
            } else {
                round(n * 8. + 8.)
            }
        }
        "hiPitchSequence" => {
            if write {
                n - 12.
            } else {
                round(n + 12.)
            }
        }
        "percent" => {
            if write {
                n * 100. / 3.
            } else {
                round(n * 3. / 100.)
            }
        }
        _ => {
            if write {
                n
            } else {
                round(n)
            }
        }
    }
}
fn encode(v: &Value, b: &JsonBinding, device: u16) -> Value {
    if v.is_array() {
        if b.transform == "firstPulseRatio" {
            return json!(transform(num(&v[0], 0.), &b.transform, device, true));
        }
        return Value::Array(
            array(v)
                .iter()
                .map(|n| json!(transform(num(n, 0.), &b.transform, device, true)))
                .collect(),
        );
    }
    if v.is_boolean() {
        return v.clone();
    }
    if !b.labels.is_empty() {
        return json!(b
            .labels
            .get(num(v, 0.) as usize)
            .or_else(|| b.labels.get(b.default_on_unknown as usize)));
    }
    json!(transform(num(v, 0.), &b.transform, device, true))
}
fn decode(
    v: &Value,
    b: &JsonBinding,
    p: &ParamDescriptor,
    device: u16,
    losses: &mut Vec<String>,
    path: &str,
) -> Option<ParamValue> {
    if v.is_null() {
        return None;
    }
    if p.kind == "dpcm_kit" {
        let keys: Vec<Option<crate::DpcmKey>> = serde_json::from_value(v.clone()).ok()?;
        return cb_devices::dpcm::valid(&keys).then_some(ParamValue::DpcmKit(keys));
    }
    if p.kind == "mods" {
        return Some(ParamValue::Mods(read_modulators(v, device)));
    }
    if p.kind == "bool" {
        if let Some(b) = v.as_bool() {
            return Some(ParamValue::Bool(b));
        }
    } else if p.kind == "sequence" && b.transform == "firstPulseRatio" && v.is_number() {
        return Some(ParamValue::Seq(vec![
            transform(num(v, 0.), &b.transform, device, false) as i32,
        ]));
    } else if !b.labels.is_empty() {
        if let Some(s) = v.as_str() {
            if p.id == "chorus" && s == "none" {
                return Some(ParamValue::Int(9));
            }
            let i = b
                .labels
                .iter()
                .position(|x| x == s)
                .or_else(|| b.import_aliases.get(s).copied());
            if let Some(i) = i {
                return Some(ParamValue::Int(i as i32));
            }
            losses.push(format!("{path}: unknown label {s}; using default"));
            return Some(ParamValue::Int(b.default_on_unknown));
        }
    } else if p.kind == "sequence" && v.is_array() {
        return Some(ParamValue::Seq(
            array(v)
                .iter()
                .map(|n| transform(num(n, 0.), &b.transform, device, false) as i32)
                .collect(),
        ));
    } else if v.is_number() {
        return Some(ParamValue::Int(
            transform(num(v, 0.), &b.transform, device, false) as i32,
        ));
    }
    losses.push(format!("{path}: invalid value; using default"));
    None
}
fn binding(p: &ParamDescriptor, device: u16, portable: bool) -> Option<JsonBinding> {
    let mut b = if portable {
        p.json.portable.as_deref()?.clone()
    } else {
        p.json.clone()
    };
    let d = registry().devices.iter().find(|d| d.key == device)?;
    if let Some(labels) = d
        .params
        .iter()
        .find(|u| u.param == p.id)
        .and_then(|u| u.labels.as_ref())
    {
        if p.kind != "sequence" {
            b.labels = labels.clone();
        }
    }
    Some(b)
}
fn export_instrument(i: &Instrument, reverb: i32) -> Value {
    let d = registry()
        .devices
        .iter()
        .find(|d| d.key == i.state.device)
        .unwrap();
    let mut out = json!({"type":d.json["type"],"effects":[],"fadeInSeconds":0,"fadeOutTicks":-1,"envelopes":[],"chippedbox":{"type":d.json["name"]}});
    let mut effects = vec![];
    for u in d.params.iter().filter(|u| !u.inert) {
        let p = registry().params.iter().find(|p| p.id == u.param).unwrap();
        if matches!(p.id.as_str(),"volume"|"pan") {continue;}
        if p.kind == "dpcm_kit" {
            if let Some(ParamValue::DpcmKit(keys)) = i.state.get(&p.id) { if !keys.is_empty() { out["chippedbox"]["dpcmKit"] = json!(keys); } }
            continue;
        }
        if p.kind == "mods" {
            if let Some(ParamValue::Mods(mods)) = i.state.get(&p.id) {
                if !mods.is_empty() {
                    out["chippedbox"]["modulators"] = write_modulators(mods);
                }
            }
            let legacy = i.to_legacy();
            if let Some(w) = d.json["duties"].get(legacy.pulse_sequence[0] as usize) {
                out["pulseWidth"] = w.clone();
            }
            continue;
        }
        let value = i.get_param(&p.id).unwrap().json();
        let exact = binding(p, d.key, false).unwrap();
        // An effect's own key is written only while it is on (BeepBox's convention).
        if let Some(effect) = &exact.effect {
            if value == *u.default.as_ref().unwrap_or(&p.default) {
                continue;
            }
            effects.push(effect.clone());
        }
        put(&mut out, &exact.key, encode(&value, &exact, d.key));
        if let Some(b) = binding(p, d.key, true) {
            let encoded = encode(&value, &b, d.key);
            if let Some(target) = b.envelope_target.as_ref() {
                let mut e = json!({"target":target,"envelope":encoded});
                if let Some(index) = b.index {
                    e["index"] = json!(index);
                }
                out["envelopes"].as_array_mut().unwrap().push(e);
            } else {
                put(&mut out, &b.key, encoded);
            }
            if let Some(effect) = b.effect {
                if !effects.contains(&effect) {
                    effects.push(effect);
                }
            }
        }
    }
    out["volume"]=json!(i.volume);out["pan"]=json!(i.pan);
    if i.pan != 50 {
        effects.push("panning".into());
    }
    if reverb != 0 {
        out["reverb"] = json!(round(reverb as f64 * 100. / 3.));
        effects.push("reverb".into());
    }
    for rule in array(&d.json["rules"]) {
        if rule["when"]
            .as_object()
            .map(|o| {
                o.iter()
                    .all(|(id, value)| i.state.get(id).map(|v| v.json() == *value).unwrap_or(false))
            })
            .unwrap_or(true)
        {
            for key in array(&rule["remove"]) {
                out.as_object_mut().unwrap().remove(text(key));
            }
            if let Some(writes) = rule["writes"].as_object() {
                for (key, value) in writes {
                    put(&mut out, key, value.clone());
                }
            }
        }
    }
    out["effects"] = json!(effects);
    out
}
// serde_json maps are sorted; integral floats must use the integer representation
// to match JSON.stringify as well as the semantic JSON object.
fn canonical(v: Value) -> Value {
    match v {
        Value::Array(a) => Value::Array(a.into_iter().map(canonical).collect()),
        Value::Object(o) => Value::Object(o.into_iter().map(|(k, v)| (k, canonical(v))).collect()),
        Value::Number(ref n) if n.is_f64() => {
            let f = n.as_f64().unwrap();
            if f.fract() == 0. && f.abs() < 9007199254740992. {
                json!(f as i64)
            } else {
                v
            }
        }
        _ => v,
    }
}
pub fn export(song: &Song, intro: bool, loops: i32, outro: bool) -> Value {
    let mut out = song.to_legacy().to_json(intro, loops, outro);
    let wire=song.wire_song();
    if song.grid()!=wire.parts_per_beat || song.voice_parts()!=wire.parts_per_beat {out["rhythm"]=json!(song.grid());out["voicePartsPerBeat"]=json!(song.voice_parts());}
    out["format"] = json!("ChippedBox");
    out["version"] = json!(16);
    out["mixerVersion"]=json!(1);
    out["generator"] = json!("ChippedBox");
    out["layeredInstruments"] = json!(matches!(song.instrument_mode,2|3));
    out["patternInstruments"] = json!(matches!(song.instrument_mode,1|2));
    if song.instrument_mode==4 {out["perNoteInstruments"]=json!(true);}
    // Precise BPM: integers print as before (`151`), decimals as shortest (`232.26`).
    if !crate::is_default_name(&song.name){out["name"]=json!(song.name.chars().take(64).collect::<String>());}
    if song.octave!=0 {out["keyOctave"]=json!(song.octave);}
    if !crate::is_default_author(&song.author){out["author"]=json!(song.author.chars().take(64).collect::<String>());}
    if !song.samples.is_empty() {
        out["samples"] = serde_json::to_value(&song.samples).unwrap();
    }
    out["beatsPerMinute"] = if song.bpm % 100 == 0 {
        json!(song.bpm / 100)
    } else {
        json!(song.beats_per_minute())
    };
    out["scale"]=json!(crate::scales::NAMES[song.scale as usize]);
    if out["scale"] == "enigma" {
        out["scale"] = json!("strange");
    }
    if out["scale"] == "dbl harmonic :)" {
        out["scale"] = json!("double harmonic :)");
    }
    if out["scale"] == "dbl harmonic :(" {
        out["scale"] = json!("double harmonic :(");
    }
    for (ci, c) in out["channels"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .enumerate()
    {
        if !song.channels[ci].name.is_empty(){c["name"]=json!(song.channels[ci].name);if song.channels[ci].number>0{c["number"]=json!(song.channels[ci].number);}}
        c["octaveScrollBar"] = json!(song.channels[ci].octave - 1);
        if intro && loops == 1 && outro {
            c["sequence"] = json!(song.channels[ci]
                .bars
                .iter()
                .take(song.bar_count as usize)
                .collect::<Vec<_>>());
        }
        c["instruments"] = json!(song.channels[ci]
            .instruments
            .iter()
            .map(|i| export_instrument(i, song.reverb))
            .collect::<Vec<_>>());
        for (pi,p) in c["patterns"].as_array_mut().unwrap().iter_mut().enumerate() {
            p["instruments"] = json!(song.channels[ci].patterns[pi].instrument_list().iter().map(|i|i+1).collect::<Vec<_>>());
            if song.instrument_mode==4 {for (ni,n) in p["notes"].as_array_mut().unwrap().iter_mut().enumerate(){n["instrument"]=json!(song.channels[ci].patterns[pi].notes[ni].instrument.unwrap_or(0)+1);}}
            for (ni,n) in p["notes"].as_array_mut().unwrap().iter_mut().enumerate(){let note=&song.channels[ci].patterns[pi].notes[ni];for (point,pin) in n["points"].as_array_mut().unwrap().iter_mut().zip(&note.pins){point["volume"]=json!(round(pin.volume as f64*100.0/15.0));}if note.start==0 && note.continues_last_pattern {n["continuesLastPattern"]=json!(true);}}
            p.as_object_mut().unwrap().remove("instrument");
        }
    }
    canonical(out)
}
pub fn is_legacy(v: &Value) -> bool {
    let fmt = text(&v["format"]).to_lowercase();
    if fmt == "chippedbox" {
        return false;
    }
    let markers = array(&v["channels"]).iter().any(|c| {
        array(&c["instruments"])
            .iter()
            .any(|i| i["type"] == "pulse" || i["type"] == "vrc6" || !i["noiseType"].is_null())
    });
    (fmt.is_empty() || fmt == "beepbox")
        && v["masterGain"].is_null()
        && (num(&v["version"], 0.) <= 6.
            || markers
            || (num(&v["version"], 0.) >= 10.
                && array(&v["channels"]).iter().any(|c| {
                    array(&c["instruments"])
                        .iter()
                        .any(|i| i["effect"].is_string() || i["chorus"].is_string())
                })))
}
fn import_instrument(
    v: &Value,
    drum: bool,
    raw: bool,
    wide_mixer: bool,
    losses: &mut Vec<String>,
    path: &str,
) -> Instrument {
    let ext = &v["chippedbox"];
    for m in array(&ext["modulators"]) {
        if matches!(
            m["target"].as_str(),
            Some("period_offset" | "hi_period_offset")
        ) {
            losses.push(format!(
                "{path}: retired modulation target {} dropped",
                text(&m["target"])
            ));
        }
    }
    let mut device = registry()
        .devices
        .iter()
        .find(|d| {
            d.json["name"] == ext["type"]
                || d.json["importNames"]
                    .as_array()
                    .is_some_and(|a| a.contains(&ext["type"]))
        })
        .map(|d| d.key)
        .unwrap_or(0);
    if device == 0 {
        let found = registry()
            .devices
            .iter()
            .find(|d| array(&d.json["importTypes"]).contains(&v["type"]));
        device = found.map(|d| d.key).unwrap_or(if drum { 3 } else { 1 });
        if found.is_none() && !text(&v["type"]).is_empty() {
            losses.push(format!(
                "{path}: unsupported instrument {}; approximated as {}",
                text(&v["type"]),
                if drum { "noise" } else { "chip" }
            ));
        }
    }
    let mut i = Instrument {
        state: DeviceState::new(device),
        ..Instrument::default()
    };
    for u in &registry()
        .devices
        .iter()
        .find(|d| d.key == device)
        .unwrap()
        .params
    {
        let p = registry().params.iter().find(|p| p.id == u.param).unwrap();
        if matches!(p.id.as_str(),"volume"|"pan") {continue;}
        if p.kind == "mods"
            && ext["type"].is_null()
            && v["pulseWidth"].is_number()
            && registry()
                .devices
                .iter()
                .any(|d| d.key == device && d.json["duties"].is_array())
        {
            let d = registry().devices.iter().find(|d| d.key == device).unwrap();
            let duties: Vec<f64> = array(&d.json["duties"])
                .iter()
                .map(|v| num(v, 0.))
                .collect();
            let value = nearest(&duties, num(&v["pulseWidth"], 0.)) as i32;
            let _ = i.state.set(
                "modulators",
                ParamValue::Mods(vec![crate::Modulator {
                    target: 1,
                    clock: crate::ModClock::Time(16667),
                    shape: crate::ModShape::Drawn {
                        values: vec![value],
                        loop_start: None,
                        release: None,
                    },
                }]),
            );
            continue;
        }
        let exact = binding(p, device, false).unwrap();
        // Like BeepBox, an effect that is not listed is off whatever its key holds.
        if let (Some(effect), Some(listed)) = (&exact.effect, v["effects"].as_array()) {
            if !listed.iter().any(|e| text(e) == effect) {
                continue;
            }
        }
        let mut b = exact.clone();
        let mut value = get(v, &b.key).clone();
        if value.is_null() {
            b = binding(p, device, true).unwrap_or_else(|| exact.clone());
            value = std::iter::once(&b.key)
                .chain(b.read_keys.iter())
                .chain(exact.read_keys.iter())
                .map(|k| get(v, k))
                .find(|x| !x.is_null() && (!x.is_number() || b.labels.is_empty()))
                .cloned()
                .unwrap_or(Value::Null);
            if let Some(target) = &b.envelope_target {
                if let Some(e) = array(&v["envelopes"]).iter().find(|e| {
                    text(&e["target"]) == target
                        && b.index
                            .map(|n| num(&e["index"], 0.) == n as f64)
                            .unwrap_or(true)
                }) {
                    value = e["envelope"].clone();
                }
            }
            if b.transform == "bbVolume" && raw && value.is_number() {
                value = json!((5. - round(-num(&value, 0.) * 7. / 25.).clamp(0., 5.)) * 20.);
            }
        }
        if let Some(value) = decode(&value, &b, p, device, losses, &format!("{path}.{}", b.key)) {
            let _ = i.set_param(&p.id, value);
            if b.transform == "firstPulseRatio" {
                if let cb_devices::Sanitize::SeqLen { len_param } = &p.sanitize {
                    let _ = i.state.set(len_param, ParamValue::Int(1));
                }
            }
        }
    }
    i.volume=if wide_mixer {round(num(&v["volume"],0.)).clamp(-25.,25.) as i32} else if ext["volume"].is_number() {crate::mixer::migrate_volume(round(num(&ext["volume"],0.)) as i32)} else if raw {round(num(&v["volume"],0.)).clamp(-25.,25.) as i32} else {crate::mixer::migrate_volume(round(5.-num(&v["volume"],100.)/20.).clamp(0.,5.) as i32)};
    i.pan=if wide_mixer {round(num(&v["pan"],50.)).clamp(0.,100.) as i32} else if ext["pan"].is_number() {crate::mixer::migrate_pan(round(num(&ext["pan"],4.)) as i32)} else {round(50.+num(&v["pan"],0.)/2.).clamp(0.,100.) as i32};
    let meta = &registry()
        .devices
        .iter()
        .find(|d| d.key == device)
        .unwrap()
        .json;
    if ext["type"].is_null() && !meta["importLoss"].is_null() {
        losses.push(format!("{path}: {}", text(&meta["importLoss"])));
    }
    if ext["type"].is_null() {
        for e in array(&v["effects"]) {
            let e = text(e);
            if !["panning", "vibrato", "transition type", "reverb", "pitch shift", "detune"].contains(&e) {
                losses.push(format!("{path}: unsupported effect {e}"));
            }
        }
        for k in [
            "eqFilter",
            "noteFilter",
            "spectrum",
            "harmonics",
            "customChipWave",
            "customFeedback",
        ] {
            if !array(&v[k]).is_empty() {
                losses.push(format!("{path}: {k} could not be imported"));
            }
        }
        for k in [
            "panDelay",
            "vibratoDepth",
            "vibratoDelay",
            "vibratoSpeed",
            "fadeInSeconds",
            "filterCutoffHz",
            "filterResonance",
        ] {
            if num(&v[k], 0.) != 0. {
                losses.push(format!("{path}: {k} could not be imported"));
            }
        }
        if !v["fadeOutTicks"].is_null() && num(&v["fadeOutTicks"], -1.) != -1. {
            losses.push(format!("{path}: fadeOutTicks could not be imported"));
        }
        if v["chord"].is_string() && v["chord"] != "arpeggio" {
            losses.push(format!(
                "{path}: chord {} approximated by legacy arpeggio",
                text(&v["chord"])
            ));
        }
        for e in array(&v["envelopes"]) {
            if !["operatorAmplitude", "feedbackAmplitude"].contains(&text(&e["target"])) {
                losses.push(format!(
                    "{path}: envelope target {} could not be imported",
                    text(&e["target"])
                ));
            }
        }
    }
    i
}
pub fn import(v: &Value) -> (Song, Vec<String>) {
    let mut losses = vec![];
    let synth_hint = text(&v["format"]).eq_ignore_ascii_case("beepbox")
        && !v["name"].is_null()
        && array(&v["channels"]).iter().any(|c| {
            array(&c["instruments"])
                .iter()
                .any(|i| num(&i["volume"], 1.) < 0.)
        });
    if is_legacy(v) && !synth_hint {
        let mut song=Song::from_legacy(crate::legacy::Song::from_json(v));for (ci,c) in song.channels.iter_mut().enumerate(){c.name=v["channels"][ci]["name"].as_str().unwrap_or("").chars().take(15).collect();c.number=channel_number(&v["channels"][ci],&c.name);}song.octave=v["keyOctave"].as_i64().unwrap_or(0).clamp(-2,2) as i32;song.name=v["name"].as_str().filter(|s| !s.is_empty()).unwrap_or("Untitled").chars().take(64).collect();song.author=v["author"].as_str().filter(|s| !s.is_empty()).unwrap_or("Author").chars().take(64).collect();song.scale=crate::scales::json(text(&v["scale"])).unwrap_or(song.scale);return (song, losses);
    }
    let mut normalized = if v.is_object() { v.clone() } else { json!({}) };
    let fmt = text(&v["format"]).to_lowercase();
    let raw = [
        "jummbox",
        "midbox",
        "synthbox",
        "goldbox",
        "paandorasbox",
        "ultrabox",
        "slarmoosbox",
        "abyssbox",
        "dogebox2",
    ]
    .contains(&fmt.as_str())
        || !v["masterGain"].is_null()
        || synth_hint;
    let modern = fmt != "beepbox"
        || num(&v["version"], 9.) >= 7.
        || !v["masterGain"].is_null()
        || synth_hint;
    let channels: Vec<_> = array(&v["channels"])
        .iter()
        .enumerate()
        .filter_map(|(ci, c)| {
            if c["type"] == "mod" {
                losses.push(format!("channel {}: mod channel skipped", ci + 1));
                None
            } else {
                Some(c.clone())
            }
        })
        .collect();
    let drum = |ci: usize, c: &Value| c["type"] == "drum" || (c["type"].is_null() && ci >= 3);
    let ordered: Vec<_> = channels
        .iter()
        .enumerate()
        .filter(|(ci, c)| !drum(*ci, c))
        .chain(channels.iter().enumerate().filter(|(ci, c)| drum(*ci, c)))
        .map(|(_, c)| c.clone())
        .collect();
    if ordered.is_empty() {
        // Import fallback preserves historical defaults, independently of the
        // fresh-song constructor's explicit chorus none policy.
        let mut song=Song::from_legacy(crate::legacy::Song::default());for (ci,c) in song.channels.iter_mut().enumerate(){c.name=v["channels"][ci]["name"].as_str().unwrap_or("").chars().take(15).collect();c.number=channel_number(&v["channels"][ci],&c.name);}song.octave=v["keyOctave"].as_i64().unwrap_or(0).clamp(-2,2) as i32;song.name=v["name"].as_str().filter(|s| !s.is_empty()).unwrap_or("Untitled").chars().take(64).collect();song.author=v["author"].as_str().filter(|s| !s.is_empty()).unwrap_or("Author").chars().take(64).collect();song.scale=crate::scales::json(text(&v["scale"])).unwrap_or(song.scale);return (song, losses);
    }
    let mut nc = vec![];
    for (ci, c) in ordered.iter().enumerate() {
        let mut c = c.clone();
        if c["type"].is_null() {
            c["type"] = json!(if ci < 3 { "pitch" } else { "drum" });
        }
        c["octaveScrollBar"] = json!(num(&c["octaveScrollBar"], 2.) + if modern { 1. } else { 0. });
        c["instruments"] = json!(array(&c["instruments"])
            .iter()
            .map(|_| json!({"type":if c["type"]=="drum"{"noise"}else{"chip"}}))
            .collect::<Vec<_>>());
        c["patterns"] = json!(array(&c["patterns"])
            .iter()
            .map(|p| {
                let mut p = p.clone();
                if p["instrument"].is_null() {
                    p["instrument"] = array(&p["instruments"])
                        .first()
                        .cloned()
                        .unwrap_or(json!(1));
                }
                p["notes"] = json!(array(&p["notes"])
                    .iter()
                    .filter(|n| n["forMod"] != true)
                    .map(|n| {
                        let mut n = n.clone();
                        n["points"] = json!(array(&n["points"])
                            .iter()
                            .filter(|p| p["forMod"] != true)
                            .cloned()
                            .collect::<Vec<_>>());
                        n
                    })
                    .collect::<Vec<_>>());
                p
            })
            .collect::<Vec<_>>());
        nc.push(c);
    }
    normalized["channels"] = json!(nc);
    normalized["scale"] = match text(&v["scale"]) {
        "strange" => json!("enigma"),
        "double harmonic :)" => json!("dbl harmonic :)"),
        "double harmonic :(" => json!("dbl harmonic :("),
        "major" | "Major" => json!("normal :)"),
        "minor" | "Minor" => json!("normal :("),
        "chromatic" | "Free" => json!("expert"),
        _ => v["scale"].clone(),
    };
    let source_ticks = num(&v["ticksPerBeat"], 4.);
    let target_ticks = if [3., 4., 6., 8., 12., 24.].contains(&source_ticks) {
        source_ticks
    } else {
        8.
    };
    normalized["ticksPerBeat"] = json!(target_ticks);
    if source_ticks > 0. && source_ticks != target_ticks {
        for c in normalized["channels"].as_array_mut().unwrap() {
            for p in c["patterns"].as_array_mut().unwrap() {
                for n in p["notes"].as_array_mut().unwrap() {
                    for p in n["points"].as_array_mut().unwrap() {
                        p["tick"] = json!(round(num(&p["tick"], 0.) * target_ticks / source_ticks));
                    }
                }
            }
        }
    }
    if v["reverb"].is_null() {
        let reverbs: Vec<_> = ordered
            .iter()
            .flat_map(|c| {
                array(&c["instruments"])
                    .iter()
                    .map(|i| num(&i["reverb"], 0.))
            })
            .collect();
        let reverb = round(reverbs.first().copied().unwrap_or(0.) * 3. / 100.).clamp(0., 3.);
        normalized["reverb"] = json!(reverb);
        if reverbs.iter().any(|n| round(n * 3. / 100.) != reverb) {
            losses.push("per-instrument reverb approximated by shared song reverb".into());
        }
    }
    let mut song = Song::from_legacy(crate::legacy::Song::from_json(&normalized));
    song.scale=crate::scales::json(text(&v["scale"])).unwrap_or(song.scale);
    if let Some(grid)=v["rhythm"].as_i64().filter(|n|[3,4,6,8,12,24].contains(n)) {song.rhythm=grid as i32;}
    if let Some(voice)=v["voicePartsPerBeat"].as_i64().filter(|n|[3,4,6,8,12,24].contains(n)) {song.voice_parts_per_beat=voice as i32;}
    // Retired nesFilter JSON properties are intentionally ignored.
    if let Some(bpm) = v["beatsPerMinute"].as_f64().filter(|n| n.is_finite()) {
        song.bpm = cb_devices::song::centi_from_bpm(bpm).unwrap();
        let actual = song.beats_per_minute();
        if bpm != actual {
            let clamped = !(cb_devices::song::BPM_MIN_CENTI as f64
                ..=cb_devices::song::BPM_MAX_CENTI as f64)
                .contains(&(bpm * 100.0).round());
            losses.push(format!(
                "tempo {bpm} BPM {} to {actual} BPM",
                if clamped { "clamped" } else { "rounded" }
            ));
        }
    }
    if fmt == "chippedbox" {
        song.loop_start = num(&v["introBars"], song.loop_start as f64) as i32;
        song.loop_length = num(&v["loopBars"], song.loop_length as f64) as i32;
        for (ci, c) in song.channels.iter_mut().enumerate() {
            for (pi, p) in c.patterns.iter_mut().enumerate() {
                p.instrument = num(
                    &normalized["channels"][ci]["patterns"][pi]["instrument"],
                    1.,
                ) as i32
                    - 1;
                p.notes = array(&normalized["channels"][ci]["patterns"][pi]["notes"])
                    .iter()
                    .filter(|n| array(&n["points"]).len() >= 2 && !array(&n["pitches"]).is_empty())
                    .map(|n| {
                        let points = array(&n["points"]);
                        let start = num(&points[0]["tick"], 0.) as i32;
                        let end = num(&points.last().unwrap()["tick"], 0.) as i32;
                        crate::Note {
                            continues_last_pattern: start==0 && n["continuesLastPattern"]==true,
                            instrument: if v["perNoteInstruments"]==true {Some((num(&n["instrument"],1.) as i32-1).max(0))} else {None},
                            pitches: array(&n["pitches"])
                                .iter()
                                .map(|n| round(num(n, 0.)) as i32)
                                .collect(),
                            start: start*24/target_ticks as i32,
                            end: end*24/target_ticks as i32,
                            pins: points
                                .iter()
                                .map(|p| crate::NotePin {
                                    interval: round(num(&p["pitchBend"], 0.)) as i32,
                                    time: (num(&p["tick"], 0.) as i32 - start)*24/target_ticks as i32,
                                    volume: (round(num(&p["volume"], 0.) * 15. / 100.) as i32)
                                        .clamp(0, 15),
                                })
                                .collect(),
                        }
                    })
                    .collect();
            }
        }
    }
    for (ci, c) in song.channels.iter_mut().enumerate() {
        for (ii, i) in c.instruments.iter_mut().enumerate() {
            *i = import_instrument(
                &ordered[ci]["instruments"][ii],
                ci >= song.pitch_channel_count as usize,
                raw,
                v["mixerVersion"]==1,
                &mut losses,
                &format!("channel {} instrument {}", ci + 1, ii + 1),
            );
        }
    }
    for (ci,c) in song.channels.iter_mut().enumerate(){c.name=v["channels"][ci]["name"].as_str().unwrap_or("").chars().take(15).collect();c.number=channel_number(&v["channels"][ci],&c.name);}song.octave=v["keyOctave"].as_i64().unwrap_or(0).clamp(-2,2) as i32;song.name=v["name"].as_str().filter(|s| !s.is_empty()).unwrap_or("Untitled").chars().take(64).collect();song.author=v["author"].as_str().filter(|s| !s.is_empty()).unwrap_or("Author").chars().take(64).collect();
    if !v["samples"].is_null() {
        match serde_json::from_value::<Vec<crate::SampleEntry>>(v["samples"].clone()) {
            Ok(entries) if crate::validate_samples(&entries) => song.samples = entries,
            _ => losses.push("invalid sample bank skipped".into()),
        }
    }
    if v["format"] != "ChippedBox" {
        if !text(&v["name"]).is_empty() {

        }
        if v["samples"].is_null() && !array(&v["customSamples"]).is_empty() {
            song.samples = crate::samples::import_list(
                &array(&v["customSamples"])
                    .iter()
                    .map(|s| text(s).to_owned())
                    .collect::<Vec<_>>(),
                &mut losses,
            );
        }

    }
    let layered=v["layeredInstruments"]==true;
    let per_pattern=v["patternInstruments"].as_bool().unwrap_or(true);
    song.instrument_mode=if v["perNoteInstruments"]==true && fmt=="chippedbox" {4} else if layered {if per_pattern {2} else {3}} else if per_pattern {1} else {0};
    for (ci,c) in song.channels.iter_mut().enumerate() {
        let count=array(&ordered[ci]["instruments"]).len().max(1).min(if song.instrument_mode==4 || per_pattern {10} else if layered {4} else {1});
        c.instruments.truncate(count);
        for (pi,p) in c.patterns.iter_mut().enumerate() {
            let raw=array(&ordered[ci]["patterns"][pi]["instruments"]);
            let mut list=vec![];
            for v in raw {let i=(num(v,1.) as i32-1).clamp(0,count as i32-1);if !list.contains(&i) {list.push(i);}}
            if list.is_empty() {list.push(p.instrument.clamp(0,count as i32-1));}
            list.truncate(if layered&&per_pattern {4} else {1});
            if song.instrument_mode==4 {for n in &mut p.notes {n.instrument=Some(n.instrument.unwrap_or(0).clamp(0,count as i32-1));}}
            p.instrument=list[0];p.instruments=if list.len()>1 {list} else {vec![]};
        }
    }
    song.instruments_per_channel=song.channels.iter().map(|c|c.instruments.len() as i32).max().unwrap_or(1);
    let mut unique = vec![];
    for l in losses {
        if !unique.contains(&l) {
            unique.push(l);
        }
    }
    (song, unique)
}

fn write_modulators(mods: &[Modulator]) -> Value {
    json!(mods
        .iter()
        .map(|m| {
            let t = registry()
                .mod_targets
                .iter()
                .find(|t| t.key == m.target)
                .unwrap();
            // Frame clock: 16.667 ms (NTSC) unless the module's engine frame differs.
            let clock = match m.clock {
                ModClock::Time(_) if cb_devices::mod_targets::honoured_frame_us(&m.clock) != 16667 => json!({"time_ms": cb_devices::mod_targets::honoured_frame_us(&m.clock) as f64 / 1000.0}),
                _ => json!({"time_ms":16.667}),
            };
            let mut v = json!({"target":t.id,"clock":clock});
            match &m.shape {
                ModShape::Preset(n) => v["preset"] = json!(n),
                ModShape::Drawn {
                    values,
                    loop_start,
                    release,
                } => {
                    v["values"] = json!(values);
                    if let Some(n) = loop_start {
                        v["loop"] = json!(n)
                    }
                    if let Some(n) = release {
                        v["release"] = json!(n)
                    }
                }
            }
            v
        })
        .collect::<Vec<_>>())
}
fn read_modulators(v: &Value, device: u16) -> Vec<Modulator> {
    let mods = array(v)
        .iter()
        .take(256)
        .filter_map(|v| {
            let target = registry()
                .mod_targets
                .iter()
                .find(|t| v["target"] == t.id)?
                .key;
            let c = &v["clock"];
            let clock = if let Some(n) = c["ticks"].as_u64() {
                ModClock::Tick(n.clamp(1, 16) as u8)
            } else {
                let ms = c["time_ms"].as_f64().filter(|n| n.is_finite() && *n > 0.)?;
                ModClock::Time((ms * 1000.).round().clamp(1., u32::MAX as f64) as u32)
            };
            let marker = |key: &str| v[key].as_u64().and_then(|n| u8::try_from(n).ok());
            let shape = if let Some(n) = v["preset"].as_u64() {
                ModShape::Preset(u8::try_from(n).ok()?)
            } else {
                ModShape::Drawn {
                    values: array(&v["values"])
                        .iter()
                        .take(64)
                        .map(|n| {
                            n.as_i64()
                                .unwrap_or(0)
                                .clamp(i32::MIN as i64, i32::MAX as i64)
                                as i32
                        })
                        .collect(),
                    loop_start: marker("loop"),
                    release: marker("release"),
                }
            };
            Some(Modulator {
                target,
                clock,
                shape,
            })
        })
        .collect();
    cb_devices::mod_targets::sanitize(device, mods)
}

#[cfg(test)]
mod modulator_json_tests {
    use super::*;
    #[test]
    fn malformed_modulators_are_bounded_and_canonical() {
        let bad = json!([{}, {"target":"unknown","clock":{"ticks":1}},
 {"target":"pitch_coarse","clock":{"ticks":999},"values":[-999,999],"loop":255,"release":2},
 {"target":"pitch_coarse","clock":{"ticks":1},"values":[0]},
 {"target":"volume4","clock":{"time_ms":-1},"values":[15]},
 {"target":"duty","clock":{"time_ms":0.00001},"values":[]}]);
        let mods = read_modulators(&bad, 4);
        assert_eq!(mods.len(), 2);
        assert_eq!(
            mods[0],
            Modulator {
                target: 1,
                clock: ModClock::Time(1),
                shape: ModShape::Drawn {
                    values: vec![3],
                    loop_start: None,
                    release: None
                }
            }
        );
        assert_eq!(
            mods[1],
            Modulator {
                target: 3,
                clock: ModClock::Tick(16),
                shape: ModShape::Drawn {
                    values: vec![-8, 8],
                    loop_start: None,
                    release: None
                }
            }
        );
        let mut canonical = mods.clone();
        for m in &mut canonical {
            m.clock = ModClock::Time(16667);
        }
        assert_eq!(read_modulators(&write_modulators(&mods), 4), canonical);
        assert!(read_modulators(&bad, 1).is_empty());
    }
}

#[cfg(test)]
mod tempo_range_tests {
    use super::*;
    #[test]
    fn tempo_one_bpm_round_trips_and_clamps() {
        let mut song = Song::from_base64(&Song::default().to_base64());
        for centi in [100u32, 150, 3000, 15100, 99999] {
            song.bpm = centi;
            let (back, losses) = import(&export(&song, false, 1, false));
            assert_eq!(back.bpm, centi);
            assert!(losses.iter().all(|l| !l.contains("tempo")), "{losses:?}");
        }
        for (bpm, centi) in [(0.5, 100u32), (0.0, 100), (-3.0, 100), (1000.0, 99999)] {
            let mut v = export(&song, false, 1, false);
            v["beatsPerMinute"] = json!(bpm);
            let (back, losses) = import(&v);
            assert_eq!(back.bpm, centi);
            assert!(losses.iter().any(|l| l.contains("clamped")));
        }
    }
}

/// A renamed channel's kept number (1-99), 0 otherwise; mirrors web json.ts.
fn channel_number(c: &Value, name: &str) -> u32 {
    let n = c["number"].as_f64().unwrap_or(0.0).round();
    if !name.is_empty() && n > 0.0 && n <= 99.0 { n as u32 } else { 0 }
}
