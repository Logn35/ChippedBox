// MIT. Frozen legacy JSON behavior, pending the JSON compatibility decision.
use super::*;
use crate::config as c;
use serde_json::{json, Value};
fn name(a: &[&str], i: i32) -> Value {
    a.get(i as usize).map(|s| json!(s)).unwrap_or(Value::Null)
}
fn idx(a: &[&str], v: &Value, default: i32) -> i32 {
    v.as_str()
        .and_then(|s| a.iter().position(|&x| x == s))
        .map(|i| i as i32)
        .unwrap_or(default)
}
fn num(v: &Value) -> f64 {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0.0)
}
fn int(v: &Value) -> i32 {
    num(v) as i32
}
fn round(v: f64) -> i32 {
    (v + 0.5).floor() as i32
}
fn array(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}
fn ratio(t: i32, i: i32) -> f64 {
    if t == 4 {
        (i.clamp(0, 7) + 1) as f64 / 16.0
    } else {
        [0.125, 0.25, 0.5, 0.75][i.clamp(0, 3) as usize]
    }
}
impl Song {
    // Legacy synth.ts:2265–2414: FM intentionally omits volume; pulse exports neutral effects.
    pub fn to_json(&self, intro: bool, loops: i32, outro: bool) -> Value {
        let channels:Vec<Value>=self.channels.iter().enumerate().map(|(ci,
ch)|{
let drum=ci>=self.pitch_channel_count as usize;
let instruments:Vec<Value>=ch.instruments.iter().map(|i|{
let mut v=if drum {
json!({
"type":"noise",
"volume":(5-i.volume)*20,
"noiseType":name(c::noise_type_names,
i.noise_type),
"wave":if i.noise_type==1{
name(c::noise_mode_names,
i.noise_mode)}
else{
name(c::drum_names,
i.wave)}
,
"nesAccurate":i.pulse_nes_accurate,
"transition":name(c::transition_names,
i.transition)}
)}
else if i.instrument_type==1 {
json!({
"type":"FM",
"transition":name(c::transition_names,
i.transition),
"effect":name(c::effect_names,
i.effect),
"algorithm":name(c::operator_algorithm_names,
i.algorithm),
"feedbackType":name(c::operator_feedback_names,
i.feedback_type),
"feedbackAmplitude":i.feedback_amplitude,
"feedbackEnvelope":name(c::operator_envelope_names,
i.feedback_envelope),
"operators":i.operators.iter().map(|o|json!({
"frequency":name(c::operator_frequency_names,
o.frequency),
"amplitude":o.amplitude,
"envelope":name(c::operator_envelope_names,
o.envelope)}
)).collect::<Vec<_>>()}
)}
else if i.instrument_type>=3{
let duty:Vec<f64>=i.pulse_sequence.iter().take(i.pulse_steps as usize).map(|v|(ratio(i.instrument_type,
*v)*10000000.0+0.5).floor()/100000.0).collect();
json!({
"type":name(c::instrument_type_names,
i.instrument_type),
"volume":(5-i.volume)*20,
"wave":if i.pulse_waveform==1{
if i.instrument_type==4{
"sawtooth"}
else{
"triangle"}
}
else{
"pulse"}
,
"pulseWidth":duty.first(),
"steps":i.pulse_steps,
"dutyCycle":duty,
"volumeSteps":i.pulse_volume_steps,
"volumeSequence":i.pulse_volume_sequence.iter().take(i.pulse_volume_steps as usize).collect::<Vec<_>>(),
"pitchSteps":i.pulse_pitch_steps,
"pitchSequence":i.pulse_pitch_sequence.iter().take(i.pulse_pitch_steps as usize).map(|v|(*v-8)as f64/8.0).collect::<Vec<_>>(),
"hiPitchSteps":i.pulse_hi_pitch_steps,
"hiPitchSequence":i.pulse_hi_pitch_sequence.iter().take(i.pulse_hi_pitch_steps as usize).map(|v|v-12).collect::<Vec<_>>(),
"dutyTickMs":c::pulse_tick_ms_options.get(i.pulse_duty_tick as usize).unwrap_or(&16.0),
"volumeTickMs":c::pulse_tick_ms_options.get(i.pulse_volume_tick as usize).unwrap_or(&16.0),
"pitchTickMs":c::pulse_tick_ms_options.get(i.pulse_pitch_tick as usize).unwrap_or(&16.0),
"hiPitchTickMs":c::pulse_tick_ms_options.get(i.pulse_hi_pitch_tick as usize).unwrap_or(&16.0),
"nesAccurate":i.pulse_nes_accurate,
"transition":"seamless",
"filter":"none",
"chorus":"union",
"effect":"none"}
)}
else{
json!({
"type":"chip",
"volume":(5-i.volume)*20,
"wave":name(c::wave_names,
i.wave),
"transition":name(c::transition_names,
i.transition),
"filter":name(c::filter_names,
i.filter),
"chorus":name(c::chorus_names,
i.chorus),
"effect":name(c::effect_names,
i.effect)}
)}
;
v["pan"]=json!((i.pan-4)*25);
if i.muted{
v["muted"]=json!(true)}
v}
).collect();
let patterns:Vec<Value>=ch.patterns.iter().map(|p|json!({
"instrument":p.instrument+1,
"notes":p.notes.iter().map(|n|json!({
"pitches":n.pitches,
"points":n.pins.iter().map(|pin|json!({
"tick":pin.time.saturating_add(n.start),
"pitchBend":pin.interval,
"volume":round(pin.volume as f64*100.0/3.0)}
)).collect::<Vec<_>>()}
)).collect::<Vec<_>>()}
)).collect();
let mut sequence=vec![];
let mut push=|a:i32,
b:i32|{
for j in a.max(0)..b.min(4096){
sequence.push(ch.bars.get(j as usize).map(|v|json!(v)).unwrap_or(Value::Null))}
}
;
if intro{
push(0,
self.loop_start)}
for _ in 0..loops.clamp(0,
4096){
push(self.loop_start,
self.loop_start+self.loop_length)}
if outro{
push(self.loop_start+self.loop_length,
self.bar_count)}
json!({
"type":if drum{
"drum"}
else{
"pitch"}
,
"octaveScrollBar":ch.octave,
"instruments":instruments,
"patterns":patterns,
"sequence":sequence}
)}
).collect();

        let mut result = json!({"format":"BeepBox","version":15,"scale":name(c::scale_names,self.scale),"key":name(c::key_names,self.key),"introBars":self.loop_start,"loopBars":self.loop_length,"beatsPerBar":self.beats_per_bar,"ticksPerBeat":self.parts_per_beat,"beatsPerMinute":self.beats_per_minute(),"reverb":self.reverb,"channels":channels}); // Undefined table lookups are omitted by JSON.stringify.
        if result["scale"].is_null() {
            result.as_object_mut().unwrap().remove("scale");
        }
        if result["key"].is_null() {
            result.as_object_mut().unwrap().remove("key");
        }
        result
    }
    pub fn from_json(v: &Value) -> Self {
        let mut s = Self::default();
        if v.is_null() {
            return s;
        }
        s.scale = idx(c::scale_names, &v["scale"], 11);
        if v["scale"] == "romani :)" {
            s.scale = 8
        }
        if v["scale"] == "romani :(" {
            s.scale = 9
        }
        if v["key"].is_number() {
            s.key = 11 - ((num(&v["key"]) + 1200.0) as u32 % 12) as i32
        } else if let Some(k) = v["key"].as_str() {
            let mut chars = k.chars();
            let base = match chars.next().unwrap_or(' ').to_ascii_uppercase() {
                'C' => 11,
                'D' => 9,
                'E' => 7,
                'F' => 6,
                'G' => 4,
                'A' => 2,
                'B' => 0,
                _ => 11,
            };
            let off = match chars.next() {
                Some('#' | '\u{266f}') => -1,
                Some('b' | '\u{266d}') => 1,
                _ => 0,
            };
            s.key = (base + off + 12) % 12
        }
        if !v["beatsPerMinute"].is_null() {
            s.tempo =
                round(4.0 + 9.0 * (int(&v["beatsPerMinute"]) as f64 / 120.0).log2()).clamp(0, 14)
        }
        if !v["reverb"].is_null() {
            s.reverb = int(&v["reverb"]).clamp(0, 3)
        }
        if !v["beatsPerBar"].is_null() {
            s.beats_per_bar = int(&v["beatsPerBar"]).clamp(1, 16)
        }
        if !v["ticksPerBeat"].is_null() {
            s.parts_per_beat = int(&v["ticksPerBeat"]);
            if ![3, 4, 6, 8, 12, 24].contains(&s.parts_per_beat) {
                s.parts_per_beat = 8
            }
        }
        let channels = array(&v["channels"]);
        s.instruments_per_channel = channels
            .iter()
            .map(|c| array(&c["instruments"]).len())
            .max()
            .unwrap_or(1)
            .clamp(1, 1024) as i32;
        s.patterns_per_channel = channels
            .iter()
            .map(|c| array(&c["patterns"]).len())
            .max()
            .unwrap_or(1)
            .clamp(1, 1024) as i32;
        s.bar_count = channels
            .iter()
            .map(|c| array(&c["sequence"]).len())
            .max()
            .unwrap_or(1)
            .clamp(1, 4096) as i32;
        if !v["introBars"].is_null() {
            s.loop_start = int(&v["introBars"]).clamp(0, s.bar_count - 1)
        }
        if !v["loopBars"].is_null() {
            s.loop_length = int(&v["loopBars"]).clamp(1, s.bar_count - s.loop_start)
        }
        s.pitch_channel_count = 0;
        s.drum_channel_count = 0;
        for (ci, cv) in channels.iter().take(64).enumerate() {
            let drum = if cv["type"].is_null() {
                ci >= 3
            } else {
                cv["type"] == "drum"
            };
            if drum {
                s.drum_channel_count += 1
            } else {
                s.pitch_channel_count += 1
            }
            if ci >= s.channels.len() {
                s.channels.push(Channel::default())
            }
            let ch = &mut s.channels[ci];
            if !cv["octaveScrollBar"].is_null() {
                ch.octave = int(&cv["octaveScrollBar"]).clamp(0, 6)
            }
            ch.instruments
                .resize(s.instruments_per_channel as usize, Instrument::default());
            ch.patterns
                .resize(s.patterns_per_channel as usize, Pattern::default());
            ch.bars = vec![0; s.bar_count as usize];
            for (ii, i) in ch.instruments.iter_mut().enumerate() {
                let iv = &cv["instruments"][ii];
                read_json_instrument(i, iv, drum)
            }
            for (pi, p) in ch.patterns.iter_mut().enumerate() {
                let pv = &cv["patterns"][pi];
                if pv.is_null() {
                    continue;
                }
                p.instrument = (int(&pv["instrument"]) - 1).clamp(0, s.instruments_per_channel - 1);
                let mut clock = 0;
                for nv in array(&pv["notes"])
                    .iter()
                    .take((s.beats_per_bar * s.parts_per_beat) as usize)
                {
                    if array(&nv["pitches"]).is_empty() || array(&nv["points"]).len() < 2 {
                        continue;
                    }
                    let mut n = Note::default();
                    for pitch in array(&nv["pitches"]) {
                        let x = int(pitch);
                        if !n.pitches.contains(&x) {
                            n.pitches.push(x)
                        }
                        if n.pitches.len() == 4 {
                            break;
                        }
                    }
                    let mut nc = clock;
                    let mut start_interval = 0;
                    for point in array(&nv["points"]) {
                        if point["tick"].is_null() {
                            continue;
                        }
                        let time = int(&point["tick"]);
                        let interval = int(&point["pitchBend"]);
                        let volume = if point["volume"].is_null() {
                            3
                        } else {
                            round(int(&point["volume"]) as f64 * 3.0 / 100.0).clamp(0, 3)
                        };
                        if time > s.beats_per_bar * s.parts_per_beat {
                            continue;
                        }
                        if n.pins.is_empty() {
                            if time < nc {
                                continue;
                            }
                            n.start = time;
                            start_interval = interval
                        } else if time <= nc {
                            continue;
                        }
                        nc = time;
                        n.pins.push(NotePin {
                            interval: interval - start_interval,
                            time: time - n.start,
                            volume,
                        })
                    }
                    if n.pins.len() < 2 {
                        continue;
                    }
                    n.end = n.pins.last().unwrap().time + n.start;
                    let max = if drum { 15 } else { 84 };
                    for x in &mut n.pitches {
                        *x += start_interval
                    }
                    n.pitches.retain(|x| (0..=max).contains(x));
                    if n.pitches.is_empty() {
                        continue;
                    }
                    let low = *n.pitches.iter().min().unwrap();
                    let high = *n.pitches.iter().max().unwrap();
                    let mut k = 0;
                    while k < n.pins.len() {
                        n.pins[k].interval = n.pins[k].interval.clamp(-low, max - high);
                        if k >= 2
                            && n.pins[k].interval == n.pins[k - 1].interval
                            && n.pins[k].interval == n.pins[k - 2].interval
                            && n.pins[k].volume == n.pins[k - 1].volume
                            && n.pins[k].volume == n.pins[k - 2].volume
                        {
                            n.pins.remove(k - 1);
                        } else {
                            k += 1
                        }
                    }
                    clock = n.end;
                    p.notes.push(n)
                }
            }
            for (j, b) in ch.bars.iter_mut().enumerate() {
                *b = (int(&cv["sequence"][j]) as u32).min(s.patterns_per_channel as u32) as i32
            }
        }
        s.channels.truncate(s.channel_count());
        s
    }
}
fn read_json_instrument(i: &mut Instrument, v: &Value, drum: bool) {
    let transition = if v["transition"].is_null() {
        &v["envelope"]
    } else {
        &v["transition"]
    };
    i.transition = if transition == "binary" {
        0
    } else {
        idx(c::transition_names, transition, 1)
    };
    i.pan = if v["pan"].is_null() {
        4
    } else {
        round(4.0 + num(&v["pan"]) * 4.0 / 100.0).clamp(0, 8)
    };
    i.muted = v["muted"].as_bool().unwrap_or(false);
    i.instrument_type = idx(
        c::instrument_type_names,
        &v["type"],
        if drum { 2 } else { 0 },
    );
    if drum || i.instrument_type != 1 {
        i.volume = if v["volume"].is_null() {
            0
        } else {
            round(5.0 - int(&v["volume"]) as f64 / 20.0).clamp(0, 5)
        }
    }
    if drum {
        i.noise_type = idx(c::noise_type_names, &v["noiseType"], 0);
        i.noise_mode = idx(
            c::noise_mode_names,
            &v["wave"],
            idx(c::noise_mode_names, &v["noise"], 1),
        );
        i.pulse_nes_accurate = v["nesAccurate"].as_bool().unwrap_or(false);
        i.wave = idx(c::drum_names, &v["wave"], 1);
        return;
    }
    i.effect = idx(c::effect_names, &v["effect"], 0);
    if i.instrument_type == 1 {
        i.algorithm = idx(c::operator_algorithm_names, &v["algorithm"], 0);
        i.feedback_type = idx(c::operator_feedback_names, &v["feedbackType"], 0);
        i.feedback_amplitude = int(&v["feedbackAmplitude"]).clamp(0, 15);
        i.feedback_envelope = idx(c::operator_envelope_names, &v["feedbackEnvelope"], 0);
        for (j, o) in i.operators.iter_mut().enumerate() {
            let ov = &v["operators"][j];
            o.frequency = idx(c::operator_frequency_names, &ov["frequency"], 0);
            o.amplitude = int(&ov["amplitude"]).clamp(0, 15);
            o.envelope = idx(c::operator_envelope_names, &ov["envelope"], 0)
        }
        return;
    }
    i.filter = match v["filter"].as_str() {
        Some("sustain sharp") => 1,
        Some("sustain medium") => 2,
        Some("sustain soft") => 3,
        Some("decay sharp") => 4,
        _ => idx(c::filter_names, &v["filter"], 0),
    };
    i.chorus = idx(c::chorus_names, &v["chorus"], 0);
    if i.instrument_type == 0 {
        i.wave = idx(c::wave_names, &v["wave"], 1);
        return;
    }
    i.pulse_waveform = if i.instrument_type == 4 {
        (v["wave"] == "sawtooth" || v["wave"] == "saw") as i32
    } else {
        (v["wave"] == "triangle") as i32
    };
    i.pulse_steps = if v["steps"].is_null() {
        64
    } else {
        int(&v["steps"]).clamp(1, 64)
    };
    i.pulse_volume_steps = if v["volumeSteps"].is_null() {
        i.pulse_steps
    } else {
        int(&v["volumeSteps"]).clamp(1, 64)
    };
    i.pulse_pitch_steps = if v["pitchSteps"].is_null() {
        i.pulse_steps
    } else {
        int(&v["pitchSteps"]).clamp(1, 64)
    };
    i.pulse_hi_pitch_steps = if v["hiPitchSteps"].is_null() {
        i.pulse_steps
    } else {
        int(&v["hiPitchSteps"]).clamp(1, 64)
    };
    i.pulse_nes_accurate = v["nesAccurate"].as_bool().unwrap_or(false);
    for (key, tick) in [
        ("dutyTickMs", &mut i.pulse_duty_tick),
        ("volumeTickMs", &mut i.pulse_volume_tick),
        ("pitchTickMs", &mut i.pulse_pitch_tick),
        ("hiPitchTickMs", &mut i.pulse_hi_pitch_tick),
    ] {
        *tick = if v[key].is_null() {
            13
        } else {
            let ms = num(&v[key]);
            c::pulse_tick_ms_options
                .iter()
                .enumerate()
                .min_by(|a, b| (a.1 - ms).abs().total_cmp(&(b.1 - ms).abs()))
                .map(|x| x.0 as i32)
                .unwrap_or(13)
        }
    }
    let pick = |mut x: f64| {
        if x > 1.0 {
            x /= 100.0
        }
        let range = if i.instrument_type == 4 { 8 } else { 4 };
        (0..range)
            .min_by(|&a, &b| {
                (ratio(i.instrument_type, a) - x)
                    .abs()
                    .total_cmp(&(ratio(i.instrument_type, b) - x).abs())
            })
            .unwrap_or(range - 1)
    };
    for j in 0..64 {
        i.pulse_sequence[j] = if v["dutyCycle"].is_array() {
            pick(if v["dutyCycle"][j].is_null() {
                50.0
            } else {
                num(&v["dutyCycle"][j])
            })
        } else if !v["pulseWidth"].is_null() {
            pick(num(&v["pulseWidth"]))
        } else {
            if i.instrument_type == 4 {
                7
            } else {
                3
            }
        };
        i.pulse_volume_sequence[j] = if v["volumeSequence"][j].is_null() {
            15
        } else {
            int(&v["volumeSequence"][j]).clamp(0, 15)
        };
        i.pulse_pitch_sequence[j] =
            round((num(&v["pitchSequence"][j]).clamp(-1.0, 1.0) + 1.0) * 8.0);
        i.pulse_hi_pitch_sequence[j] = int(&v["hiPitchSequence"][j]).clamp(-12, 12) + 12;
    }
    i.wave = i.pulse_sequence[0];
}
