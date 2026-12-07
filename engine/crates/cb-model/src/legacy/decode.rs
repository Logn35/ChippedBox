// MIT. Frozen legacy decoder and legacy encoder for parity tools. No new parameters here.
use super::*;
use crate::bits::{decode, encode};
use crate::{BitFieldReader, BitFieldWriter};
fn width(t: i32) -> i32 {
    if t == 4 {
        8
    } else {
        4
    }
}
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
impl Song {
    // Legacy synth.ts:1485–1734. Shape keys include padded bits, as in the JS writer.
    pub fn to_base64(&self) -> String {
        let mut s = String::from("fn");
        s.push(encode(self.pitch_channel_count));
        s.push(encode(self.drum_channel_count));
        tag(&mut s, 's', self.scale);
        tag(&mut s, 'k', self.key);
        pair(&mut s, 'l', self.loop_start);
        pair(&mut s, 'e', self.loop_length - 1);
        tag(&mut s, 't', self.tempo);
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
        for (ci, c) in self.channels.iter().enumerate() {
            for i in &c.instruments {
                let drum = ci >= self.pitch_channel_count as usize;
                tag(&mut s, 'T', if drum { 2 } else { i.instrument_type });
                tag(&mut s, 'Y', i.pan);
                if i.muted {
                    tag(&mut s, 'U', 1)
                }
                if drum {
                    tag(&mut s, 'w', i.wave);
                    tag(&mut s, 'N', i.noise_type);
                    tag(&mut s, 'O', i.noise_mode);
                    tag(&mut s, 'q', i.pulse_nes_accurate as i32);
                    tag(&mut s, 'd', i.transition);
                    tag(&mut s, 'v', i.volume);
                } else if i.instrument_type == 1 {
                    for (t, v) in [
                        ('d', i.transition),
                        ('c', i.effect),
                        ('A', i.algorithm),
                        ('F', i.feedback_type),
                        ('B', i.feedback_amplitude),
                        ('V', i.feedback_envelope),
                    ] {
                        tag(&mut s, t, v)
                    }
                    for t in ['Q', 'P', 'E'] {
                        s.push(t);
                        for o in &i.operators {
                            s.push(encode(match t {
                                'Q' => o.frequency,
                                'P' => o.amplitude,
                                _ => o.envelope,
                            }));
                        }
                    }
                } else {
                    tag(&mut s, 'w', i.wave);
                    if i.instrument_type == 3 || i.instrument_type == 4 {
                        for (t, v) in [
                            ('q', i.pulse_nes_accurate as i32),
                            ('C', i.pulse_waveform & 3),
                            ('y', i.pulse_steps - 1),
                            ('u', i.pulse_volume_steps - 1),
                            ('D', i.pulse_pitch_steps - 1),
                            ('K', i.pulse_hi_pitch_steps - 1),
                            ('H', i.pulse_duty_tick),
                            ('I', i.pulse_volume_tick),
                            ('J', i.pulse_pitch_tick),
                            ('M', i.pulse_hi_pitch_tick),
                        ] {
                            tag(&mut s, t, v)
                        }
                        for (t, a) in [
                            ('x', &i.pulse_sequence),
                            ('z', &i.pulse_volume_sequence),
                            ('G', &i.pulse_pitch_sequence),
                            ('L', &i.pulse_hi_pitch_sequence),
                        ] {
                            s.push(t);
                            for v in a.iter().take(64) {
                                s.push(encode(*v));
                            }
                        }
                    }
                    for (t, v) in [
                        ('f', i.filter),
                        ('d', i.transition),
                        ('c', i.effect),
                        ('h', i.chorus),
                        ('v', i.volume),
                    ] {
                        tag(&mut s, t, v)
                    }
                }
            }
        }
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
                b.write(needed(self.instruments_per_channel), p.instrument);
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
                    shape.write(2, n.pins[0].volume);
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
                        shape.write(2, pin.volume)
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
    pub fn from_base64(input: &str) -> Self {
        let mut song = Self::default();
        song.decode_into(input, 2);
        song
    }
    pub fn from_base64_pin_bits(input: &str, pin_bits: i32) -> Self {let mut song=Self::default();song.decode_into(input,pin_bits);song}
    fn decode_into(&mut self, input: &str, pin_bits: i32) {
        let input = input
            .trim_start_matches(|c: char| c as u32 <= 32)
            .strip_prefix('#')
            .unwrap_or(input.trim_start_matches(|c: char| c as u32 <= 32));
        if input.starts_with('{') {
            if let Ok(v) = serde_json::from_str(input) {
                *self = Self::from_json(&v)
            }
            return;
        }
        let mut r = Chars {
            bytes: input.as_bytes(),
            pos: 0,
        };
        if r.bytes.is_empty() {
            return;
        }
        let ver = r.val();
        if !(2..=15).contains(&ver) {
            return;
        }
        if ver >= 6 {
            self.channels.clear();
            self.pitch_channel_count = 0;
            self.drum_channel_count = 0;
        }
        if ver < 3 {
            for c in &mut self.channels {
                c.instruments[0].transition = 0
            }
            self.channels[3].instruments[0].wave = 0;
        }
        let mut ic = 0usize;
        let mut ii = -1i32;
        while r.pos < r.bytes.len() {
            let cmd = r.byte() as char;
            match cmd {
                'n' => {
                    self.pitch_channel_count = r.val().clamp(1, 12);
                    self.drum_channel_count = r.val().clamp(0, 4);
                    self.channels
                        .resize_with(self.channel_count(), Channel::default);
                }
                's' => {
                    self.scale = r.val();
                    if ver < 3 && self.scale == 10 {
                        self.scale = 11
                    }
                }
                'k' => self.key = r.val(),
                'l' => self.loop_start = if ver < 5 { r.val() } else { r.pair() },
                'e' => self.loop_length = if ver < 5 { r.val() } else { r.pair() + 1 },
                't' => {
                    let v = r.val();
                    self.tempo = if ver < 4 {
                        [1, 4, 7, 10].get(v as usize).copied().unwrap_or(0)
                    } else {
                        v
                    }
                    .clamp(0, 14)
                }
                'm' => self.reverb = r.val().clamp(0, 3),
                'a' => {
                    let v = r.val();
                    self.beats_per_bar = if ver < 3 {
                        [6, 7, 8, 9, 10].get(v as usize).copied().unwrap_or(8)
                    } else {
                        v + 1
                    }
                    .clamp(1, 16)
                }
                'g' => {
                    self.bar_count = (r.pair() + 1).clamp(1, 1024);
                    for c in &mut self.channels {
                        c.bars.resize(self.bar_count as usize, 0)
                    }
                }
                'j' => {
                    self.patterns_per_channel = (r.val() + 1).clamp(1, 64);
                    for c in &mut self.channels {
                        c.patterns
                            .resize(self.patterns_per_channel as usize, Pattern::default())
                    }
                }
                'i' => {
                    self.instruments_per_channel = (r.val() + 1).clamp(1, 10);
                    for c in &mut self.channels {
                        c.instruments
                            .resize(self.instruments_per_channel as usize, Instrument::default())
                    }
                }
                'r' => {
                    self.parts_per_beat = [3, 4, 6, 8, 12, 24].get(r.val() as usize).copied().unwrap_or(4)
                }
                'o' => {
                    if ver < 3 {
                        let ch = r.val() as usize;
                        let v = r.val().clamp(0, 6);
                        if let Some(c) = self.channels.get_mut(ch) {
                            c.octave = v
                        }
                    } else {
                        for c in &mut self.channels {
                            c.octave = r.val().clamp(0, 6)
                        }
                    }
                }
                'T' => {
                    ii += 1;
                    if ii >= self.instruments_per_channel {
                        ic += 1;
                        ii = 0
                    }
                    let v = r.val().clamp(0, 4);
                    if let Some(i) = self
                        .channels
                        .get_mut(ic)
                        .and_then(|c| c.instruments.get_mut(ii as usize))
                    {
                        i.reset_legacy_type(v);
                        i.pan = 4;
                        i.muted = false
                    }
                }
                'b' => {
                    let (start, count, nb, add) = if ver < 3 {
                        (r.val() as usize, r.val(), 3, 1)
                    } else {
                        (
                            0,
                            self.bar_count,
                            needed(self.patterns_per_channel + if ver < 5 { 0 } else { 1 }),
                            if ver < 5 { 1 } else { 0 },
                        )
                    };
                    let channels = if ver < 3 { 1 } else { self.channel_count() };
                    let len = ((count as usize * channels * nb as usize) + 5) / 6;
                    let mut bits = BitFieldReader::new(r.take(len));
                    for ch in start..start + channels {
                        if let Some(c) = self.channels.get_mut(ch) {
                            c.bars.resize(c.bars.len().max(count as usize), 0);
                            for j in 0..count as usize {
                                c.bars[j] = bits.read(nb) + add
                            }
                        }
                    }
                }
                'p' => {
                    let start = if ver < 3 {
                        let v = r.val() as usize;
                        r.byte();
                        v
                    } else {
                        0
                    };
                    let len = if ver < 3 {
                        r.pair() as usize
                    } else {
                        let n = r.val();
                        let mut len = 0usize;
                        for _ in 0..n.min(5) {
                            len = len.saturating_mul(64).saturating_add(r.val() as usize)
                        }
                        len
                    };
                    let mut bits = BitFieldReader::new(r.take(len));
                    let end = if ver < 3 {
                        start + 1
                    } else {
                        self.channel_count()
                    };
                    for ch in start..end {
                        if ch >= self.channels.len() {
                            break;
                        }
                        self.read_patterns(ch, &mut bits, ver, pin_bits);
                    }
                }
                _ => {
                    // Instrument tags: v2 has an explicit channel, v3–5 store a complete rectangular table.
                    let table = matches!(cmd, 'w' | 'f' | 'd' | 'c' | 'h' | 'v');
                    if table && ver < 6 {
                        let targets: Vec<(usize, usize)> = if ver < 3 {
                            vec![(r.val() as usize, 0)]
                        } else {
                            (0..self.channel_count())
                                .flat_map(|c| {
                                    (0..self.instruments_per_channel as usize).map(move |i| (c, i))
                                })
                                .collect()
                        };
                        for (ch, idx) in targets {
                            let v = r.val();
                            let drum = ch >= self.pitch_channel_count as usize;
                            if let Some(i) = self
                                .channels
                                .get_mut(ch)
                                .and_then(|c| c.instruments.get_mut(idx))
                            {
                                match cmd {
                                    'w' => {
                                        i.wave = v.clamp(0, if ver < 3 || !drum { 8 } else { 4 })
                                    }
                                    'f' => {
                                        i.filter = if ver < 3 {
                                            [1, 3, 4, 5]
                                                .get(v.min(6) as usize)
                                                .copied()
                                                .unwrap_or(0)
                                        } else {
                                            (v + 1).clamp(0, 6)
                                        }
                                    }
                                    'd' => i.transition = v.clamp(0, 4),
                                    'c' => {
                                        i.effect = if ver < 3 {
                                            match v.clamp(0, 5) {
                                                1 => 3,
                                                3 => 5,
                                                x => x,
                                            }
                                        } else {
                                            v.clamp(0, 5)
                                        }
                                    }
                                    'h' => i.chorus = v.clamp(0, 8),
                                    'v' => i.volume = v.clamp(0, 5),
                                    _ => {}
                                }
                            }
                        }
                    } else if let Some(i) = self
                        .channels
                        .get_mut(ic)
                        .and_then(|c| c.instruments.get_mut(ii as usize))
                    {
                        read_instrument(
                            i,
                            cmd,
                            &mut r,
                            ver,
                            ic >= self.pitch_channel_count as usize,
                        )
                    }
                }
            }
        }
    }
    fn read_patterns(&mut self, ch: usize, b: &mut BitFieldReader, ver: i32, pin_bits: i32) {
        let d = ch >= self.pitch_channel_count as usize;
        let c = &mut self.channels[ch];
        let o = if d { 0 } else { c.octave * 12 };
        let mut last = if d { 4 } else { 12 } + o;
        let mut pitches = recent(d, o);
        let mut shapes: Vec<Shape> = vec![];
        c.patterns
            .resize(self.patterns_per_channel as usize, Pattern::default());
        for p in &mut c.patterns {
            *p = Pattern::default();
            p.instrument = b.read(needed(self.instruments_per_channel));
            if ver >= 3 && b.read(1) == 0 {
                continue;
            }
            let mut cur = 0i32;
            let mut guard = 0;
            while cur < self.beats_per_bar * self.parts_per_beat && guard < 4096 {
                guard += 1;
                let old = b.read(1) == 1;
                let idx = if old {
                    b.read_long_tail(0, 0) as usize
                } else {
                    0
                };
                let new = if old { false } else { b.read(1) == 1 };
                if !old && !new {
                    cur = cur.saturating_add(b.read_part_duration());
                    continue;
                }
                let shape = if old {
                    if idx >= shapes.len() {
                        return;
                    }
                    shapes.remove(idx)
                } else {
                    let mut s = Shape {
                        count: 1,
                        volume: 0,
                        pins: vec![],
                        length: 0,
                        bends: 0,
                    };
                    while s.count < 4 && b.read(1) == 1 {
                        s.count += 1
                    }
                    let count = b.read_pin_count().min(4096);
                    s.volume = b.read(pin_bits);
                    for _ in 0..count {
                        let bend = b.read(1) == 1;
                        if bend {
                            s.bends += 1
                        }
                        s.length = s.length.saturating_add(b.read_part_duration());
                        let v = b.read(pin_bits);
                        s.pins.push((bend, s.length, v))
                    }
                    s
                };
                front(&mut shapes, shape.clone(), 10);
                let mut n = Note::new(
                    0,
                    cur,
                    cur.saturating_add(shape.length),
                    shape.volume,
                    false,
                );
                n.pitches.clear();
                n.pins.truncate(1);
                let mut bends = vec![];
                for j in 0..shape.count + shape.bends {
                    let pitch = if b.read(1) == 1 {
                        let idx = b.read(3) as usize;
                        if idx >= pitches.len() {
                            return;
                        }
                        pitches.remove(idx)
                    } else {
                        let interval = b.read_pitch_interval();
                        let mut pitch = last;
                        for _ in 0..interval.abs().min(65536) {
                            pitch += interval.signum();
                            while pitches.contains(&pitch) {
                                pitch += interval.signum()
                            }
                        }
                        pitch
                    };
                    front(&mut pitches, pitch, 8);
                    if j < shape.count {
                        n.pitches.push(pitch)
                    } else {
                        bends.push(pitch)
                    }
                    last = if j == shape.count - 1 {
                        n.pitches[0]
                    } else {
                        pitch
                    }
                }
                bends.insert(0, n.pitches[0]);
                let mut bendidx = 0;
                for (bend, time, volume) in &shape.pins {
                    if *bend {
                        bendidx += 1
                    }
                    n.pins.push(NotePin {
                        interval: bends.get(bendidx).copied().unwrap_or(n.pitches[0])
                            - n.pitches[0],
                        time: *time,
                        volume: *volume,
                    })
                }
                cur = n.end;
                p.notes.push(n);
            }
        }
    }
}
#[derive(Clone)]
struct Shape {
    count: i32,
    volume: i32,
    pins: Vec<(bool, i32, i32)>,
    length: i32,
    bends: i32,
}
struct Chars<'a> {
    bytes: &'a [u8],
    pos: usize,
}
impl<'a> Chars<'a> {
    fn byte(&mut self) -> u8 {
        let b = self.bytes.get(self.pos).copied().unwrap_or(0);
        self.pos = self.pos.saturating_add(1);
        b
    }
    fn val(&mut self) -> i32 {
        decode(self.byte())
    }
    fn pair(&mut self) -> i32 {
        self.val() * 64 + self.val()
    }
    fn take(&mut self, n: usize) -> &'a str {
        let start = self.pos.min(self.bytes.len());
        self.pos = self.pos.saturating_add(n);
        std::str::from_utf8(&self.bytes[start..self.pos.min(self.bytes.len())]).unwrap_or("")
    }
}
fn read_instrument(i: &mut Instrument, t: char, r: &mut Chars, v: i32, drum: bool) {
    match t {
        'w' => {
            i.wave = r.val().clamp(
                0,
                if drum {
                    4
                } else if i.instrument_type >= 3 {
                    width(i.instrument_type) - 1
                } else {
                    8
                },
            );
            if !drum && i.instrument_type >= 3 {
                i.pulse_sequence.fill(i.wave)
            }
        }
        'q' => i.pulse_nes_accurate = r.val() == 1,
        'C' => {
            i.pulse_waveform = r.val().min(1);
            if v < 10 {
                i.pulse_waveform = 0
            }
        }
        'Y' => i.pan = r.val().min(8),
        'U' => i.muted = r.val() == 1,
        'N' => i.noise_type = r.val().min(1),
        'O' => i.noise_mode = r.val().min(1),
        'y' => {
            i.pulse_steps = (r.val() + 1).min(64);
            if v < 9 {
                i.pulse_volume_steps = i.pulse_steps;
                i.pulse_volume_sequence.fill(15)
            }
        }
        'u' => i.pulse_volume_steps = (r.val() + 1).min(64),
        'D' => i.pulse_pitch_steps = (r.val() + 1).min(64),
        'K' => i.pulse_hi_pitch_steps = (r.val() + 1).min(64),
        'H' | 'I' | 'J' | 'M' => {
            let x = r.val().min(17);
            let x = if v < if t == 'M' { 13 } else { 12 } {
                13
            } else {
                x
            };
            match t {
                'H' => i.pulse_duty_tick = x,
                'I' => i.pulse_volume_tick = x,
                'J' => i.pulse_pitch_tick = x,
                _ => i.pulse_hi_pitch_tick = x,
            }
        }
        'x' | 'z' | 'G' | 'L' => {
            let len = if t == 'x' && v < 8 {
                16
            } else if v < 13 {
                12
            } else {
                64
            };
            let max = match t {
                'x' => width(i.instrument_type) - 1,
                'z' => 15,
                'G' => 16,
                _ => 24,
            };
            let a = match t {
                'x' => &mut i.pulse_sequence,
                'z' => &mut i.pulse_volume_sequence,
                'G' => &mut i.pulse_pitch_sequence,
                _ => &mut i.pulse_hi_pitch_sequence,
            };
            for x in a.iter_mut().take(len) {
                *x = r.val().min(max)
            }
            if t == 'x' {
                if v < 8 {
                    i.pulse_steps = 12
                }
                i.wave = i.pulse_sequence[0]
            }
        }
        'f' => i.filter = r.val().min(6),
        'd' => i.transition = r.val().min(4),
        'c' => i.effect = r.val().min(5),
        'h' => i.chorus = r.val().min(8),
        'v' => i.volume = r.val().min(5),
        'A' => i.algorithm = r.val().min(12),
        'F' => i.feedback_type = r.val().min(17),
        'B' => i.feedback_amplitude = r.val().min(15),
        'V' => i.feedback_envelope = r.val().min(14),
        'Q' | 'P' | 'E' => {
            for o in &mut i.operators {
                let x = r.val().min(if t == 'P' { 15 } else { 14 });
                match t {
                    'Q' => o.frequency = x,
                    'P' => o.amplitude = x,
                    _ => o.envelope = x,
                }
            }
        }
        _ => {}
    }
}

// Shared URL/JSON boundary conversion, after all legacy defaults and tags are resolved.
pub(crate) fn sequence_modulators(i: &Instrument) -> Vec<cb_devices::state::Modulator> {
    use cb_devices::state::{ModClock, ModShape, Modulator};
    if !matches!(i.instrument_type, 3 | 4) {
        return vec![];
    }
    let sources = [
        (
            &i.pulse_sequence,
            i.pulse_steps,
            i.pulse_duty_tick,
            0,
            if i.instrument_type == 4 { 0 } else { 3 },
        ),
        (
            &i.pulse_volume_sequence,
            i.pulse_volume_steps,
            i.pulse_volume_tick,
            0,
            15,
        ),
        (
            &i.pulse_pitch_sequence,
            i.pulse_pitch_steps,
            i.pulse_pitch_tick,
            8,
            0,
        ),
        (
            &i.pulse_hi_pitch_sequence,
            i.pulse_hi_pitch_steps,
            i.pulse_hi_pitch_tick,
            12,
            0,
        ),
    ];
    sources
        .into_iter()
        .enumerate()
        .filter_map(|(n, (seq, len, rate, centre, neutral))| {
            let values: Vec<_> = seq
                .iter()
                .take(len.clamp(1, 64) as usize)
                .map(|v| v - centre)
                .collect();
            if values.iter().all(|v| *v == neutral) {
                return None;
            }
            Some(Modulator {
                target: n as u16 + 1,
                clock: ModClock::Time(
                    (crate::config::pulse_tick_ms_options[rate.clamp(0, 17) as usize] * 1000.0)
                        as u32,
                ),
                shape: ModShape::Drawn {
                    values,
                    loop_start: None,
                    release: None,
                },
            })
        })
        .collect()
}

#[cfg(all(test, feature = "test-fixture"))]
mod modulator_tests {
    use super::*;
    use cb_devices::state::{ModShape, ParamValue};
    #[test]
    fn corpus_url_and_json_modulators() {
        let vectors: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../../tests/devices/v16-vectors.json"
        ))
        .unwrap();
        let mut count = 0;
        for v in vectors["vectors"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|v| v["category"] == "corpus")
        {
            let old = Song::from_base64(v["legacyUrl"].as_str().unwrap());
            for (source, actual) in [
                (
                    old.clone(),
                    crate::Song::from_base64(&{let u=v["legacyUrl"].as_str().unwrap();if matches!(u.as_bytes(),[b'7'..=b'9'|b'a'..=b'g',b'n',..]){format!("c{u}")}else{u.to_owned()}}),
                ),
                (
                    Song::from_json(&old.to_json(true, 1, true)),
                    crate::Song::from_json(&old.to_json(true, 1, true)),
                ),
            ] {
                for (c, a) in source.channels.iter().zip(&actual.channels) {
                    for (i, a) in c.instruments.iter().zip(&a.instruments) {
                        let expected = sequence_modulators(i);
                        if matches!(i.instrument_type, 3 | 4) {
                            assert_eq!(
                                a.state.get("modulators"),
                                Some(&ParamValue::Mods(expected.clone()))
                            );
                        }
                        // Reconstruct active fields while retaining dormant legacy neutral metadata.
                        let mut projected = i.clone();
                        for m in expected {
                            let rate = [
                                i.pulse_duty_tick,
                                i.pulse_volume_tick,
                                i.pulse_pitch_tick,
                                i.pulse_hi_pitch_tick,
                            ][m.target as usize - 1];
                            assert_eq!(
                                m.clock,
                                cb_devices::state::ModClock::Time(
                                    (crate::config::pulse_tick_ms_options[rate as usize] * 1000.0)
                                        as u32
                                )
                            );
                            let ModShape::Drawn {
                                values,
                                loop_start: None,
                                release: None,
                            } = m.shape
                            else {
                                panic!()
                            };
                            let (seq, len, centre) = match m.target {
                                1 => (&mut projected.pulse_sequence, &mut projected.pulse_steps, 0),
                                2 => (
                                    &mut projected.pulse_volume_sequence,
                                    &mut projected.pulse_volume_steps,
                                    0,
                                ),
                                3 => (
                                    &mut projected.pulse_pitch_sequence,
                                    &mut projected.pulse_pitch_steps,
                                    8,
                                ),
                                _ => (
                                    &mut projected.pulse_hi_pitch_sequence,
                                    &mut projected.pulse_hi_pitch_steps,
                                    12,
                                ),
                            };
                            *len = values.len() as i32;
                            for (dst, v) in seq.iter_mut().zip(values) {
                                *dst = v + centre;
                            }
                        }
                        assert_eq!(projected, *i);
                        if matches!(i.instrument_type, 3 | 4) {
                            count += 1;
                        }
                    }
                }
            }
        }
        assert!(count > 0);
        eprintln!("T6 corpus pulse/VRC6 instrument imports: {count}");
    }
    #[test]
    fn neutral_signed_and_hidden_tail() {
        for instrument_type in [3, 4] {
            let mut i = Instrument::default();
            i.instrument_type = instrument_type;
            i.pulse_sequence
                .fill(if instrument_type == 4 { 0 } else { 3 });
            assert!(sequence_modulators(&i).is_empty());
            i.pulse_pitch_steps = 2;
            i.pulse_pitch_sequence[0] = 0;
            i.pulse_pitch_sequence[1] = 16;
            i.pulse_pitch_sequence[2] = 9;
            let mods = sequence_modulators(&i);
            assert_eq!(mods.len(), 1);
            assert_eq!(
                mods[0].shape,
                ModShape::Drawn {
                    values: vec![-8, 8],
                    loop_start: None,
                    release: None
                }
            );
        }
    }
}
