use cb_model::{Song,Note,NotePin};
fn crossings(song:&Song)->usize {
 let (left,_)=cb_engine::render_offline(song,44100);
 left[11025..33075].windows(2).filter(|v|v[0]<=0.0 && v[1]>0.0).count()
}
#[test] fn octave_one_doubles_rendered_pitch() {
 let mut song=Song::default();
 for c in &mut song.channels {c.bars.fill(0);}
 song.channels[0].bars[0]=1;
 song.channels[0].patterns[0].notes=vec![Note{pitches:vec![36],start:0,end:192,pins:vec![NotePin{interval:0,time:0,volume:15},NotePin{interval:0,time:192,volume:15}],..Default::default()}];
 let low=crossings(&song);song.octave=1;let high=crossings(&song);
 assert!(low>50);assert!((high as f64/low as f64-2.0).abs()<0.03,"{low} {high}");
}
