// MIT. Precise-BPM tick grid.
#![cfg(not(feature = "floor-ticks"))]
use cb_engine::Synth;
use cb_model::{Note, Song};

fn metal_crusher_song() -> Song {
    let mut song = Song::default();
    song.bpm = 23226;
    song.parts_per_beat = 8;
    song.rhythm=8;song.voice_parts_per_beat=8;
    song.beats_per_bar = 8;
    song.bar_count = 4;
    song.loop_start = 0;
    song.loop_length = 4;
    for c in &mut song.channels {
        c.bars = vec![1, 1, 1, 1];
    }
    song.channels[0].patterns[0].notes = (0..64).step_by(3).map(|p| Note::new(36 + p % 12, p, p + 1, 3, false)).collect();
    song
}

#[test]
fn tick_lengths_follow_the_closed_form_grid() {
    let song = metal_crusher_song();
    for (hz, nominal, exact) in [(44100.0f64, 356usize, 44100.0f64 * 6000.0 / (23226.0 * 32.0)), (48000.0, 387, 48000.0f64 * 6000.0 / (23226.0 * 32.0))] {
        let mut s = Synth::new(&song);
        s.rate = cb_engine::rate::Rate::new(hz);
        assert_eq!(s.nominal_spa(), nominal, "{hz}");
        let ticks = 4 * 8 * 8 * 4u64; // 4 bars of 8 beats x 8 parts x 4 ticks
        for k in 0..ticks {
            let len = s.tick_start(k + 1) - s.tick_start(k);
            assert!(len == exact.floor() as u64 || len == exact.ceil() as u64, "{hz} tick {k}: {len}");
            // Exact integer quotient (f64 operands stay below 2^53, so the engine is exact).
            assert_eq!(s.tick_start(k), k * hz as u64 * 6000 / (23226 * 32), "{hz} tick {k}");
        }
        // No drift: the song length is the exact grid end, not ticks * floor(spa).
        s.enable_outro = true;
        s.loop_count = 1;
        assert_eq!(s.total_samples() as u64, s.tick_start(ticks));
        assert!((s.total_samples() as f64 - ticks as f64 * exact).abs() < 1.0);
    }
}

#[test]
fn chunked_render_lands_every_tick_on_the_grid_and_seek_agrees() {
    let song = metal_crusher_song();
    let mut s = Synth::new(&song);
    s.enable_outro = true;
    s.loop_count = 1;
    s.play();
    let total = s.total_samples() as usize;
    let (mut l, mut r) = (vec![0.0; 4097], vec![0.0; 4097]);
    let mut done = 0usize;
    let mut chunk = 0usize;
    while done < total {
        let n = [1, 3, 127, 4097, 17, 2048][chunk % 6].min(total - done);
        s.synthesize(&mut l[..n], &mut r[..n]);
        done += n;
        chunk += 1;
        // Transport position after `done` samples matches the closed form.
        if done < total {
            let k = (((s.bar as u64 * 8 + s.beat as u64) * 8 + s.part as u64) * 4) + s.arpeggio as u64;
            assert_eq!(s.tick_start(k + 1) as usize - done, s.countdown, "after {done} samples");
            let head = s.playhead;
            let mut seeker = Synth::new(&song);
            seeker.seek(head);
            assert_eq!((seeker.bar, seeker.beat, seeker.part, seeker.arpeggio), (s.bar, s.beat, s.part, s.arpeggio), "seek {head}");
            assert!(seeker.countdown.abs_diff(s.countdown) <= 1, "seek countdown {head}");
        }
    }
    assert!(s.ended || s.bar == 0);
}
