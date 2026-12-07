// MIT. Stable modulator targets and canonical state sanitization.
use crate::state::{ModClock, ModShape, Modulator};
use serde::Serialize;
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Combine {
    Replace,
    LegacyVolume15,
    LegacyPulsePitch,
    /// Absolute arpeggio in semitones (2A03 noise: period-index steps).
    Semitones,
    /// FT-native pitch: relative, accumulating every frame in timer-period units
    /// (positive = longer period = lower pitch), applied to the channel's period.
    PeriodAccum,
    /// Fixed arpeggio: absolute note-editor pitch, independent of the played note;
    /// the written note sounds again after a finite sequence ends.
    FixedNote,
    /// Relative arpeggio: semitone offsets accumulate every frame, reset per note.
    SemitonesAccum,
}
#[derive(Clone, Debug, Serialize)]
pub struct ModTarget {
    pub id: &'static str,
    pub key: u16,
    pub name: &'static str,
    pub min: i32,
    pub max: i32,
    pub neutral: i32,
    pub combine: Combine,
    pub devices: Vec<&'static str>,
    pub labels: Vec<String>,
}
pub fn descriptors() -> Vec<ModTarget> {
    [
        ("duty", 1, "Duty", 0, 7, 3, Combine::Replace),
        ("volume4", 2, "Volume", 0, 15, 15, Combine::LegacyVolume15),
        (
            "pitch_coarse",
            3,
            "Semitone pitch",
            -8,
            8,
            0,
            Combine::LegacyPulsePitch,
        ),
        (
            "pitch_fine",
            4,
            "Semitone fine pitch",
            -12,
            12,
            0,
            Combine::LegacyPulsePitch,
        ),
    ]
    .into_iter()
    .map(|(id, key, name, min, max, neutral, combine)| ModTarget {
        id,
        key,
        name,
        min,
        max,
        neutral,
        combine,
        devices: if key == 2 { vec!["2a03_pulse", "vrc6", "noise"] } else { vec!["2a03_pulse", "vrc6"] },
        labels: vec![],
    })
    .chain(
        [
            ("arpeggio", 7, "Arpeggio", -48, 48, 0, Combine::Semitones, &["2a03_pulse", "vrc6", "noise"][..], &[][..]),
            ("period_pitch", 9, "Pitch", -128, 127, 0, Combine::PeriodAccum, &["2a03_pulse", "vrc6"][..], &[][..]),
            ("period_hi_pitch", 10, "Hi Pitch", -128, 127, 0, Combine::PeriodAccum, &["2a03_pulse", "vrc6"][..], &[][..]),
            ("arpeggio_fixed", 11, "Arpeggio (fixed)", 0, 127, 36, Combine::FixedNote, &["2a03_pulse", "vrc6"][..], &[][..]),
            ("arpeggio_relative", 12, "Arpeggio (relative)", -48, 48, 0, Combine::SemitonesAccum, &["2a03_pulse", "vrc6"][..], &[][..]),
            ("noise_mode", 8, "Noise mode", 0, 1, 0, Combine::Replace, &["noise"][..], &["long", "short"][..]),
            // VRC6 saw only: bit 5 of the six-bit accumulator rate (FamiTracker V01 / duty 1).
            ("saw_volume_high", 13, "Volume high bit", 0, 1, 0, Combine::Replace, &["vrc6"][..], &["V00", "V01"][..]),
        ]
        .into_iter()
        .map(|(id, key, name, min, max, neutral, combine, devices, labels)| ModTarget {
            id,
            key,
            name,
            min,
            max,
            neutral,
            combine,
            devices: devices.to_vec(),
            labels: labels.iter().map(|s| s.to_string()).collect(),
        }),
    )
    .collect()
}
/// A stored time that equals a legacy pulse step option (2..20 ms) is a historical
/// tick-style clock, canonicalized to one NTSC frame (16667 us). Any other time is the
/// module's engine frame (e.g. PAL 50 Hz = 20000 us, written 20001 so it is not a legacy
/// option) and clocks frame sequences. Only 800..1 Hz engines are honoured; any other value is canonicalized.
pub fn honoured_frame_us(clock: &ModClock) -> u32 {
    match clock {
        ModClock::Time(us) if (1250..=1_000_000).contains(us) && !crate::config::pulse_tick_ms_options.iter().any(|ms| (*ms * 1000.) as u32 == *us) => *us,
        _ => 16667,
    }
}
pub fn sanitize(device: u16, mut mods: Vec<Modulator>) -> Vec<Modulator> {
    let r = crate::registry();
    let Some(d) = r.devices.iter().find(|d| d.key == device) else {
        return vec![];
    };
    mods.retain_mut(|m| {
        let Some(t) = r
            .mod_targets
            .iter()
            .find(|t| t.key == m.target && t.devices.contains(&d.id.as_str()))
        else {
            return false;
        };
        match &mut m.clock {
            ModClock::Tick(n) => *n = (*n).clamp(1, 16),
            ModClock::Time(us) => *us = (*us).max(1),
        }
        if let ModShape::Drawn {
            values,
            loop_start,
            release,
        } = &mut m.shape
        {
            values.truncate(64);
            if values.is_empty() {
                values.push(t.neutral)
            }
            for v in values.iter_mut() {
                *v = (*v).clamp(t.min, t.max)
            }
            if loop_start.is_some_and(|n| n as usize >= values.len()) {
                *loop_start = None
            }
            if release.is_some_and(|n| n as usize >= values.len()) {
                *release = None
            }
        }
        true
    });
    mods.sort_by_key(|m| m.target);
    mods.dedup_by_key(|m| m.target);
    mods
}
