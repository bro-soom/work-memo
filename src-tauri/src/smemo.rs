//! Smemo 가져오기: D:\SMemo\syncmemo_data\*.stf (메모 1개 = 파일 1개, UTF-16) 를 읽기만 함. 원본은 절대 고치지 않음

use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(serde::Serialize)]
pub struct SmemoFile {
    /// 파일 이름 (확장자 빼고)
    name: String,
    /// 마지막으로 고친 때 (밀리초)
    mtime: u64,
    /// "utf16le" | "utf16be" | "rtf" | "utf8"
    enc: String,
    text: String,
}

#[derive(serde::Serialize)]
pub struct SmemoScan {
    files: Vec<SmemoFile>,
    /// 목록 파일(syncmemo_data.smy)에서 찾은 메모 이름. 목록 파일을 못 찾았거나 이름을 하나도 못 찾으면 null
    listed: Option<Vec<String>>,
}

fn mtime_ms(p: &Path) -> u64 {
    std::fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn utf16(bytes: &[u8], be: bool) -> String {
    let units: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|c| if be { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) })
        .collect();
    String::from_utf16_lossy(&units)
}

/// 글자 바꾸기: BOM 이 있으면 그대로, 없으면 0 바이트 자리로 UTF-16 앞뒤 순서를 짐작
fn decode(b: &[u8]) -> (String, String) {
    if b.starts_with(&[0xFF, 0xFE]) {
        return ("utf16le".into(), utf16(&b[2..], false));
    }
    if b.starts_with(&[0xFE, 0xFF]) {
        return ("utf16be".into(), utf16(&b[2..], true));
    }
    if b.starts_with(b"{\\rtf") {
        return ("rtf".into(), String::from_utf8_lossy(b).into_owned());
    }
    if b.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return ("utf8".into(), String::from_utf8_lossy(&b[3..]).into_owned());
    }
    // BOM 이 없으면: 0 바이트가 없고 UTF-8 로 맞으면 UTF-8, 아니면 앞뒤 순서 둘 다 풀어 보고 한글·영문이 더 많은 쪽
    if !b.contains(&0) && std::str::from_utf8(b).is_ok() {
        return ("utf8".into(), String::from_utf8_lossy(b).into_owned());
    }
    let score = |t: &str| {
        t.chars()
            .filter(|&c| ('\u{AC00}'..='\u{D7A3}').contains(&c) || (' '..='~').contains(&c) || c == '\n' || c == '\r')
            .count()
    };
    let (le, be) = (utf16(b, false), utf16(b, true));
    if score(&be) > score(&le) { ("utf16be".into(), be) } else { ("utf16le".into(), le) }
}

/// 목록 파일 안의 낱말(영문·숫자·_-.) 모음. 한 글자씩(ASCII)과 두 바이트씩(UTF-16) 둘 다 봄
fn tokens(b: &[u8]) -> HashSet<String> {
    let ok = |c: u8| c.is_ascii_alphanumeric() || c == b'_' || c == b'-' || c == b'.';
    let mut out = HashSet::new();
    let mut cur = String::new();
    for &c in b {
        if ok(c) {
            cur.push(c as char);
        } else if !cur.is_empty() {
            out.insert(std::mem::take(&mut cur));
        }
    }
    out.insert(cur);
    for start in 0..2 {
        let mut cur = String::new();
        for c in b[start..].chunks_exact(2) {
            if c[1] == 0 && ok(c[0]) {
                cur.push(c[0] as char);
            } else if !cur.is_empty() {
                out.insert(std::mem::take(&mut cur));
            }
        }
        out.insert(cur);
    }
    out
}

/// dir = Smemo 설치 폴더 (예: D:\SMemo). 그 안의 syncmemo_data 폴더 메모를 모두 읽음
#[tauri::command]
pub fn smemo_scan(dir: String) -> Result<SmemoScan, String> {
    let base = PathBuf::from(dir.trim());
    let data = if base.join("syncmemo_data").is_dir() { base.join("syncmemo_data") } else { base.clone() };
    let rd = std::fs::read_dir(&data).map_err(|e| format!("Smemo 메모 폴더를 읽을 수 없습니다 ({}): {e}", data.display()))?;
    let mut files = Vec::new();
    for ent in rd.flatten() {
        let p = ent.path();
        let is_stf = p.extension().map(|e| e.to_string_lossy().eq_ignore_ascii_case("stf")).unwrap_or(false);
        if !p.is_file() || !is_stf {
            continue;
        }
        let Ok(bytes) = std::fs::read(&p) else { continue };
        let (enc, text) = decode(&bytes);
        files.push(SmemoFile {
            name: p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
            mtime: mtime_ms(&p),
            enc,
            text,
        });
    }
    if files.is_empty() {
        return Err(format!("메모 파일(.stf)이 없습니다: {}", data.display()));
    }
    // 목록 파일: 지금 Smemo에 보이는 메모만 들어 있음 (지운 메모는 파일만 남아 있음)
    let smy = [base.join("syncmemo_data.smy"), data.join("syncmemo_data.smy")].into_iter().find(|p| p.is_file());
    let listed = smy.and_then(|p| std::fs::read(p).ok()).and_then(|b| {
        let toks = tokens(&b);
        let found: Vec<String> = files
            .iter()
            .filter(|f| toks.contains(&f.name) || toks.contains(&format!("{}.stf", f.name)))
            .map(|f| f.name.clone())
            .collect();
        if found.is_empty() { None } else { Some(found) }
    });
    Ok(SmemoScan { files, listed })
}
