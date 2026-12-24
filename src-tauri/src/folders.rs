// 고객 서류 폴더: 고객번호로 찾기, 기표·보류 때 옮기기 (12-24 숨형)
use std::path::{Path, PathBuf};

fn subdirs(dir: &Path) -> Vec<PathBuf> {
    let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
    rd.flatten()
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
        .map(|e| e.path())
        .collect()
}

fn file_name(p: &Path) -> String {
    p.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()
}

/// 폴더 이름이 고객번호(예: C-0012)로 끝나는지. "AC-0012"처럼 다른 글자에 붙은 것은 아님
fn has_number(name: &str, number: &str) -> bool {
    match name.trim_end().strip_suffix(number) {
        Some(rest) => !rest.chars().last().is_some_and(|c| c.is_alphanumeric() || c == '-'),
        None => false,
    }
}

/// 고객번호로 끝나는 폴더를 모두 찾음. roots = 바로 아래만, deep = 그 아래 한 단계 더
#[tauri::command(async)]
pub fn find_customer_folders(roots: Vec<String>, deep: Vec<String>, number: String) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    if number.trim().is_empty() {
        return out;
    }
    let mut add = |p: &Path| {
        let s = p.to_string_lossy().to_string();
        if has_number(&file_name(p), number.trim()) && !out.iter().any(|o| o.eq_ignore_ascii_case(&s)) {
            out.push(s);
        }
    };
    for r in &roots {
        subdirs(Path::new(r)).iter().for_each(|p| add(p));
    }
    for r in &deep {
        for d in subdirs(Path::new(r)) {
            add(&d);
            subdirs(&d).iter().for_each(|p| add(p));
        }
    }
    out
}

/// 폴더를 to_dir 안으로 옮김 (이름은 그대로). 이미 그 안이면 그대로 둠. 같은 이름이 있으면 덮어쓰지 않음
#[tauri::command(async)]
pub fn move_folder(from: String, to_dir: String) -> Result<String, String> {
    let src = Path::new(&from);
    if !src.is_dir() {
        return Err("폴더가 없습니다 (이미 옮겼거나 지웠어요)".to_string());
    }
    let dir = Path::new(&to_dir);
    std::fs::create_dir_all(dir).map_err(|e| format!("옮길 자리를 만들 수 없습니다: {e}"))?;
    let same = match (src.parent().map(|p| p.canonicalize()), dir.canonicalize()) {
        (Some(Ok(a)), Ok(b)) => a == b,
        _ => false,
    };
    if same {
        return Ok(from);
    }
    let dest = dir.join(file_name(src));
    if dest.exists() {
        return Err("옮길 자리에 같은 이름의 폴더가 이미 있습니다".to_string());
    }
    std::fs::rename(src, &dest).map_err(|e| match e.raw_os_error() {
        #[cfg(windows)]
        Some(17) => "다른 드라이브로는 옮길 수 없습니다".to_string(),
        #[cfg(windows)]
        Some(5) | Some(32) => "폴더나 안의 서류가 열려 있습니다. 닫으면 저절로 옮깁니다".to_string(),
        _ => format!("폴더를 옮길 수 없습니다: {e}"),
    })?;
    Ok(dest.to_string_lossy().to_string())
}

/// 이미 있는 정리 폴더 찾기: (기표 고객, 부결·보류 고객). 하나로 정해지지 않으면 "" (설정에서 고름)
fn pick_sort_dirs(base: &Path) -> (String, String) {
    let dirs: Vec<(String, String)> = subdirs(base)
        .iter()
        .map(|p| (file_name(p).replace(char::is_whitespace, ""), p.to_string_lossy().to_string()))
        .collect();
    let one = |f: &dyn Fn(&str) -> bool| {
        let hit: Vec<&String> = dirs.iter().filter(|(n, _)| f(n)).map(|(_, p)| p).collect();
        if hit.len() == 1 { hit[0].clone() } else { String::new() }
    };
    let mut done = one(&|n| n == "기표고객");
    if done.is_empty() {
        done = one(&|n| n.contains("기표"));
    }
    (done, one(&|n| n.contains("부결") || n.contains("보류")))
}

#[tauri::command(async)]
pub fn default_sort_dirs() -> (String, String) {
    pick_sort_dirs(Path::new("D:\\고객자료"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("wm-folders-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn s(p: &Path) -> String {
        p.to_string_lossy().to_string()
    }

    #[test]
    fn number_only_at_the_end() {
        assert!(has_number("홍길동, 김영희 (접수자) C-0012", "C-0012"));
        assert!(has_number("C-0012", "C-0012"));
        assert!(!has_number("홍길동 C-00123", "C-0012"));
        assert!(!has_number("홍길동 AC-0012", "C-0012"));
        assert!(!has_number("홍길동", "C-0012"));
    }

    #[test]
    fn finds_after_moving_and_renaming() {
        let t = tmp("find");
        let scan = t.join("SCAN");
        let data = t.join("고객자료");
        std::fs::create_dir_all(scan.join("홍길동 C-0011")).unwrap();
        std::fs::create_dir_all(data.join("히) 자건").join("홍길동 새이름 C-0012")).unwrap();
        std::fs::create_dir_all(data.join("기표고객").join("홍길동")).unwrap();
        let got = find_customer_folders(vec![s(&scan)], vec![s(&data)], "C-0012".into());
        assert_eq!(got, vec![s(&data.join("히) 자건").join("홍길동 새이름 C-0012"))]);
        // 같은 폴더를 두 길로 만나도 한 번만
        let got = find_customer_folders(vec![s(&data.join("히) 자건"))], vec![s(&data)], "C-0012".into());
        assert_eq!(got.len(), 1);
    }

    #[test]
    fn moves_with_files_and_never_overwrites() {
        let t = tmp("move");
        let from = t.join("SCAN").join("가 C-0001");
        let done = t.join("기표고객");
        std::fs::create_dir_all(&from).unwrap();
        std::fs::write(from.join("a.pdf"), "x").unwrap();
        let to = move_folder(s(&from), s(&done)).unwrap();
        assert_eq!(to, s(&done.join("가 C-0001")));
        assert!(Path::new(&to).join("a.pdf").is_file() && !from.exists());
        assert_eq!(move_folder(to.clone(), s(&done)).unwrap(), to); // 이미 그 자리
        std::fs::create_dir_all(&from).unwrap();
        assert!(move_folder(s(&from), s(&done)).is_err());
        assert!(from.exists() && Path::new(&to).join("a.pdf").is_file());
        assert!(move_folder(s(&t.join("없음")), s(&done)).is_err());
    }

    #[test]
    fn picks_existing_sort_dirs() {
        let t = tmp("pick");
        for n in ["기표 고객", "기표 예정", "부결,보류 등 고객"] {
            std::fs::create_dir_all(t.join(n)).unwrap();
        }
        assert_eq!(pick_sort_dirs(&t), (s(&t.join("기표 고객")), s(&t.join("부결,보류 등 고객"))));
        std::fs::create_dir_all(t.join("보류 옛날")).unwrap();
        assert_eq!(pick_sort_dirs(&t).1, "");
        assert_eq!(pick_sort_dirs(&t.join("없음")), (String::new(), String::new()));
    }
}
