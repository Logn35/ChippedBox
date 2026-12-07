// Test-only diagnostics using the same Synth::seek entry point as the WASM host.
use cb_engine::Synth;
use cb_model::Song;
use serde_json::{json, Value};
pub fn run(a: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(&a[2])?)?;
    let song = Song::from_json(&v);
    let mut rows = Vec::new();
    for ch in 0..song.channels.len() {
        let mut solo = song.clone();
        for (ci,c) in solo.channels.iter_mut().enumerate() { for i in &mut c.instruments { i.muted=ci!=ch; } }
        let make = |s: &Song| -> Result<Synth,Box<dyn std::error::Error>> {
            let mut x=Synth::new(s); crate::sample_inputs::load(&mut x,s)?;
            x.enable_outro=true; x.loop_count=1; x.post.bypass=true; Ok(x)
        };
        let mut continuous=make(&solo)?;
        let mut cursor=0usize;
        for bar in 0..song.bar_count {
            let at=continuous.bar_start(bar) as usize;
            while cursor<at { let n=(at-cursor).min(2048); let mut l=vec![0.;n];let mut r=l.clone();continuous.synthesize(&mut l,&mut r);cursor+=n; }
            let n=2048.min((continuous.bar_start(bar+1)-continuous.bar_start(bar)) as usize);
            let mut l=vec![0.;n];let mut r=l.clone();continuous.synthesize(&mut l,&mut r);cursor+=n;
            let mut seek=make(&solo)?;seek.seek(bar as f64);
            let mut x=vec![0.;n];let mut y=x.clone();seek.synthesize(&mut x,&mut y);
            let mut repeat=make(&solo)?;repeat.seek(bar as f64);
            let mut u=vec![0.;n];let mut v=u.clone();repeat.synthesize(&mut u,&mut v);
            let repeat_max=x.iter().zip(&u).chain(y.iter().zip(&v)).map(|(a,b)|(a-b).abs()).fold(0f32,f32::max);
            let max=l.iter().zip(&x).chain(r.iter().zip(&y)).map(|(a,b)|(a-b).abs()).fold(0f32,f32::max);
            let first=l.iter().zip(&x).position(|(a,b)|(a-b).abs()>1e-6);
            rows.push(json!({"channel":ch+1,"bar":bar+1,"maxAbs":max,"repeatMaxAbs":repeat_max,"firstDifferentSample":first,
                "continuousInstrument":continuous.tones[ch].sequence_instrument,"seekInstrument":seek.tones[ch].sequence_instrument,
                "continuousContinuation":continuous.tones[ch].continuation_parts,"seekContinuation":seek.tones[ch].continuation_parts,
                "continuousDelta":continuous.tones[ch].phase_deltas[0],"seekDelta":seek.tones[ch].phase_deltas[0]}));
        }
    }
    // Full-bar, part-by-part pitch tracks for the reported bars and for the
    // displayed pattern numbers (which differ after converter deduplication).
    let mut tracks=Vec::new();
    for ch in [0usize,2] { if ch>=song.channels.len(){continue;}
        for bar in 0..song.bar_count {
            let pattern=song.channels[ch].bars[bar as usize];
            if !(ch==0&&(bar==5||pattern==6)||ch==2&&(bar==27||pattern==28)){continue;}
            let mut reference_pcm=Vec::new();
            for mode in ["continuous","seek","loop"] {
                let mut solo=song.clone();for (ci,c) in solo.channels.iter_mut().enumerate(){for i in &mut c.instruments{i.muted=ci!=ch;}}
                let mut s=Synth::new(&solo);crate::sample_inputs::load(&mut s,&solo)?;s.post.bypass=true;s.enable_outro=true;
                if mode=="continuous" {let mut left=s.bar_start(bar) as usize;while left>0 {let n=left.min(2048);let mut l=vec![0.;n];let mut r=l.clone();s.synthesize(&mut l,&mut r);left-=n;}}
                else {s.seek(bar as f64);}
                if mode=="loop" {s.song.loop_start=bar;s.song.loop_length=1;s.enable_outro=false;s.loop_count=-1;
                    let mut left=(s.bar_start(bar+1)-s.bar_start(bar)) as usize;while left>0 {let n=left.min(2048);let mut l=vec![0.;n];let mut r=l.clone();s.synthesize(&mut l,&mut r);left-=n;}}
                let mut points=Vec::new();
                let mut pcm=Vec::new();
                for p in 0..song.beats_per_bar*song.parts_per_beat {
                    let mut l=[0.];let mut r=[0.];s.synthesize(&mut l,&mut r);
                    if pcm.len()<2048 {pcm.push(l[0]);}
                    points.push(json!({"part":p,"instrument":s.tones[ch].sequence_instrument+1,"delta":s.tones[ch].phase_deltas[0],"periodDelta":s.tones[ch].period_delta,"continuation":s.tones[ch].continuation_parts}));
                    // Finish this part on the exact transport tick grid.
                    let tick=((bar*song.beats_per_bar*song.parts_per_beat+p) as u64)*4;
                    let end=s.tick_start(tick+4);let start=s.tick_start(tick);
                    let n=(end-start) as usize-1;let mut l=vec![0.;n];let mut r=l.clone();s.synthesize(&mut l,&mut r);
                    pcm.extend(l.iter().take(2048-pcm.len()).copied());
                }
                if mode=="continuous" {reference_pcm=pcm.clone();}
                let max=pcm.iter().zip(&reference_pcm).map(|(a,b)|(a-b).abs()).fold(0f32,f32::max);
                let first=pcm.iter().zip(&reference_pcm).position(|(a,b)|(a-b).abs()>1e-6);
                tracks.push(json!({"channel":ch+1,"bar":bar+1,"pattern":pattern,"mode":mode,"maxAbs":max,"firstDifferentSample":first,"points":points}));
            }
        }
    }
    println!("{}",json!({"window":2048,"rows":rows,"tracks":tracks})); Ok(())
}
