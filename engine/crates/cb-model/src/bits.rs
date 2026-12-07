// Legacy synth.ts:737–855. Missing bits are zero; bounded long tails prevent malformed-input resource exhaustion.
pub const BASE64: &[u8; 64] = b"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
pub fn decode(c: u8) -> i32 {
    match c {
        b'0'..=b'9' => (c - b'0') as i32,
        b'a'..=b'z' => (c - b'a' + 10) as i32,
        b'A'..=b'Z' => (c - b'A' + 36) as i32,
        b'-' | b'.' => 62,
        b'_' => 63,
        _ => 0,
    }
}
pub fn encode(v: i32) -> char {
    BASE64.get(v as usize).copied().unwrap_or(0) as char
}
#[derive(Default, Clone)]
pub struct BitFieldWriter {
    bits: Vec<u8>,
}
impl BitFieldWriter {
    pub fn write(&mut self, n: i32, v: i32) {
        for i in (0..n.min(32)).rev() {
            self.bits.push(((v as u32 >> i) & 1) as u8)
        }
    }
    pub fn write_long_tail(&mut self, min: i32, n: i32, v: i32) {
        let mut v = (v - min).max(0) as u32;
        let mut n = n as u32;
        while n < 30 && v >= (1 << n) {
            self.bits.push(1);
            v -= 1 << n;
            n += 1
        }
        self.bits.push(0);
        self.write(n as i32, v as i32)
    }
    pub fn write_part_duration(&mut self, v: i32) {
        self.write_long_tail(1, 2, v)
    }
    pub fn write_pin_count(&mut self, v: i32) {
        self.write_long_tail(1, 0, v)
    }
    pub fn write_pitch_interval(&mut self, v: i32) {
        self.write(1, (v < 0) as i32);
        self.write_long_tail(1, 3, v.saturating_abs())
    }
    pub fn concat(&mut self, o: &Self) {
        self.bits.extend(&o.bits)
    }
    pub fn to_base64(&self) -> String {
        self.bits
            .chunks(6)
            .map(|c| {
                encode(
                    c.iter()
                        .enumerate()
                        .map(|(i, v)| (*v as i32) << (5 - i))
                        .sum(),
                )
            })
            .collect()
    }
}
pub struct BitFieldReader {
    bits: Vec<u8>,
    index: usize,
}
impl BitFieldReader {
    pub fn new(s: &str) -> Self {
        Self {
            bits: s
                .bytes()
                .flat_map(|c| {
                    let v = decode(c);
                    (0..6).rev().map(move |i| ((v >> i) & 1) as u8)
                })
                .collect(),
            index: 0,
        }
    }
    pub(crate) fn consumed_chars(&self) -> usize {
        self.index.div_ceil(6)
    }
    fn bit(&mut self) -> i32 {
        let v = self.bits.get(self.index).copied().unwrap_or(0);
        self.index = self.index.saturating_add(1);
        v as i32
    }
    pub fn read(&mut self, n: i32) -> i32 {
        let mut r = 0i32;
        for _ in 0..n.min(32) {
            r = r.wrapping_shl(1) + self.bit()
        }
        r
    }
    pub fn read_long_tail(&mut self, min: i32, n: i32) -> i32 {
        let mut r = min;
        let mut n = n;
        while self.bit() != 0 && n < 20 {
            r += 1 << n;
            n += 1
        }
        for i in (0..n).rev() {
            r += self.bit() << i
        }
        r
    }
    pub fn read_part_duration(&mut self) -> i32 {
        self.read_long_tail(1, 2)
    }
    pub fn read_pin_count(&mut self) -> i32 {
        self.read_long_tail(1, 0)
    }
    pub fn read_pitch_interval(&mut self) -> i32 {
        let sign = self.read(1);
        let v = self.read_long_tail(1, 3);
        if sign != 0 {
            -v
        } else {
            v
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn long_tails() {
        for v in 1..1024 {
            let mut w = BitFieldWriter::default();
            w.write_part_duration(v);
            w.write_pitch_interval(-v);
            let mut r = BitFieldReader::new(&w.to_base64());
            assert_eq!(r.read_part_duration(), v);
            assert_eq!(r.read_pitch_interval(), -v);
        }
    }
    #[test]
    fn aliases() {
        assert_eq!(decode(b'.'), 62);
        assert_eq!(encode(62), '-');
    }
}
