use crate::{
    devices::{Device, NoteCtx},
    jsmath::pow,
    tone::Tone,
};
use cb_model::legacy::{Instrument, Song};
use cb_model::{config as c, Pattern};
// Offline computeTone, legacy synth.ts:3779-4195. No note or pin allocation.
// Device-agnostic: everything instrument-specific goes through `D`.
#[allow(clippy::too_many_arguments)]
pub fn compute<D: Device + ?Sized>(
    t: &mut Tone,
    s: &Song,
    ins: &Instrument,
    pattern: Option<&Pattern>,
    time: i32,
    arp: i32,
    countdown: usize,
    spa: usize,
    n: usize,
    live: Option<(&[i32], i32)>,
) {
    if t.active
        && t.has_mod_release
        && live.is_none()
        && !pattern.is_some_and(|p| {
            p.notes
                .iter()
                .any(|note| note.start <= time && note.end > time)
        })
    {
        // Tempo/sample-rate edits also update clocks during the release tail.
        for j in 0..crate::modulators::sequences::SLOTS {
            t.runners[j].configure(&t.sequences.0[j], t.rate.hz as u32, t.sequence_tick, false);
        }
        if t.release_age.is_none() {
            for j in 0..crate::modulators::sequences::SLOTS {
                t.runners[j].release(&t.sequences.0[j]);
            }
            t.release_age = Some(0);
        }
        t.volume_deltas = [0.0; 4];
        t.phase_delta_scale = 1.0;
        t.filter_scale = 1.0;
        return;
    }
    let cut_release = t.release_age.is_some();
    if cut_release {
        D::cut_release(t, ins);
    }
    let just_pressed = live.is_some_and(|(_, serial)| serial != t.live_input_serial);
    t.live_input_serial = live.map_or(-1, |(_, serial)| serial);
    let was_active = t.active;
    let prev_delta = t.phase_deltas[0];
    let frame = D::frame(s, ins);
    let seconds = 4.0 * spa as f64 / t.rate.hz;
    t.phase_delta_scale = 0.0;
    t.filter = 1.0;
    t.filter_scale = 1.0;
    t.vibrato_scale = 0.0;
    t.harmony_mult = 1.0;
    t.harmony_volume_mult = 1.0;
    t.active = false;
    t.phase_deltas = [0.0; 4];
    t.volume_starts = [0.0; 4];
    t.volume_deltas = [0.0; 4];
    let (
        pitches,
        note_start,
        parts_since,
        pts,
        pte,
        start,
        stop,
        at_start,
        reset,
        interval_start,
        interval_end,
        env_start,
        env_end,
        trans_start,
        trans_end,
        decay_start,
        decay_end,
        linear_volume,
    ) = if let Some((pitches, _)) = live {
        if pitches.is_empty() {
            return;
        }
        (
            pitches, 0, 0, 0.0, 0.0, 0.0, 0.0, false, false, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 1.0,
        )
    } else {
        let mut note = None;
        let mut prev = None;
        if let Some(p) = pattern {
            for x in &p.notes {
                if x.end <= time {
                    prev = Some(x);
                } else if x.start <= time && x.end > time {
                    note = Some(x);
                } else if x.start > time {
                    break;
                }
            }
        }
        // The note this one starts against, whatever its instrument.
        let adjacent=matches!((note,prev),(Some(a),Some(b)) if b.end==a.start).then(||prev.unwrap());
        let changed_instrument=matches!((note,prev),(Some(a),Some(b)) if a.instrument.is_some() && a.instrument!=b.instrument);
        if let (Some(a), Some(b)) = (note, prev) {
            if b.end != a.start || a.instrument != b.instrument {
                prev = None;
            }
        }
        let Some(note) = note else {
            D::silent(t, ins, was_active, prev_delta, n);
            return;
        };
        if note.pins.len() < 2 || note.pitches.is_empty() {
            return;
        }
        let mut end = 1;
        while end < note.pins.len() - 1 {
            if note.pins[end].time + note.start > time {
                break;
            }
            end += 1;
        }
        let a = &note.pins[end - 1];
        let b = &note.pins[end];
        let tick = (time * 4 + arp) as f64;
        let start = 1.0 - countdown as f64 / spa as f64;
        let at_start = tick + start - (note.start * 4) as f64 == 0.0;
        // `continuation_parts` is the time the sound had already played when this note began.
        if ins.transition == crate::modulators::transition::CONTINUE {
            // Carried on from the note before; at a bar line the transport has set it.
            if !was_active {
                t.continuation_parts = 0;
            } else if at_start && note.start != 0 {
                t.continuation_parts = adjacent.map_or(0, |p| t.continuation_parts + p.end - p.start);
            }
        } else if note.start!=0 || !note.continues_last_pattern || !was_active {
            t.continuation_parts=0;
        }
        let force_continue=t.continuation_parts>0;
        let ps = ((note.start + a.time) * 4) as f64;
        let pe = ((note.start + b.time) * 4) as f64;
        let rs = (tick - ps) / (pe - ps);
        let re = (tick + 1.0 - ps) / (pe - ps);
        let av = a.volume as f64 / 5.0;
        let bv = b.volume as f64 / 5.0;
        let evs = av + (bv - av) * rs;
        let eve = av + (bv - av) * re;
        let mut its = a.interval as f64 + (b.interval - a.interval) as f64 * rs;
        let ite = a.interval as f64 + (b.interval - a.interval) as f64 * re;
        let pts = a.time as f64 + (b.time - a.time) as f64 * rs;
        let pte = a.time as f64 + (b.time - a.time) as f64 * re;
        let mut dts = pts + t.continuation_parts as f64;
        let dte = pte + t.continuation_parts as f64;
        let stop = 1.0 - (countdown - n) as f64 / spa as f64;
        let reset = at_start;
        let mut reset = reset;
        let mut tvs = 1.0;
        crate::modulators::transition::apply(
            ins, note, prev, tick, &mut reset, &mut tvs, &mut its, &mut dts, D::CHORD_ARP,
        );
        if changed_instrument && at_start {reset=true;}
        if force_continue {reset=false;tvs=1.0;}
        let interval_start = its + (ite - its) * start;
        let interval_end = its + (ite - its) * stop;
        let env_start = pow((evs + (eve - evs) * start) / 3.0, 1.5);
        let env_end = pow((evs + (eve - evs) * stop) / 3.0, 1.5);
        let trans_start = tvs + (1.0 - tvs) * start;
        let trans_end = tvs + (1.0 - tvs) * stop;
        let decay_start = dts + (dte - dts) * start;
        let decay_end = dts + (dte - dts) * stop;
        (
            &note.pitches[..],
            note.start,
            time - note.start + t.continuation_parts,
            pts,
            pte,
            start,
            stop,
            at_start && !force_continue,
            reset,
            interval_start,
            interval_end,
            env_start,
            env_end,
            trans_start,
            trans_end,
            decay_start,
            decay_end,
            (evs + (eve - evs) * start) / 3.0,
        )
    };
    t.active = true;
    // Pitch shift and detune move the note itself, so every frequency and hardware period sees them.
    let (interval_start, interval_end) = t.pitch_offset.apply(frame.scale, interval_start, interval_end);
    let ctx = NoteCtx {
        s,
        ins,
        pitches,
        note_start,
        parts_since,
        pts,
        pte,
        start,
        stop,
        reset,
        interval_start,
        interval_end,
        env_start,
        env_end,
        trans_start,
        trans_end,
        decay_start,
        decay_end,
        linear_volume,
        arp,
        seconds,
        n,
        frame,
    };
    D::note_on(t, &ctx, at_start || just_pressed || cut_release);
    D::params(t, &ctx);
}

// Shared single-oscillator parameter path (chip, pulse, noise devices).
pub fn oscillator_params<D: Device + ?Sized>(t: &mut Tone, ctx: &NoteCtx) {
    let NoteCtx {
        ins,
        pitches,
        parts_since,
        interval_start,
        interval_end,
        env_start,
        env_end,
        trans_start,
        trans_end,
        arp,
        n,
        frame,
        ..
    } = *ctx;
    let (scale, damping) = (frame.scale, frame.damping);
    // A chip chord sounds as its base note here; the render steps the other pitches.
    let base;
    let pitches = if D::CHORD_ARP {
        base = [t.chord_arp.set(pitches)];
        &base[..]
    } else {
        pitches
    };
    let pitch = crate::modulators::chord::apply(t, ins, pitches, arp, damping);
    t.note_pitch = pitch;
    let sp = (pitch + interval_start) * scale;
    let ep = (pitch + interval_end) * scale;
    let mut pvs = pow(2.0, -sp / damping);
    let mut pve = pow(2.0, -ep / damping);
    let (sf, ef) = D::frequencies(ctx, pitch, sp, ep, &mut pvs, &mut pve);
    let sample_time = 1.0 / t.rate.hz;
    let svm = D::source_volume(t, ctx, sf, sample_time);
    if ctx.reset {
        D::on_reset(t);
    }
    t.phase_deltas[0] = sf * sample_time;
    let ivm = crate::mixer::volume(ins.volume);
    let (env_start, env_end) = D::envelope(t, ctx, env_start, env_end);
    t.volume_starts[0] = trans_start * env_start * pvs * svm * ivm;
    let vend = trans_end * env_end * pve * svm * ivm;
    t.volume_deltas[0] = (vend - t.volume_starts[0]) / n as f64;
    t.phase_delta_scale = D::phase_delta_scale(ctx, sf, ef);
    crate::modulators::vibrato::apply(t, ins, parts_since);
}

// Legacy synth.ts:3755; envelope arithmetic is intentionally left-associated.
pub(crate) fn operator_envelope(e: i32, time: f64, beats: f64, custom: f64) -> f64 {
    let e = e as usize;
    let speed = c::operator_envelope_speed[e];
    match c::operator_envelope_type[e] as i32 {
        0 => custom,
        1 => 1.0,
        4 => {
            let curve = 1.0 / (1.0 + time * speed);
            if c::operator_envelope_inverted[e] {
                1.0 - curve
            } else {
                curve
            }
        }
        5 => 0.5 - crate::jsmath::cos(beats * 2.0 * std::f64::consts::PI * speed) * 0.5,
        2 => (2.0 - time * 10.0).max(1.0),
        3 => {
            let attack = 0.25 / libm::sqrt(speed);
            if time < attack {
                time / attack
            } else {
                1.0 / (1.0 + (time - attack) * speed)
            }
        }
        _ => unreachable!(),
    }
}

#[cfg(test)]
mod per_note_tests {
    use super::*;
    struct Inspect;
    impl Device for Inspect {
        fn params(t:&mut Tone,ctx:&NoteCtx){t.sample=if ctx.reset {1.0} else {0.0};t.phase_deltas[0]=ctx.interval_start;}
        fn source_volume(_: &mut Tone,_:&NoteCtx,_:f64,_:f64)->f64 {1.0}
        fn render(_: &mut Tone,_:&Instrument,_:&mut [f32],_:&crate::devices::RenderCtx){}
    }
    #[test]
    fn changed_instrument_attacks_instead_of_sliding_or_legato() {
        let song=cb_model::Song::default().to_legacy();
        let mut pattern=Pattern::default();
        let mut first=cb_model::Note::new(24,0,4,15,false);first.instrument=Some(0);
        let mut second=cb_model::Note::new(30,4,8,15,false);second.instrument=Some(1);
        pattern.notes=vec![first,second];
        for transition in [0,3,4] {
            let mut ins=song.channels[0].instruments[0].clone();ins.transition=transition;
            let mut tone=Tone::default();
            compute::<Inspect>(&mut tone,&song,&ins,Some(&pattern),4,0,100,100,1,None);
            assert_eq!(tone.sample,1.0,"fresh attack for transition {transition}");assert_eq!(tone.phase_deltas[0],0.0);
            pattern.notes[1].instrument=Some(0);
            compute::<Inspect>(&mut tone,&song,&ins,Some(&pattern),4,0,100,100,1,None);
            assert_eq!(tone.sample,0.0,"same instrument keeps transition {transition}");
            pattern.notes[1].instrument=Some(1);
        }
    }
}
