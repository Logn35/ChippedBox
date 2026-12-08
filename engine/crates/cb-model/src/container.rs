// MIT. v16 container. Header/pattern routines preserve the v15 bit layout.
use crate::bits::{decode, encode};
use crate::*;
use cb_devices::state::mixer;
fn needed(n: i32) -> i32 {
    let mut b = 0;
    while (1 << b) < n && b < 16 {
        b += 1
    }
    b
}
fn recent(d: bool, o: i32) -> Vec<i32> {
    (if d {
        vec![4, 6, 7, 2, 3, 8, 0, 10]
    } else {
        vec![12, 19, 24, 31, 36, 7, 0]
    })
    .into_iter()
    .map(|p| p + o)
    .collect()
}
fn front<T>(v: &mut Vec<T>, x: T, n: usize) {
    v.insert(0, x);
    v.truncate(n)
}
fn tag(s: &mut String, t: char, v: i32) {
    s.push(t);
    s.push(encode(v))
}
fn pair(s: &mut String, t: char, v: i32) {
    s.push(t);
    s.push(encode(v >> 6));
    s.push(encode(v & 63))
}
fn write_dpcm(b: &mut BitFieldWriter, keys: &[Option<crate::DpcmKey>]) {
    put(b, keys.len() as u32);
    for key in keys {
        b.write(1, key.is_some() as i32);
        if let Some(k) = key {
            let (entry, index, preset) = match k.sound { crate::SampleReference::Sound {entry,sound} => (entry,sound,false), crate::SampleReference::Preset {entry,preset} => (entry,preset,true) };
            put(b,entry); b.write(1,preset as i32); put(b,index);
            b.write(4,k.pitch as i32); b.write(4,k.quality as i32);
            put(b,((k.gain as i32 as u32)<<1)^((k.gain as i32 >>31) as u32));
            b.write(1,k.looped as i32); put(b,k.start.map_or(0,|n| n as u32+1));
            put(b,k.trim_start); b.write(1,k.trim_end.is_some() as i32); if let Some(n)=k.trim_end { put(b,n); }
        }
    }
}
fn read_dpcm(b: &mut BitFieldReader) -> Option<Vec<Option<crate::DpcmKey>>> {
    let count=get(b)? as usize; if count>85 { return None; }
    let mut keys=Vec::with_capacity(count);
    for _ in 0..count {
        keys.push(if b.read(1)==0 { None } else {
            let entry=get(b)?; let preset=b.read(1)!=0; let index=get(b)?;
            let pitch=b.read(4) as u8; let quality=b.read(4) as u8;
            let g=get(b)?; let gain=((g>>1) as i32)^-((g&1) as i32); if !(-1200..=1200).contains(&gain) { return None; }
            let looped=b.read(1)!=0; let start=get(b)?; if start>128 {return None;}
            let trim_start=get(b)?; let trim_end=if b.read(1)!=0 {Some(get(b)?)} else {None};
            Some(crate::DpcmKey {sound:if preset {crate::SampleReference::Preset {entry,preset:index}} else {crate::SampleReference::Sound {entry,sound:index}},pitch,quality,gain:gain as i16,looped,start:if start==0 {None} else {Some((start-1) as u8)},trim_start,trim_end})
        });
    }
    cb_devices::dpcm::valid(&keys).then_some(keys)
}
impl Song {
    fn header(&self) -> String {
        let mut s = String::from("fn");
        s.push(encode(self.pitch_channel_count));
        s.push(encode(self.drum_channel_count));
        tag(&mut s, 's', scales::legacy(self.scale));
        tag(&mut s, 'k', self.key);
        pair(&mut s, 'l', self.loop_start);
        pair(&mut s, 'e', self.loop_length - 1);
        tag(
            &mut s,
            't',
            cb_devices::song::nearest_legacy_tempo(self.bpm),
        );
        tag(&mut s, 'm', self.reverb);
        tag(&mut s, 'a', self.beats_per_bar - 1);
        pair(&mut s, 'g', self.bar_count - 1);
        tag(&mut s, 'j', self.patterns_per_channel - 1);
        tag(&mut s, 'i', self.instruments_per_channel - 1);
        tag(
            &mut s,
            'r',
            [3, 4, 6, 8, 12, 24]
                .iter()
                .position(|&v| v == self.parts_per_beat)
                .unwrap_or(1) as i32,
        );
        s.push('o');
        for c in &self.channels {
            s.push(encode(c.octave));
        }
        s
    }
    fn patterns(&self) -> String {
        let fine=self.fine_volume();let pin_bits=if fine {4} else {2};let divisor=if fine {1} else {5};
        let mut s = String::new();
        s.push('b');
        let mut b = BitFieldWriter::default();
        for c in &self.channels {
            for v in c.bars.iter().take(self.bar_count as usize) {
                b.write(needed(self.patterns_per_channel + 1), *v)
            }
        }
        s.push_str(&b.to_base64());
        s.push('p');
        b = BitFieldWriter::default();
        for (ci, c) in self.channels.iter().enumerate() {
            let d = ci >= self.pitch_channel_count as usize;
            let o = if d { 0 } else { c.octave * 12 };
            let mut last = if d { 4 } else { 12 } + o;
            let mut pitches = recent(d, o);
            let mut shapes: Vec<String> = vec![];
            for p in &c.patterns {
                b.write(needed(self.instruments_per_channel), p.instrument_list()[0]);
                b.write(1, (!p.notes.is_empty()) as i32);
                if p.notes.is_empty() {
                    continue;
                }
                let mut cur = 0;
                for n in &p.notes {
                    if n.start > cur {
                        b.write(2, 0);
                        b.write_part_duration(n.start - cur)
                    }
                    if n.pitches.is_empty() || n.pins.is_empty() {
                        continue;
                    }
                    let mut shape = BitFieldWriter::default();
                    for _ in 1..n.pitches.len() {
                        shape.write(1, 1)
                    }
                    if n.pitches.len() < 4 {
                        shape.write(1, 0)
                    }
                    shape.write_pin_count(n.pins.len() as i32 - 1);
                    shape.write(pin_bits, n.pins[0].volume/divisor);
                    let mut part = 0;
                    let start = n.pitches[0];
                    let mut current = start;
                    let mut bends = vec![];
                    for pin in n.pins.iter().skip(1) {
                        let next = start + pin.interval;
                        shape.write(1, (current != next) as i32);
                        if current != next {
                            bends.push(next);
                            current = next
                        }
                        shape.write_part_duration(pin.time - part);
                        part = pin.time;
                        shape.write(pin_bits, pin.volume/divisor)
                    }
                    let key = shape.to_base64();
                    if let Some(idx) = shapes.iter().position(|v| *v == key) {
                        b.write(1, 1);
                        b.write_long_tail(0, 0, idx as i32);
                        shapes.remove(idx);
                    } else {
                        b.write(2, 1);
                        b.concat(&shape)
                    }
                    front(&mut shapes, key, 10);
                    for (j, pitch) in n.pitches.iter().chain(bends.iter()).enumerate() {
                        if let Some(idx) = pitches.iter().position(|v| v == pitch) {
                            b.write(1, 1);
                            b.write(3, idx as i32);
                            pitches.remove(idx);
                        } else {
                            let mut interval = 0;
                            let mut it = last;
                            while it != *pitch {
                                let dir = if it < *pitch { 1 } else { -1 };
                                it += dir;
                                if !pitches.contains(&it) {
                                    interval += dir
                                }
                            }
                            b.write(1, 0);
                            b.write_pitch_interval(interval)
                        }
                        front(&mut pitches, *pitch, 8);
                        last = if j == n.pitches.len() - 1 {
                            n.pitches[0]
                        } else {
                            *pitch
                        };
                    }
                    cur = n.end;
                }
                if cur < self.beats_per_bar * self.parts_per_beat {
                    b.write(2, 0);
                    b.write_part_duration(self.beats_per_bar * self.parts_per_beat - cur)
                }
            }
        }
        let data = b.to_base64();
        let mut len = data.len();
        let mut digits = vec![];
        while len > 0 {
            digits.insert(0, encode((len & 63) as i32));
            len >>= 6
        }
        s.push(encode(digits.len() as i32));
        s.extend(digits);
        s.push_str(&data);
        s
    }
}
// Base64-group varint: 0..62 in one six-bit group. 63 is an escape,
// followed by (n-63) in five-bit payload/high-continuation groups, low first.
// This keeps the registry's current keys compact without limiting future keys.
fn put(b: &mut BitFieldWriter, mut n: u32) {
    if n < 63 {
        b.write(6, n as i32);
        return;
    }
    b.write(6, 63);
    n -= 63;
    loop {
        let rest = n >> 5;
        b.write(6, ((n & 31) | if rest != 0 { 32 } else { 0 }) as i32);
        n = rest;
        if n == 0 {
            break;
        }
    }
}
fn get(b: &mut BitFieldReader) -> Option<u32> {
    let first = b.read(6) as u32;
    if first < 63 {
        return Some(first);
    }
    let mut n = 0u32;
    for shift in (0..35).step_by(5) {
        let v = b.read(6) as u32;
        if shift == 30 && v & 28 != 0 {
            return None;
        }
        n |= (v & 31) << shift;
        if v & 32 == 0 {
            return n.checked_add(63);
        }
    }
    None
}
fn bits(min: i32, max: i32) -> i32 {
    needed(max - min + 1)
}
// Step-length indices preserve the legacy option order; 16.667 ms is appended.
fn time_options() -> Vec<u32> {
    cb_devices::config::pulse_tick_ms_options
        .iter()
        .map(|ms| (ms * 1000.) as u32)
        .chain([16667])
        .collect()
}
fn write_mods(b: &mut BitFieldWriter, mods: &[Modulator]) {
    put(b, mods.len() as u32);
    for m in mods {
        put(b, m.target as u32);
        b.write(1, 1); // time clock
        // A module engine frame other than the NTSC 16 667 us (PAL 20 000 us, custom
        // speeds) is stored as a plain microsecond count; tick clocks canonicalize to a frame.
        match m.clock {
            ModClock::Time(us) if cb_devices::mod_targets::honoured_frame_us(&m.clock) != 16667 => {
                b.write(1, 0);
                put(b, cb_devices::mod_targets::honoured_frame_us(&ModClock::Time(us)));
            }
            _ => {
                b.write(1, 1); // existing indexed frame value
                put(
                    b,
                    time_options().iter().position(|&us| us == 16667).unwrap() as u32,
                );
            }
        }
        match &m.shape {
            ModShape::Preset(n) => {
                b.write(1, 1);
                put(b, *n as u32)
            }
            ModShape::Drawn {
                values,
                loop_start,
                release,
            } => {
                b.write(1, 0);
                put(b, values.len() as u32);
                put(b, loop_start.map(|n| n as u32 + 1).unwrap_or(0));
                put(b, release.map(|n| n as u32 + 1).unwrap_or(0));
                let t = cb_devices::registry()
                    .mod_targets
                    .iter()
                    .find(|t| t.key == m.target)
                    .unwrap();
                for v in values {
                    b.write(bits(t.min, t.max), v - t.min)
                }
            }
        }
    }
}
fn read_mods(b: &mut BitFieldReader, device: u16) -> Option<Vec<Modulator>> {
    let r = cb_devices::registry();
    let count = get(b)? as usize;
    if count > r.mod_targets.len() + 2 {
        return None;
    }
    let mut mods = vec![];
    for _ in 0..count {
        let target = u16::try_from(get(b)?).ok()?;
        // Retired raw-period targets retain their historical 7-bit wire width.
        let (min, max) = if matches!(target, 5 | 6) {
            (-64, 63)
        } else {
            let t = r.mod_targets.iter().find(|t| t.key == target)?;
            (t.min, t.max)
        };
        let clock = if b.read(1) == 0 {
            ModClock::Tick(u8::try_from(get(b)?).ok()?)
        } else {
            let indexed = b.read(1) != 0;
            let n = get(b)?;
            ModClock::Time(if indexed {
                *time_options().get(n as usize)?
            } else {
                n
            })
        };
        let shape = if b.read(1) != 0 {
            ModShape::Preset(u8::try_from(get(b)?).ok()?)
        } else {
            let len = get(b)? as usize;
            if !(1..=64).contains(&len) {
                return None;
            }
            let marker = |b: &mut BitFieldReader| -> Option<Option<u8>> {
                let n = get(b)?;
                if n > len as u32 {
                    return None;
                }
                Some(if n == 0 { None } else { Some((n - 1) as u8) })
            };
            let loop_start = marker(b)?;
            let release = marker(b)?;
            let values = (0..len)
                .map(|_| (b.read(bits(min, max)) + min).min(max))
                .collect();
            ModShape::Drawn {
                values,
                loop_start,
                release,
            }
        };
        mods.push(Modulator {
            target,
            clock,
            shape,
        });
    }
    Some(cb_devices::mod_targets::sanitize(device, mods))
}
impl Song {
    pub fn to_base64(&self) -> String { self.wire_song().to_base64_raw() }
    fn to_base64_raw(&self) -> String {
        let mut padded=self.clone();
        padded.instruments_per_channel=self.channels.iter().map(|c|c.instruments.len() as i32).max().unwrap_or(1);
        for c in &mut padded.channels {c.instruments.resize(padded.instruments_per_channel as usize,Instrument::default());}
        padded.to_base64_with(|b| self.write_song_params(b))
    }
    fn to_base64_with(&self, song_params: impl FnOnce(&mut BitFieldWriter)) -> String {
        let r = cb_devices::registry();
        let mut b = BitFieldWriter::default();
        song_params(&mut b);
        for c in &self.channels {
            for i in &c.instruments {
                let d = r
                    .devices
                    .iter()
                    .find(|d| d.key == i.state.device)
                    .expect("registered device");
                let defaults = r.default_state(d.key);
                put(&mut b, d.key as u32);
                b.write(if self.wide_mixer() {6} else {3}, if self.wide_mixer() {i.volume+25} else {0});
                b.write(if self.wide_mixer() {7} else {4}, if self.wide_mixer() {i.pan} else {4});
                b.write(1, i.muted as i32);
                let uses: Vec<_> = d.params.iter().filter(|u| !mixer(&u.param)).collect();
                let changed: Vec<_> = uses
                    .iter()
                    .zip(&i.state.params)
                    .zip(&defaults.params)
                    .filter(|((u, v), default)| !u.inert && v != default)
                    .collect();
                put(&mut b, changed.len() as u32);
                for ((u, v), _) in changed {
                    let p = r.params.iter().find(|p| p.id == u.param).unwrap();
                    put(&mut b, p.key as u32);
                    match v {
                        ParamValue::DpcmKit(keys) => write_dpcm(&mut b, keys),
                        ParamValue::Mods(mods) => write_mods(
                            &mut b,
                            &cb_devices::mod_targets::sanitize(d.key, mods.clone()),
                        ),
                        ParamValue::Int(n) => put(&mut b, ((*n as u32) << 1) ^ ((*n >> 31) as u32)),
                        ParamValue::Bool(v) => b.write(1, *v as i32),
                        ParamValue::Seq(a) => {
                            put(&mut b, a.len() as u32);
                            for n in a {
                                b.write(
                                    bits(u.min.unwrap_or(p.min), u.max.unwrap_or(p.max)),
                                    *n - u.min.unwrap_or(p.min),
                                );
                            }
                        }
                    }
                }
            }
        }
        let mut header = self.header();
        header.replace_range(..1, "g");
        "c".to_owned() + &header + &b.to_base64() + &self.patterns()
    }
    /// Song-param chunk: count, then (key, value) varints. A BPM equal to its header
    /// index's legacy value is implied by the header and not written.
    fn wide_mixer(&self)->bool {self.channels.iter().any(|c|c.instruments.iter().any(|i|i.volume!=0 || i.pan!=50))}
    fn fine_volume(&self)->bool {self.channels.iter().any(|c|c.patterns.iter().any(|p|p.notes.iter().any(|n|n.pins.iter().any(|pin|pin.volume%5!=0))))}
    fn write_song_params(&self, b: &mut BitFieldWriter) {
        use cb_devices::song::*;
        // Only params that differ from what the header / default implies.
        let bpm = self.bpm != legacy_tempo_centi(nearest_legacy_tempo(self.bpm));
        let count=self.channels.iter().map(|c|c.instruments.len()).max().unwrap_or(1);
        let meta=self.instrument_mode!=1 || self.channels.iter().any(|c|c.instruments.len()!=count || c.patterns.iter().any(|p|p.instrument_list().len()>1));
        let continuation=self.channels.iter().any(|c|c.patterns.iter().any(|p|p.notes.iter().any(|n|n.start==0 && n.continues_last_pattern)));
        let numbers=self.channels.iter().any(|c|!c.name.is_empty() && c.number>0);
        put(b, numbers as u32 + (self.octave!=0) as u32 + (scales::migrate(scales::legacy(self.scale))!=self.scale) as u32 + self.channels.iter().any(|c| !c.name.is_empty()) as u32 + self.wide_mixer() as u32 + (!crate::is_default_name(&self.name)) as u32 + (!crate::is_default_author(&self.author)) as u32 + self.fine_volume() as u32 + continuation as u32 + bpm as u32 + (!self.samples.is_empty()) as u32 + meta as u32 + ((self.grid()!=self.parts_per_beat || self.voice_parts()!=self.parts_per_beat) as u32));
        if numbers {put(b,13);for c in &self.channels {put(b,if c.name.is_empty(){0}else{c.number});}}
        if self.octave!=0 {put(b,12);put(b,(self.octave.clamp(-2,2)+2) as u32);}
        if scales::migrate(scales::legacy(self.scale))!=self.scale {put(b,11);put(b,self.scale as u32);}
        if self.channels.iter().any(|c| !c.name.is_empty()) {put(b,10);for c in &self.channels {let text:String=c.name.chars().take(15).collect();put(b,text.len() as u32);for byte in text.bytes(){b.write(8,byte as i32);}}}
        if self.wide_mixer() {put(b,9);put(b,1);}
        if bpm {
            put(b, KEY_BPM as u32);
            // Absolute centi-BPM: changing the allowed minimum preserves existing bytes.
            put(b, self.bpm);
        }
        if !self.samples.is_empty() {
            assert!(validate_samples(&self.samples));
            put(b, 2);
            put(b, self.samples.len() as u32);
            for e in &self.samples {
                put(b, e.id);
                for text in [&e.url, &e.hash] {
                    put(b, text.len() as u32);
                    for byte in text.bytes() {
                        b.write(8, byte as i32);
                    }
                }
            }
        }
        if meta {
            put(b,3);put(b,self.instrument_mode as u32);
            for c in &self.channels {put(b,c.instruments.len() as u32);for p in &c.patterns {let list=p.instrument_list();put(b,list.len() as u32);for i in list {put(b,i as u32);}if self.instrument_mode==4 {put(b,p.notes.len() as u32);for n in &p.notes {put(b,n.instrument.unwrap_or(p.instrument) as u32);}}}}
        }
        if self.grid()!=self.parts_per_beat || self.voice_parts()!=self.parts_per_beat {put(b,4);put(b,self.grid() as u32);put(b,self.voice_parts() as u32);}

        if self.fine_volume() {put(b,6);put(b,1);}
        if continuation {put(b,5);for c in &self.channels {for p in &c.patterns {b.write(1,p.notes.iter().any(|n|n.start==0 && n.continues_last_pattern) as i32);}}}
        for (key,text) in [(7,&self.name),(8,&self.author)] {if !text.is_empty() && !(key==7 && text=="Untitled") && !(key==8 && text=="Author"){let text:String=text.chars().take(64).collect();put(b,key);put(b,text.len() as u32);for byte in text.bytes(){b.write(8,byte as i32);}}}
    }
    fn read_song_params(&mut self, b: &mut BitFieldReader) -> Option<(bool,bool)> {
        let mut fine=false;let mut mixer=false;
        use cb_devices::song::*;
        let count = get(b)?;
        let params = descriptors();
        if count > 13 {
            return None;
        }
        let mut seen = 0u64;
        for _ in 0..count {
            let key = get(b)?;
            if key >= 64 || seen & (1 << key) != 0 {
                return None;
            }
            seen |= 1 << key;
            if key==13 {for c in &mut self.channels {let n=get(b)?;if n>99{return None;}c.number=n;}continue;}
            if key==12 {let octave=get(b)?;if octave>4{return None;}self.octave=octave as i32-2;continue;}
            if key==11 {let scale=get(b)?;if scale>=20{return None;}self.scale=scale as i32;continue;}
            if key==7 || key==8 {let len=get(b)?;if len>256{return None;}let bytes:Vec<u8>=(0..len).map(|_|b.read(8) as u8).collect();let text=String::from_utf8(bytes).ok()?;if text.chars().count()>64{return None;}if key==7{self.name=text;}else{self.author=text;}continue;}
            if key == 10 {for c in &mut self.channels {let len=get(b)?;if len>60{return None;}let bytes:Vec<u8>=(0..len).map(|_|b.read(8) as u8).collect();let text=String::from_utf8(bytes).ok()?;if text.chars().count()>15{return None;}c.name=text;}continue;}
            if key == 9 {if get(b)?!=1{return None;}mixer=true;continue;}
            if key == 6 {if get(b)?!=1{return None;}fine=true;continue;}
            if key == 5 {
                for c in &mut self.channels {for p in &mut c.patterns {let flag=b.read(1)==1;if flag {if p.notes.is_empty(){p.notes.push(Note::default());}p.notes[0].continues_last_pattern=true;}}}continue;
            }
            if key == 4 {
                let rhythm=get(b)? as i32;let voice=get(b)? as i32;
                if ![3,4,6,8,12,24].contains(&rhythm) || ![3,4,6,8,12,24].contains(&voice) {return None;}
                self.rhythm=rhythm;self.voice_parts_per_beat=voice;continue;
            }
            if key == 3 {
                let mode=get(b)?;if mode>4 {return None;}self.instrument_mode=mode as u8;
                for c in &mut self.channels {
                    let count=get(b)? as usize;if count>self.instruments_per_channel as usize || count<1 || count>if mode==0 {1} else if mode==3 {4} else {10} {return None;}
                    c.instruments.truncate(count);
                    for p in &mut c.patterns {
                        let len=get(b)?;if len<1 || len>if mode==2 {4} else {1} {return None;}
                        let mut list=vec![];for _ in 0..len {let i=get(b)? as i32;if i>=count as i32 || list.contains(&i) {return None;}list.push(i);}
                        p.instruments=list;
                        if mode==4 {let len=get(b)?;if len>4096 {return None;}for _ in 0..len {let i=get(b)? as i32;if i>=count as i32 {return None;}p.notes.push(Note {instrument:Some(i),..Note::default()});}}
                    }
                }continue;
            }
            if key == 2 {
                let count = get(b)?;
                if count > 64 {
                    return None;
                }
                self.samples.clear();
                for _ in 0..count {
                    let id = get(b)?;
                    let mut text = || -> Option<String> {
                        let len = get(b)?;
                        if len > 8192 {
                            return None;
                        }
                        let bytes = (0..len)
                            .map(|_| Some(b.read(8) as u8))
                            .collect::<Option<Vec<_>>>()?;
                        String::from_utf8(bytes).ok()
                    };
                    self.samples.push(SampleEntry {
                        id,
                        url: text()?,
                        hash: text()?,
                    });
                }
                if !validate_samples(&self.samples) {
                    return None;
                }
                continue;
            }
            let value = get(b)?;
            if key == KEY_NES_FILTER as u32 {
                continue;
            } // retired, consume only
            let p = params.iter().find(|p| p.key as u32 == key)?;
            if !(p.min..=p.max).contains(&value) {
                return None;
            }
            if p.key == KEY_BPM {
                self.bpm = value;
            }
        }
        Some((fine,mixer))
    }
    pub fn from_base64_with_losses(input: &str) -> (Self, Vec<String>) {
        let expanded = input.replace("%7C", "|").replace("%7c", "|");
        let mut parts = expanded.split('|');
        let mut song = Self::from_base64(parts.next().unwrap_or(""));
        let mut losses = vec![];
        let files = parts.map(str::to_owned).collect::<Vec<_>>();
        if !files.is_empty() {
            song.samples = crate::samples::import_list(&files, &mut losses);
        }
        (song, losses)
    }
    pub fn from_base64(input: &str) -> Self {
        if input.to_ascii_lowercase().contains("%7c") || input.contains('|') {
            return Self::from_base64_with_losses(input).0;
        }
        let original = input;
        let input = input.trim_start_matches(|c: char| c as u32 <= 32);
        let input = input.strip_prefix('#').unwrap_or(input);
        if input.is_empty() {
            return Self::default();
        }
        if input.starts_with('{') {
            return serde_json::from_str(input)
                .map(|v| Self::from_json(&v))
                .unwrap_or_default();
        }
        // ChippedBox links start with "c" (2026-12-06): "cg…" is a v16 container, "c2…"–"c15…" an older ChippedBox/BeepBox version.
        if let Some(rest)=input.strip_prefix('c') {
            if rest.is_empty() {return Self::default();}
            if rest.starts_with('g') {return Self::read_v16(rest).unwrap_or_default();}
            return Self::from_legacy(legacy::Song::from_base64(rest));
        }
        if input.len()>=5 && matches!(input.as_bytes()[0],b'j'|b'u'|b'g') && input.as_bytes()[2]==b'N' {
            let bytes=input.as_bytes();let length=(decode(bytes[3])*64+decode(bytes[4])) as usize;
            let mut song=Self::default();
            if let Some(encoded)=input.get(5..5+length) {
                let bytes=encoded.as_bytes();let mut decoded=Vec::new();let mut i=0;
                while i<bytes.len(){if bytes[i]==b'%' {if i+2>=bytes.len(){return song;}let hex=|b:u8| (b as char).to_digit(16);if let (Some(a),Some(b))=(hex(bytes[i+1]),hex(bytes[i+2])){decoded.push((a*16+b) as u8);i+=3;}else{return song;}}else{decoded.push(bytes[i]);i+=1;}}
                if let Ok(text)=String::from_utf8(decoded){song.name=text.chars().take(64).collect();}
            }
            return song;
        }
        // Unmarked links: BeepBox 2.x (versions 2-6) decode; anything else is a newer BeepBox
        // (3.0+) or an old unmarked ChippedBox link, which opens as the default song.
        if matches!(input.as_bytes()[0], b'2'..=b'6') {
            return Self::from_legacy(legacy::Song::from_base64(original));
        }
        Self::default()
    }
    fn read_v16(input: &str) -> Option<Self> {
        let bytes = input.as_bytes();
        // Fixed v15 tagged header through 'o', then one octave character per channel.
        if bytes.len() < 30 || bytes.get(1) != Some(&b'n') {
            return None;
        }
        let channels = decode(bytes[2]) + decode(bytes[3]);
        if !(1..=16).contains(&channels) {
            return None;
        }
        let end = 30 + channels as usize;
        let header = input.get(..end)?;
        let legacy_header = "f".to_owned() + header.get(1..)?;
        let mut song = Self::from_legacy(legacy::Song::from_base64(&legacy_header));
        let mut b = BitFieldReader::new(input.get(end..)?);
        let (fine,wide_mixer)=song.read_song_params(&mut b)?;
        let counts:Vec<_>=song.channels.iter().map(|c|c.instruments.len()).collect();
        for c in &mut song.channels {c.instruments.resize(song.instruments_per_channel as usize,Instrument::default());}
        let r = cb_devices::registry();
        for c in &mut song.channels {
            for i in &mut c.instruments {
                let key = u16::try_from(get(&mut b)?).ok()?;
                let d = r.devices.iter().find(|d| d.key == key)?;
                i.state = r.default_state(key);
                i.volume = if wide_mixer {b.read(6).min(50)-25} else {crate::mixer::migrate_volume(b.read(3).min(5))};
                i.pan = if wide_mixer {b.read(7).min(100)} else {crate::mixer::migrate_pan(b.read(4).min(8))};
                i.muted = b.read(1) != 0;
                let count = get(&mut b)? as usize;
                if count > d.params.len() {
                    return None;
                }
                let uses: Vec<_> = d.params.iter().filter(|u| !mixer(&u.param)).collect();
                let mut seen = std::collections::HashSet::new();
                for _ in 0..count {
                    let key = u16::try_from(get(&mut b)?).ok()?;
                    if !seen.insert(key) {
                        return None;
                    }
                    let p = r.params.iter().find(|p| p.key == key)?;
                    let index = uses.iter().position(|u| u.param == p.id)?;
                    let u = uses[index];
                    let value = match p.kind.as_str() {
                        "dpcm_kit" => ParamValue::DpcmKit(read_dpcm(&mut b)?),
                        "mods" => ParamValue::Mods(read_mods(&mut b, d.key)?),
                        "bool" => ParamValue::Bool(b.read(1) != 0),
                        "sequence" => {
                            let len = get(&mut b)? as usize;
                            if len > p.length.unwrap_or(64) {
                                return None;
                            }
                            let min = u.min.unwrap_or(p.min);
                            let max = u.max.unwrap_or(p.max);
                            ParamValue::Seq(
                                (0..len)
                                    .map(|_| (b.read(bits(min, max)) + min).min(max))
                                    .collect(),
                            )
                        }
                        _ => {
                            let v = get(&mut b)?;
                            let n = ((v >> 1) as i32) ^ -((v & 1) as i32);
                            ParamValue::Int(n.clamp(u.min.unwrap_or(p.min), u.max.unwrap_or(p.max)))
                        }
                    };
                    // A save preserves inactive sequence tails exactly; editing uses sanitize/SeqLen.
                    i.state.params[index] = value;
                }
            }
        }
        let offset = end + b.consumed_chars();
        let body = input.get(offset..)?;
        if !body.starts_with('b') {
            return None;
        }
        let structure = legacy::Song::from_base64_pin_bits(&(legacy_header + body),if fine {4} else {2});
        for ((c, old),count) in song.channels.iter_mut().zip(structure.channels).zip(counts) {
            c.instruments.truncate(count);
            for (p,mut decoded) in c.patterns.iter_mut().zip(old.patterns) {
                if !p.instruments.is_empty() {decoded.instruments=p.instruments.clone();decoded.instrument=decoded.instruments[0];if decoded.instruments.len()==1 {decoded.instruments.clear();}}
                if song.instrument_mode==4 {if p.notes.len()!=decoded.notes.len(){return None;}for (n,meta) in decoded.notes.iter_mut().zip(&p.notes){n.instrument=meta.instrument;}}
                if p.notes.first().is_some_and(|n|n.continues_last_pattern) {let first=decoded.notes.first_mut()?;if first.start!=0{return None;}first.continues_last_pattern=true;}
                for n in &mut decoded.notes {for pin in &mut n.pins {pin.volume*=if fine {1} else {5};}}
                *p=decoded;
            }
            c.bars = old.bars;
        }
        song.parts_per_beat=structure.parts_per_beat;
        song.rescale(24);
        Some(song)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    /// Fixtures hold old bare ChippedBox links; the reader needs the "c" marker.
    fn link(url: &str) -> String { if matches!(url.as_bytes(), [b'7'..=b'9' | b'a'..=b'g', b'n', ..]) { format!("c{url}") } else { url.to_owned() } }
    #[test]
    fn historical_clocks_read_and_writers_canonicalize_to_frame() {
        let fixtures: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../tests/devices/frame-clock-legacy.json"
        ))
        .unwrap();
        for fixture in fixtures.as_array().unwrap() {
            let song = Song::from_base64(&link(fixture["url"].as_str().unwrap()));
            let Some(ParamValue::Mods(mods)) =
                song.channels[0].instruments[0].state.get("modulators")
            else {
                panic!("mods")
            };
            for (m, expected) in mods.iter().zip(fixture["clocks"].as_array().unwrap()) {
                assert_eq!(
                    m.clock,
                    if let Some(tick) = expected["tick"].as_u64() {
                        ModClock::Tick(tick as u8)
                    } else {
                        ModClock::Time(expected["us"].as_u64().unwrap() as u32)
                    }
                );
            }
            let canonical = Song::from_base64(&song.to_base64());
            let Some(ParamValue::Mods(mods)) =
                canonical.channels[0].instruments[0].state.get("modulators")
            else {
                panic!("mods")
            };
            assert!(mods.iter().all(|m| m.clock == ModClock::Time(16667)));
            assert_eq!(canonical.to_base64(), song.to_base64());
            let json = crate::json::export(&song, true, 1, true);
            let (roundtrip, losses) = crate::json::import(&json);
            assert!(losses.is_empty());
            assert_eq!(roundtrip.to_base64(), canonical.to_base64());
        }
    }
    #[test]
    fn engine_frame_clocks_roundtrip_through_url_and_json() {
        let mut song = Song::default();
        let mods: Vec<_> = [(2u16, 20001u32), (7, 16667), (11, 16000), (12, 20001)].into_iter().map(|(target, us)| crate::Modulator {
            target, clock: ModClock::Time(us),
            shape: ModShape::Drawn { values: vec![if target == 11 { 40 } else { 1 }, 2], loop_start: None, release: None },
        }).collect();
        song.channels[0].instruments[0].switch_device(4).unwrap();
        song.channels[0].instruments[0].state.set("modulators", ParamValue::Mods(mods)).unwrap();
        let clocks = |s: &Song| match s.channels[0].instruments[0].state.get("modulators") {
            Some(ParamValue::Mods(m)) => m.iter().map(|m| (m.target, m.clock.clone())).collect::<Vec<_>>(),
            _ => panic!("mods"),
        };
        // PAL (20001 us) survives; NTSC and the legacy 16 ms step option canonicalize to a frame.
        let want = vec![(2, ModClock::Time(20001)), (7, ModClock::Time(16667)), (11, ModClock::Time(16667)), (12, ModClock::Time(20001))];
        assert_eq!(clocks(&Song::from_base64(&song.to_base64())), want);
        let (json, losses) = crate::json::import(&crate::json::export(&song, true, 1, true));
        assert!(losses.is_empty());
        assert_eq!(clocks(&json), want);
    }
    #[test]
    fn state_and_stash_roundtrip() {
        let mut s = Song::default();
        let i = &mut s.channels[0].instruments[0];
        i.state.set("wave", ParamValue::Int(7)).unwrap();
        i.switch_device(4).unwrap();
        let mods = ParamValue::Mods(vec![crate::Modulator {
            target: 1,
            clock: crate::ModClock::Time(16667),
            shape: crate::ModShape::Drawn {
                values: vec![1, 2, 3],
                loop_start: None,
                release: None,
            },
        }]);
        i.state.set("modulators", mods.clone()).unwrap();
        i.switch_device(1).unwrap();
        assert_eq!(i.state.get("wave"), Some(&ParamValue::Int(7)));
        i.switch_device(4).unwrap();
        assert_eq!(i.state.get("modulators"), Some(&mods));
        let encoded = s.to_base64();
        assert!(encoded.starts_with("cg"));
        let mut expected = s.clone();
        for c in &mut expected.channels {
            for i in &mut c.instruments {
                i.stash.clear();
            }
        }
        assert_eq!(Song::from_base64(&encoded), expected);
    }
    #[test]
    fn varint_boundaries() {
        assert_eq!(Song::from_base64(""), Song::default());
        assert_eq!(
            Song::default().channels[0].instruments[0]
                .state
                .get("chorus"),
            Some(&ParamValue::Int(0))
        );
        assert_eq!(DeviceState::new(1).get("chorus"), Some(&ParamValue::Int(0)));
        // Unmarked links outside BeepBox 2.x (2-6) open as the default song.
        for input in ["##{}", "# #{}", "  ##{}"] {
            assert_eq!(Song::from_base64(input), Song::default());
        }
        for n in [0, 31, 32, 62, 63, 64, 1024, 65535, u32::MAX] {
            let mut b = BitFieldWriter::default();
            put(&mut b, n);
            assert_eq!(get(&mut BitFieldReader::new(&b.to_base64())), Some(n));
        }
    }
    #[test]
    fn precise_bpm_song_param_chunk() {
        use cb_devices::song::*;
        let base = Song::default();
        let plain = base.to_base64();
        // Every legacy index maps to table*100 and re-encodes without a chunk.
        for (i, bpm) in LEGACY_TEMPO_BPM.iter().enumerate() {
            let mut legacy = legacy::Song::default();
            legacy.tempo = i as i32;
            let s = Song::from_legacy(legacy);
            assert_eq!(s.bpm, bpm * 100);
            assert_eq!(s.beats_per_minute(), *bpm as f64);
            let url = s.to_base64();
            assert_eq!(
                url,
                s.wire_song().to_base64_with(|b| put(b, 0)),
                "index {i} writes no chunk"
            );
            assert_eq!(Song::from_base64(&url), s);
        }
        for centi in [100, 101, 3000, 3001, 15100, 23226, 25999, 99999] {
            let mut s = base.clone();
            s.bpm = centi;
            let url = s.to_base64();
            let back = Song::from_base64(&url);
            assert_eq!(back.bpm, centi, "{url}");
            assert_eq!(back, s);
            assert_eq!(
                url.as_bytes()[16],
                crate::bits::encode(nearest_legacy_tempo(centi)) as u8
            );
        }
        let mut s = base.clone();
        s.bpm = 23226;
        assert!(s.to_base64().len() - plain.len() <= 7);
        // Malformed chunks: unknown key, duplicate key, too many entries, out of range.
        let bad: [&dyn Fn(&mut BitFieldWriter); 5] = [
            &|b| {
                put(b, 1);
                put(b, 2);
                put(b, 15100);
            },
            &|b| {
                put(b, 2);
                put(b, 0);
                put(b, 15100);
                put(b, 0);
                put(b, 15100);
            },
            &|b| {
                put(b, 1);
                put(b, 0);
                put(b, 99);
            },
            &|b| {
                put(b, 1);
                put(b, 0);
                put(b, 100000);
            },
            &|b| {
                put(b, u32::MAX);
            },
        ];
        for (i, f) in bad.iter().enumerate() {
            let url = base.wire_song().to_base64_with(|b| f(b));
            assert!(Song::read_v16(&url[1..]).is_none(), "malformed case {i}");
        }
        // Retired key 1 accepts any old value and canonical writers omit it.
        for value in [0, 1, 2, 3, 15100, u32::MAX] {
            let url = base.wire_song().to_base64_with(|b| {
                put(b, 1);
                put(b, 1);
                put(b, value);
            });
            assert_eq!(Song::read_v16(&url[1..]).unwrap(), base);
            assert_eq!(Song::from_base64(&url).to_base64(), plain);
        }
        // An explicitly written legacy value still decodes (canonical writers omit it).
        let url = base.wire_song().to_base64_with(|b| {
            put(b, 1);
            put(b, 0);
            put(b, 15100);
        });
        assert_eq!(Song::from_base64(&url), base);
    }
    #[test]
    fn imported_title_header_does_not_capture_v16() {
        let mut song = Song::default();
        song.name = "Named".into();
        let url = song.to_base64();
        assert!(url.starts_with("cgn"));
        assert_eq!(Song::from_base64(&url).name, "Named");
        // Imported title header: version char, then N and a 2-digit length. A v16 channel digit can never be 'N'.
        assert_eq!(Song::from_base64("g4N05Title").name, "Title");
        assert_eq!(Song::from_base64("j6N05Title").name, "Title");
        assert_eq!(Song::from_base64("u5N05Title").name, "Title");
        assert_eq!(Song::from_base64(&Song::default().to_base64()), Song::default());
    }
    #[test]
    fn link_marker_rules() {
        let mut song = Song::default();
        song.name = "Named".into();
        let link = song.to_base64();
        assert!(link.starts_with("cgn"));
        assert_eq!(Song::from_base64(&format!("#{link}")), song);
        // "c" + an old ChippedBox version still decodes through the legacy decoder.
        let old = legacy::Song::default().to_base64();
        assert!(old.starts_with("fn"));
        assert_eq!(Song::from_base64(&format!("c{old}")), Song::from_legacy(legacy::Song::from_base64(&old)));
        // Bare BeepBox 2.x (2-6) decodes; bare 7+, bare "g" (old unmarked ChippedBox) and bare "f" open as the default song.
        let two = "6n31s6k4l00e0jt9m1a7g0jjbi3r1o3210T0w3f1d1c0h0v0T0w3f1d3c0h4";
        assert_ne!(Song::from_base64(two), Song::default());
        for bare in ["7n31s0kbl00e03t7m0a7g0fj7i0r1o3210", "9n31s0kbl00e03t7m0a7g0fj7i0r1o3210", old.as_str(), link.get(1..).unwrap()] {
            assert_eq!(Song::from_base64(bare), Song::default(), "{bare}");
        }
        // JummBox/UltraBox/GoldBox title links are unchanged.
        assert_eq!(Song::from_base64("j6N05Title").name, "Title");
        assert_eq!(Song::from_base64("c"), Song::default());
    }
    #[test]
    fn malformed_v16_is_bounded() {
        for s in ["g", "g_____", "gn31s0kbl00e03t7m0a7g0fj7i0r1o3210______"] {
            let _ = Song::from_base64(s);
        }
    }
}

#[cfg(all(test, feature = "test-fixture"))]
mod mod_tests {
    use super::*;
    #[test]
    fn random_modulator_roundtrips() {
        let mut seed = 42u32;
        for case in 0..256 {
            let mut song = Song::default();
            let i = &mut song.channels[0].instruments[0];
            i.switch_device(4).unwrap();
            i.stash.clear();
            let mods = (1..=(case % 5) as u16)
                .map(|target| {
                    seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                    let len = ((seed >> 16) % 64 + 1) as usize;
                    let values = (0..len)
                        .map(|_| {
                            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                            (seed % 80) as i32 - 40
                        })
                        .collect();
                    Modulator {
                        target,
                        clock: if case % 2 == 0 {
                            ModClock::Tick(((case / 2) % 16 + 1) as u8)
                        } else {
                            ModClock::Time(if case % 3 == 0 {
                                16667
                            } else if case % 3 == 1 {
                                time_options()[(case / 3) as usize % time_options().len()]
                            } else {
                                123456
                            })
                        },
                        shape: if case % 7 == 0 {
                            ModShape::Preset((case % 256) as u8)
                        } else {
                            ModShape::Drawn {
                                values,
                                loop_start: (case % 3 != 0).then_some((len / 2) as u8),
                                release: (case % 4 != 0).then_some((len - 1) as u8),
                            }
                        },
                    }
                })
                .collect();
            i.state.set("modulators", ParamValue::Mods(mods)).unwrap();
            let value = i.state.get("modulators").unwrap();
            assert_eq!(
                &serde_json::from_value::<ParamValue>(serde_json::to_value(value).unwrap())
                    .unwrap(),
                value
            );

            for channel in &mut song.channels {
                for instrument in &mut channel.instruments {
                    if let Some(ParamValue::Mods(mods)) = instrument.state.get("modulators") {
                        let mut mods = mods.clone();
                        for m in &mut mods {
                            m.clock = ModClock::Time(16667);
                        }
                        instrument
                            .state
                            .set("modulators", ParamValue::Mods(mods))
                            .unwrap();
                    }
                }
            }
            assert_eq!(
                Song::from_base64(&song.to_base64()),
                song,
                "URL case {case}"
            );
            assert_eq!(
                Song::from_json(&song.to_json(true, 1, true)),
                song,
                "JSON case {case}"
            );
        }
    }
    #[test]
    fn malformed_mods_bounded() {
        for count in [5, u32::MAX] {
            let mut b = BitFieldWriter::default();
            put(&mut b, count);
            assert!(read_mods(&mut BitFieldReader::new(&b.to_base64()), 4).is_none());
        }
        let mut s = DeviceState::new(4);
        s.set(
            "modulators",
            ParamValue::Mods(vec![
                Modulator {
                    target: 3,
                    clock: ModClock::Tick(0),
                    shape: ModShape::Drawn {
                        values: vec![i32::MAX; 1000],
                        loop_start: Some(255),
                        release: Some(64)
                    }
                };
                1000
            ]),
        )
        .unwrap();
        let Some(ParamValue::Mods(mods)) = s.get("modulators") else {
            panic!()
        };
        assert_eq!(mods.len(), 1);
        assert_eq!(
            mods[0],
            Modulator {
                target: 3,
                clock: ModClock::Tick(1),
                shape: ModShape::Drawn {
                    values: vec![8; 64],
                    loop_start: None,
                    release: None
                }
            }
        );
    }
}

#[cfg(test)]
mod malformed_mod_tests {
    use super::*;
    #[test]
    fn rejects_unknown_targets_lengths_markers_and_time_indices() {
        for (target, len, marker, index) in [
            (99, 1, 0, 0),
            (1, 0, 0, 0),
            (1, 65, 0, 0),
            (1, 1, 2, 0),
            (1, 1, 0, 99),
        ] {
            let mut b = BitFieldWriter::default();
            put(&mut b, 1);
            put(&mut b, target);
            b.write(1, 1);
            b.write(1, 1);
            put(&mut b, index);
            b.write(1, 0);
            put(&mut b, len);
            put(&mut b, marker);
            put(&mut b, 0);
            assert!(read_mods(&mut BitFieldReader::new(&b.to_base64()), 4).is_none());
        }
    }
}

#[cfg(test)]
mod instrument_mode_tests {
    use super::*;
    #[test]
    fn independent_lists_and_ordered_layer_subsets_roundtrip() {
        for mode in 0..=3 {
            let mut s=Song::default();s.instrument_mode=mode;
            if mode!=0 {s.channels[0].instruments.resize(4,Instrument::default());s.instruments_per_channel=4;}
            if mode==2 {s.channels[0].patterns[0].instruments=vec![3,1,2,0];s.channels[0].patterns[0].instrument=3;}
            let url=s.to_base64();assert_eq!(Song::from_base64(&url),s);
            let json=s.to_json(true,1,true);assert_eq!(Song::from_json(&json),s);
        }
    }
}

#[cfg(test)]
mod fine_volume_tests {
    use super::*;
    #[test]
    fn all_levels_roundtrip_with_continuation_and_note_instrument() {
        let mut s=Song::default();s.instrument_mode=4;
        let mut n=Note::new(24,0,24,15,false);n.instrument=Some(0);n.continues_last_pattern=true;
        n.pins=(0..16).map(|v|NotePin {interval:0,time:v,volume:v}).collect();n.end=15;
        s.channels[0].patterns[0].notes=vec![n];
        let url=s.to_base64();let decoded=Song::from_base64(&url);
        assert_eq!(decoded.channels[0].patterns[0].notes,s.channels[0].patterns[0].notes);
        assert_eq!(decoded.to_base64(),url);
        assert_eq!(Song::from_json(&s.to_json(true,1,true)).to_base64(),url);
    }
}
