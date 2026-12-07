//! PCM arena. Only prepare may grow storage, outside the render callback.
//! Upload writes inactive storage; commit changes metadata only.
#[derive(Clone, Copy, Debug, Default)]
pub struct Sound {
    pub entry: u32,
    pub index: u32,
    pub rate: u32,
    pub channels: usize,
    pub frames: usize,
    offset: usize,
    len: usize,
    active: bool,
    used: bool,
}
pub struct SampleStore {
    pcm: Vec<f32>,
    sounds: [Sound; 256],
    grow: bool,
    dpcm: Vec<(cb_model::DpcmKey, Vec<u8>)>,
}
impl Default for SampleStore {
    fn default() -> Self {
        Self::new(0)
    }
}
impl SampleStore {
    pub fn new(capacity: usize) -> Self {
        Self {
            pcm: vec![0.; capacity],
            sounds: [Sound::default(); 256],
            grow: false,
            dpcm: vec![],
        }
    }
    /// Empty, bounded arena for WASM. Call prepare only from message handling,
    /// never process(): growth can relocate WASM memory and typed array views.
    pub fn growing() -> Self { Self { grow: true, ..Self::new(0) } }
    pub fn allocated_bytes(&self) -> usize { self.pcm.len() * 4 }
    /// Returns a staging token. Planar channels, contiguous in the PCM arena.
    pub fn prepare(
        &mut self,
        entry: u32,
        index: u32,
        rate: u32,
        channels: usize,
        frames: usize,
    ) -> Option<usize> {
        let len = channels.checked_mul(frames)?;
        if rate == 0 || channels == 0 || channels > 32 || len == 0 {
            return None;
        }
        let slot = self.sounds.iter().position(|s| !s.used)?;
        let mut offset: usize = 0;
        loop {
            let end = offset.checked_add(len)?;
            if end > self.pcm.len() {
                const MAX: usize = 8 * 1024 * 1024;
                if !self.grow || end > MAX { return None; }
                let capacity = end.max(16384).next_power_of_two().min(MAX);
                if self.pcm.try_reserve_exact(capacity - self.pcm.len()).is_err() { return None; }
                self.pcm.resize(capacity, 0.0);
            }
            if let Some(s) = self
                .sounds
                .iter()
                .filter(|s| s.used && s.offset < end && s.offset + s.len > offset)
                .min_by_key(|s| s.offset)
            {
                offset = s.offset + s.len;
            } else {
                break;
            }
        }
        self.sounds[slot] = Sound {
            entry,
            index,
            rate,
            channels,
            frames,
            offset,
            len,
            active: false,
            used: true,
        };
        Some(slot + 1)
    }
    pub fn staging_mut(&mut self, token: usize) -> Option<&mut [f32]> {
        let s = self.sounds.get(token.checked_sub(1)?)?;
        if !s.used || s.active {
            return None;
        }
        Some(&mut self.pcm[s.offset..s.offset + s.len])
    }
    pub fn staging_len(&self, token: usize) -> usize {
        token
            .checked_sub(1)
            .and_then(|n| self.sounds.get(n))
            .filter(|s| s.used && !s.active)
            .map_or(0, |s| s.len)
    }
    pub fn commit(&mut self, token: usize) -> bool {
        let Some(slot) = token.checked_sub(1).filter(|&n| n < 256) else {
            return false;
        };
        let sound = self.sounds[slot];
        if !sound.used || sound.active {
            return false;
        }
        for s in &mut self.sounds {
            if s.used && s.active && s.entry == sound.entry && s.index == sound.index {
                *s = Sound::default();
            }
        }
        self.sounds[slot].active = true;
        true
    }
    pub fn discard(&mut self, token: usize) {
        if let Some(s) = token.checked_sub(1).and_then(|n| self.sounds.get_mut(n)) {
            if !s.active {
                *s = Sound::default();
            }
        }
    }
    /// Off-callback derived-form upload. Render only borrows these bytes.
    pub fn install_dpcm(&mut self, key: cb_model::DpcmKey, bytes: &[u8]) -> bool {
        if bytes.is_empty() || bytes.len()>4081 || bytes.len()%16!=1 || !cb_devices::dpcm::valid(&[Some(key.clone())]) {return false;}
        if let Some((_,data))=self.dpcm.iter_mut().find(|(k,_)| *k==key) {*data=bytes.to_vec();return true;}
        if self.dpcm.len()>=128 {return false;}
        self.dpcm.push((key,bytes.to_vec()));true
    }
    pub fn dpcm(&self,key:&cb_model::DpcmKey) -> Option<&[u8]> {self.dpcm.iter().find(|(k,b)| k==key && !b.is_empty()).map(|(_,b)| b.as_slice())}
    /// Native/offline preparation, called before rendering. Never the worklet.
    pub fn prepare_dpcm(&mut self, keys: &[Option<cb_model::DpcmKey>]) {
        use crate::devices::ricoh_2a03::dpcm_encode::{encode,Settings};
        for key in keys.iter().flatten() {
            let cb_model::SampleReference::Sound {entry,sound}=key.sound else {continue;};
            let Some((meta,pcm))=self.get(entry,sound) else {continue;};
            let mut mono=vec![0.0;meta.frames];
            for ch in 0..meta.channels {for (i,x) in mono.iter_mut().enumerate() {*x+=pcm[ch*meta.frames+i]/meta.channels as f32;}}
            let data=encode(&mono,meta.rate,Settings {trim_start:key.trim_start as usize,trim_end:key.trim_end.map_or(usize::MAX,|n|n as usize),gain_centi_db:key.gain,quality:key.quality,start_level:key.start,looped:key.looped});
            if let Ok(data)=data { self.install_dpcm(key.clone(),&data.bytes); }
        }
    }
    pub fn remove(&mut self, entry: u32) {
        for (k,b) in &mut self.dpcm {if match k.sound {cb_model::SampleReference::Sound {entry:e,..}|cb_model::SampleReference::Preset {entry:e,..}=>e==entry} {b.clear();}}
        for s in &mut self.sounds {
            if s.used && s.entry == entry {
                *s = Sound::default();
            }
        }
    }
    pub fn clear(&mut self) {
        self.sounds.fill(Sound::default());
        for (_,b) in &mut self.dpcm {b.clear();}
    }
    pub fn get(&self, entry: u32, index: u32) -> Option<(Sound, &[f32])> {
        let s = *self
            .sounds
            .iter()
            .find(|s| s.used && s.active && s.entry == entry && s.index == index)?;
        Some((s, &self.pcm[s.offset..s.offset + s.len]))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lazy_growth_only_during_prepare() {
        let mut s = SampleStore::growing();
        assert_eq!(s.allocated_bytes(), 0);
        let t = s.prepare(1, 0, 44100, 1, 32000).unwrap();
        assert_eq!(s.allocated_bytes(), 32768 * 4);
        s.staging_mut(t).unwrap().fill(0.5);
        assert!(s.commit(t));
        let bytes = s.allocated_bytes();
        assert_eq!(s.get(1, 0).unwrap().1.len(), 32000);
        s.remove(1); s.clear();
        assert_eq!(s.allocated_bytes(), bytes);
        assert!(s.prepare(2, 0, 44100, 32, usize::MAX).is_none());
        assert!(s.prepare(2, 0, 44100, 1, 8 * 1024 * 1024 + 1).is_none());
    }
    #[test]
    fn atomic_replace_and_reuse() {
        let mut s = SampleStore::new(32);
        let t = s.prepare(7, 0, 44100, 2, 4).unwrap();
        s.staging_mut(t).unwrap().fill(0.5);
        assert!(s.get(7, 0).is_none());
        assert!(s.commit(t));
        let t = s.prepare(7, 0, 48000, 1, 8).unwrap();
        s.staging_mut(t).unwrap().fill(0.25);
        assert_eq!(s.get(7, 0).unwrap().1, &[0.5; 8]);
        assert!(s.commit(t));
        assert_eq!(s.get(7, 0).unwrap().1, &[0.25; 8]);
        s.remove(7);
        assert!(s.get(7, 0).is_none());
        assert!(s.prepare(1, 1, 44100, 1, 32).is_some());
    }
}
