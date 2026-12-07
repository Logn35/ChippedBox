// Stereo mixer laws. Centre is explicitly unity for existing songs.
pub fn volume(value:i32)->f64 {if value == -25 {0.0} else {crate::jsmath::pow(2.0,0.1428*value as f64)}}
pub fn pan(value:i32)->(f64,f64) {
    if value==50 {return (1.0,1.0);}
    let p=((value as f64-50.0)/50.0).clamp(-1.0,1.0);
    (crate::jsmath::cos((1.0+p)*std::f64::consts::PI*0.25)*1.414,crate::jsmath::cos((1.0-p)*std::f64::consts::PI*0.25)*1.414)
}
