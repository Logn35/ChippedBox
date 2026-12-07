#[test]
fn v8_transcendentals() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../../tests/engine-parity/fp/cases.tsv");
    let rows = std::fs::read_to_string(path).expect("run dump-fp.cjs");
    let (mut mismatches, mut max_ulp, mut count) = (0, 0u64, 0);
    for row in rows.lines() {
        let a: Vec<_> = row.split('\t').collect();
        let x: f64 = a[1].parse().unwrap();
        let y: f64 = a[2].parse().unwrap();
        let expected = u64::from_str_radix(a[3], 16).unwrap();
        let got = match a[0] {
            "sin" => cb_engine::jsmath::sin(x),
            "cos" => cb_engine::jsmath::cos(x),
            "exp" => libm::exp(x),
            "log" => libm::log(x),
            "pow" => cb_engine::jsmath::pow(x, y),
            _ => panic!(),
        }
        .to_bits();
        let ulp = expected.abs_diff(got);
        count += 1;
        if ulp != 0 {
            mismatches += 1;
        }
        max_ulp = max_ulp.max(ulp);
        if matches!(a[0], "sin" | "cos" | "pow") {
            assert_eq!(ulp, 0, "{}({x},{y})", a[0]);
        }
        // exp/log still use libm; fixed analog constants are embedded.
        assert!(ulp <= 2, "{}({x},{y}): {ulp} ulps", a[0]);
    }
    println!("V8/libm: {count} cases, {mismatches} bit mismatches, max {max_ulp} ulps");
}
