// Integer mixer units.
pub const LEGACY_VOLUMES: [i32;6] = [0,-4,-7,-11,-14,-25];
pub fn migrate_volume(v:i32)->i32 {LEGACY_VOLUMES[v.clamp(0,5) as usize]}
pub fn migrate_pan(v:i32)->i32 {((v.clamp(0,8) as f64)*100.0/8.0+0.5).floor() as i32}
pub fn old_volume(v:i32)->i32 {LEGACY_VOLUMES.iter().enumerate().min_by_key(|(i,x)|((**x-v).abs(),*i)).unwrap().0 as i32}
