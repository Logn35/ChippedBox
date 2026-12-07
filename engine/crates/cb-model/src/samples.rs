use crate::SampleEntry;
pub fn import_list(input: &[String], losses: &mut Vec<String>) -> Vec<SampleEntry> {
    let mut entries = vec![];
    for item in input {
        let item = percent_decode(item);
        let mut url = item.as_str();
        let mut options = false;
        if url.starts_with('!') {
            if let Some(end) = url[1..].find('!') {
                url = &url[end + 2..];
                options = true;
            }
        }
        let lower = url.to_ascii_lowercase();
        let Some(start) = lower.find("http://").or_else(|| lower.find("https://")) else {
            losses.push(format!(
                "sample pack {item} skipped (bundled packs are unsupported)"
            ));
            continue;
        };
        if start > 0 {
            options = true;
            url = &url[start..];
        }
        loop {
            let previous = url;
            for separator in [',', '!', '@'] {
                if let Some(index) = url.rfind(separator) {
                    let tail = &url[index + 1..];
                    if separator == '@'
                        || (separator == ',' && tail.parse::<f64>().is_ok())
                        || (separator == '!' && tail.parse::<i32>().is_ok())
                    {
                        url = &url[..index];
                        options = true;
                    }
                }
            }
            if previous == url {
                break;
            }
        }
        if entries.len() == 64 {
            losses.push("sample bank limit exceeded; additional files skipped".into());
            break;
        }
        entries.push(SampleEntry {
            id: entries.len() as u32,
            url: url.into(),
            hash: String::new(),
        });
        if options {
            losses.push(format!(
                "sample {}: playback options skipped (not supported yet)",
                entries.len()
            ));
        }
    }
    entries
}
pub fn percent_decode(input: &str) -> String {
    let mut bytes = Vec::new();
    let s = input.as_bytes();
    let mut i = 0;
    while i < s.len() {
        if s[i] == b'%' && i + 2 < s.len() {
            if let (Some(a), Some(b)) = (
                (s[i + 1] as char).to_digit(16),
                (s[i + 2] as char).to_digit(16),
            ) {
                bytes.push((a * 16 + b) as u8);
                i += 3;
                continue;
            }
        }
        bytes.push(s[i]);
        i += 1;
    }
    String::from_utf8(bytes).unwrap_or_else(|_| input.into())
}
