//! Plain C ABI. Handles and buffers belong to the calling WASM instance.
//! Every pointer must be allocated by this module; length must match allocation.
use cb_engine::{rate::Rate, Synth};
use cb_model::Song;
pub struct Engine {
    synth: Synth,
    dpcm_cache: cb_engine::devices::ricoh_2a03::dpcm_encode::Cache,
    left: [f32; 4096],
    right: [f32; 4096],
}
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
}
#[no_mangle]
pub unsafe extern "C" fn free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
    }
}
#[no_mangle]
pub extern "C" fn engine_new(sample_rate: f64) -> *mut Engine {
    if !sample_rate.is_finite() || !(8000.0..=384000.0).contains(&sample_rate) {
        return std::ptr::null_mut();
    }
    let mut synth = Synth::new(&Song::from_base64(""));
    synth.rate = Rate::new(sample_rate);
    synth.samples = cb_engine::samples::SampleStore::growing();
    Box::into_raw(Box::new(Engine {
        synth,
        dpcm_cache: Default::default(),
        left: [0.0; 4096],
        right: [0.0; 4096],
    }))
}
#[no_mangle]
pub unsafe extern "C" fn engine_free(e: *mut Engine) {
    if !e.is_null() {
        drop(Box::from_raw(e));
    }
}
#[no_mangle]
pub unsafe extern "C" fn set_song(e: *mut Engine, ptr: *const u8, len: usize) -> i32 {
    let Ok(text) = std::str::from_utf8(std::slice::from_raw_parts(ptr, len)) else {
        return 0;
    };
    (*e).synth.set_song(Song::from_base64(text));
    1
}
#[no_mangle]
pub unsafe extern "C" fn render(e: *mut Engine, frames: usize) -> i32 {
    if frames > 4096 {
        return 0;
    }
    let e = &mut *e;
    e.synth
        .synthesize(&mut e.left[..frames], &mut e.right[..frames]);
    1
}
#[no_mangle]
pub unsafe extern "C" fn left_ptr(e: *mut Engine) -> *const f32 {
    (*e).left.as_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn right_ptr(e: *mut Engine) -> *const f32 {
    (*e).right.as_ptr()
}
// Properties: volume, loopCount, enableIntro, enableOutro, playhead, playing.
#[no_mangle]
pub unsafe extern "C" fn set_property(e: *mut Engine, key: u32, value: f64) {
    let s = &mut (*e).synth;
    match key {
        0 => s.volume = value,
        1 => s.loop_count = value as i32,
        2 => s.enable_intro = value != 0.0,
        3 => s.enable_outro = value != 0.0,
        4 => s.seek(value),
        5 => {
            if value == 0.0 {
                s.pause();
            } else {
                s.play();
            }
        }
        _ => {}
    }
}
// Additional read-only properties: bar, beat, totalSamples, sampleRate, ended.
#[no_mangle]
pub unsafe extern "C" fn get_property(e: *mut Engine, key: u32) -> f64 {
    let s = &(*e).synth;
    match key {
        0 => s.volume,
        1 => s.loop_count as f64,
        2 => s.enable_intro as u8 as f64,
        3 => s.enable_outro as u8 as f64,
        4 => s.playhead,
        5 => (!s.paused) as u8 as f64,
        6 => s.bar as f64,
        7 => s.beat as f64,
        8 => s.total_samples() as f64,
        9 => s.rate.hz,
        10 => s.preview_active as u8 as f64,
        11 => s.live_input_serial as f64,
        12 => s.ended as u8 as f64,
        _ => 0.0,
    }
}
#[no_mangle]
pub unsafe extern "C" fn transport(e: *mut Engine, command: u32, value: i32) {
    let s = &mut (*e).synth;
    match command {
        0 => s.snap_to_start(),
        1 => s.snap_to_bar(value),
        2 => s.next_bar(),
        3 => s.prev_bar(),
        _ => {}
    }
}

#[no_mangle]
pub unsafe extern "C" fn process(e: *mut Engine, frames: usize) -> i32 {
    if frames > 4096 {
        return 0;
    }
    let e = &mut *e;
    e.synth
        .process(&mut e.left[..frames], &mut e.right[..frames]);
    1
}
// Piano/preview pitch lists are little-endian i32, at most four pitches.
#[no_mangle]
pub unsafe extern "C" fn live_input(
    e: *mut Engine,
    channel: u32,
    instrument: u32,
    ptr: *const i32,
    count: usize,
    pressed: u32,
) {
    if count > 4 {
        return;
    }
    let s = &mut (*e).synth;
    s.piano_channel = channel as usize;
    s.piano_instrument = instrument as usize;
    s.piano_pitches.clear();
    s.piano_pitches
        .extend_from_slice(std::slice::from_raw_parts(ptr, count));
    s.set_piano_pressed(pressed != 0);
}
#[no_mangle]
pub unsafe extern "C" fn preview(
    e: *mut Engine,
    channel: u32,
    instrument: u32,
    ptr: *const i32,
    count: usize,
    duration: i32,
) {
    if count > 4 {
        return;
    }
    (*e).synth.preview(
        channel as usize,
        std::slice::from_raw_parts(ptr, count),
        instrument as usize,
        duration,
    );
}
#[no_mangle]
pub unsafe extern "C" fn stop_preview(e: *mut Engine) {
    (*e).synth.stop_preview();
}

#[no_mangle]
pub unsafe extern "C" fn total_samples(e: *mut Engine) -> f64 {
    (*e).synth.total_samples() as f64
}
#[no_mangle]
pub unsafe extern "C" fn total_seconds(e: *mut Engine) -> f64 {
    (*e).synth.total_samples() as f64 / (*e).synth.rate.hz
}
#[no_mangle]
pub unsafe extern "C" fn total_bars(e: *mut Engine) -> i32 {
    (*e).synth.song.bar_count
}
#[no_mangle]
pub unsafe extern "C" fn play(e: *mut Engine) {
    set_property(e, 5, 1.0);
}
#[no_mangle]
pub unsafe extern "C" fn pause(e: *mut Engine) {
    set_property(e, 5, 0.0);
}
#[no_mangle]
pub unsafe extern "C" fn playhead(e: *mut Engine) -> f64 {
    get_property(e, 4)
}
#[no_mangle]
pub unsafe extern "C" fn playing(e: *mut Engine) -> u32 {
    (!(*e).synth.paused) as u32
}
#[no_mangle]
pub unsafe extern "C" fn ended(e: *mut Engine) -> u32 {
    (*e).synth.ended as u32
}

// Resumable playback ABI. Hosts defer all commands between begin and completion.
#[no_mangle]
pub unsafe extern "C" fn process_begin(e: *mut Engine) {
    let e = &mut *e;
    e.synth
        .begin_process(&mut e.left[..2048], &mut e.right[..2048]);
}
#[no_mangle]
pub unsafe extern "C" fn process_step(e: *mut Engine) -> u32 {
    let e = &mut *e;
    let budget = e.synth.block_budget(16);
    if e.synth
        .step_block(&mut e.left[..2048], &mut e.right[..2048], budget)
    {
        e.synth.finish_process(2048);
        1
    } else {
        0
    }
}

#[no_mangle]
pub unsafe extern "C" fn prepare_song(ptr: *const u8, len: usize) -> *mut cb_engine::PreparedSong {
    let text = std::str::from_utf8(std::slice::from_raw_parts(ptr, len)).unwrap_or("");
    Box::into_raw(Box::new(cb_engine::PreparedSong::new(&Song::from_base64(
        text,
    ))))
}
#[no_mangle]
pub unsafe extern "C" fn commit_song(e: *mut Engine, song: *mut cb_engine::PreparedSong) {
    (*e).synth.set_prepared(*Box::from_raw(song));
}
#[no_mangle]
pub unsafe extern "C" fn discard_song(song: *mut cb_engine::PreparedSong) {
    drop(Box::from_raw(song));
}

// PCM upload ABI. prepare/ptr/copy/commit never allocate after engine_new.
// Tokens are private to this engine. Planar f32 data is copied before commit.
#[no_mangle]
pub unsafe extern "C" fn sample_prepare(
    e: *mut Engine,
    entry: u32,
    sound: u32,
    rate: u32,
    channels: usize,
    frames: usize,
) -> usize {
    (*e).synth
        .samples
        .prepare(entry, sound, rate, channels, frames)
        .unwrap_or(0)
}
#[no_mangle]
pub unsafe extern "C" fn sample_ptr(e: *mut Engine, token: usize) -> *mut f32 {
    (*e).synth
        .samples
        .staging_mut(token)
        .map(|s| s.as_mut_ptr())
        .unwrap_or(std::ptr::null_mut())
}
#[no_mangle]
pub unsafe extern "C" fn sample_commit(e: *mut Engine, token: usize) -> i32 {
    (*e).synth.samples.commit(token) as i32
}
#[no_mangle]
pub unsafe extern "C" fn sample_discard(e: *mut Engine, token: usize) {
    (*e).synth.samples.discard(token);
}
#[no_mangle]
pub unsafe extern "C" fn sample_remove(e: *mut Engine, entry: u32) {
    (*e).synth.samples.remove(entry);
}
#[no_mangle]
pub unsafe extern "C" fn samples_clear(e: *mut Engine) {
    (*e).synth.samples.clear();
}

#[no_mangle]
pub unsafe extern "C" fn sample_len(e: *mut Engine, token: usize) -> usize {
    (*e).synth.samples.staging_len(token)
}

// Conversion is a main-thread API, never called by process/process_step.
// Its returned handle owns the bytes and DAC overlay until dpcm_free.
pub struct DpcmResult {
    encoded: cb_engine::devices::ricoh_2a03::dpcm_encode::Encoded,
    overlay: Vec<u8>,
}
#[no_mangle]
pub unsafe extern "C" fn dpcm_encode(
    e: *mut Engine,
    entry: u32,
    sound: u32,
    hash_ptr: *const u8,
    hash_len: usize,
    trim_start: usize,
    trim_end: usize,
    gain_centi_db: i32,
    quality: u32,
    start_level: i32,
    looped: i32,
) -> *mut DpcmResult {
    use cb_engine::devices::ricoh_2a03::dpcm_encode as d;
    if quality > 15
        || !(-1200..=1200).contains(&gain_centi_db)
        || !(-1..=127).contains(&start_level)
    {
        return std::ptr::null_mut();
    }
    let Ok(hash) = std::str::from_utf8(std::slice::from_raw_parts(hash_ptr, hash_len)) else {
        return std::ptr::null_mut();
    };
    let engine = &mut *e;
    let Some((meta, pcm)) = engine.synth.samples.get(entry, sound) else {
        return std::ptr::null_mut();
    };
    let mut mono = vec![0.; meta.frames];
    for channel in pcm.chunks(meta.frames) {
        for (m, n) in mono.iter_mut().zip(channel) {
            *m += *n / meta.channels as f32;
        }
    }
    let settings = d::Settings {
        trim_start,
        trim_end,
        gain_centi_db: gain_centi_db as i16,
        quality: quality as u8,
        start_level: if start_level < 0 {
            None
        } else {
            Some(start_level as u8)
        },
        looped: looped != 0,
    };
    // Include sound index: a SoundFont file has multiple originals under one hash.
    let key = format!("{hash}:{entry}:{sound}");
    let Ok(encoded) = engine
        .dpcm_cache
        .get_or_encode(&key, &mono, meta.rate, settings)
    else {
        return std::ptr::null_mut();
    };
    Box::into_raw(Box::new(DpcmResult {
        overlay: d::decode(&encoded.bytes, encoded.initial_level),
        encoded: encoded.clone(),
    }))
}
#[no_mangle]
pub unsafe extern "C" fn dpcm_bytes(r: *const DpcmResult) -> *const u8 {
    (*r).encoded.bytes.as_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn dpcm_overlay(r: *const DpcmResult) -> *const u8 {
    (*r).overlay.as_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn dpcm_length(r: *const DpcmResult) -> usize {
    (*r).encoded.bytes.len()
}
#[no_mangle]
pub unsafe extern "C" fn dpcm_info(r: *const DpcmResult, key: u32) -> f64 {
    let r = &(*r).encoded;
    match key {
        0 => r.initial_level as f64,
        1 => r.final_level as f64,
        2 => r.source_frames as f64,
        3 => r.encoded_bits as f64,
        4 => r.truncated as u8 as f64,
        5 => r.cut_frame,
        6 => r.rate,
        _ => 0.,
    }
}
#[no_mangle]
pub unsafe extern "C" fn dpcm_free(r: *mut DpcmResult) {
    if !r.is_null() {
        drop(Box::from_raw(r));
    }
}

/// Derived bytes arrive from the main-thread encoder, never encoded in process().
#[no_mangle]
pub unsafe extern "C" fn dpcm_install(e:*mut Engine,key:*const u8,key_len:usize,bytes:*const u8,len:usize)->i32 {
    if key_len>4096 || len>4081 {return 0;}
    let Ok(k)=serde_json::from_slice::<cb_model::DpcmKey>(std::slice::from_raw_parts(key,key_len)) else {return 0;};
    (*e).synth.samples.install_dpcm(k,std::slice::from_raw_parts(bytes,len)) as i32
}

/// Offline worker preparation only. Must never be called from audio process().
#[no_mangle]
pub unsafe extern "C" fn samples_prepare_dpcm(e:*mut Engine) {(*e).synth.prepare_samples();}
