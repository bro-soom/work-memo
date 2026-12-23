//! 자동 백업: 고객 자료(work-memo.db)의 복사본을 하루 한 번 백업 폴더에 만들고, 최근 것만 남깁니다.
//! 복사본 자체는 화면(JS)에서 SQLite "VACUUM INTO"로 만듭니다 (쓰는 중이어도 깨지지 않는 안전한 복사).
//! 여기서는 폴더 만들기, 파일 이름 정하기, 오래된 복사본 정리만 합니다.

use std::path::{Path, PathBuf};

const PREFIX: &str = "work-memo_";
const EXT: &str = ".db";

/// 기본 백업 폴더: D 드라이브가 있으면 D:\업무기록메모_백업, 없으면 문서\업무기록메모_백업
#[tauri::command]
pub fn default_backup_dir() -> String {
    if cfg!(windows) && Path::new("D:\\").exists() {
        return "D:\\업무기록메모_백업".to_string();
    }
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join("Documents").join("업무기록메모_백업").to_string_lossy().to_string()
}

/// 새 복사본을 만들 경로. 폴더가 없으면 만들고, 같은 이름이 있으면 _2, _3을 붙임
#[tauri::command]
pub fn backup_target(dir: String, stamp: String) -> Result<String, String> {
    let stamp: String = stamp.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    let d = PathBuf::from(dir.trim());
    if d.as_os_str().is_empty() {
        return Err("백업 폴더 위치가 비어 있습니다".into());
    }
    std::fs::create_dir_all(&d).map_err(|e| format!("백업 폴더를 만들 수 없습니다: {e}"))?;
    let mut p = d.join(format!("{PREFIX}{stamp}{EXT}"));
    let mut n = 2;
    while p.exists() {
        p = d.join(format!("{PREFIX}{stamp}_{n}{EXT}"));
        n += 1;
    }
    Ok(p.to_string_lossy().to_string())
}

#[derive(serde::Serialize)]
pub struct BackupFile {
    name: String,
    path: String,
    size: u64,
}

fn backups_in(dir: &Path) -> Vec<BackupFile> {
    let mut v: Vec<BackupFile> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let name = e.file_name().to_string_lossy().to_string();
                    let meta = e.metadata().ok()?;
                    (meta.is_file() && name.starts_with(PREFIX) && name.ends_with(EXT)).then(|| BackupFile {
                        path: e.path().to_string_lossy().to_string(),
                        size: meta.len(),
                        name,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    // 이름에 날짜·시각이 들어 있으므로 이름순 = 시간순. 최신이 앞
    v.sort_by(|a, b| b.name.cmp(&a.name));
    v
}

/// 백업 폴더의 복사본 목록 (최신이 앞)
#[tauri::command]
pub fn backup_list(dir: String) -> Vec<BackupFile> {
    backups_in(Path::new(dir.trim()))
}

/// 고른 복사본 하나 지우기. 백업 폴더 바로 아래의 백업 파일(work-memo_….db)만 지울 수 있음
#[tauri::command]
pub fn backup_delete(dir: String, name: String) -> Result<(), String> {
    let f = backups_in(Path::new(dir.trim()))
        .into_iter()
        .find(|f| f.name == name)
        .ok_or("백업 파일을 찾을 수 없습니다")?;
    std::fs::remove_file(&f.path).map_err(|e| e.to_string())
}

/// 최신 keep개만 남기고 오래된 복사본 정리. 크기 0인(실패한) 파일도 정리. 돌려주는 값: 지운 개수
#[tauri::command]
pub fn backup_prune(dir: String, keep: usize) -> usize {
    let keep = keep.max(7); // 실수로 너무 적게 남기지 않도록 최소 7개
    let mut removed = 0;
    let mut kept = 0;
    for f in backups_in(Path::new(dir.trim())) {
        if f.size > 0 && kept < keep {
            kept += 1;
            continue;
        }
        if std::fs::remove_file(&f.path).is_ok() {
            removed += 1;
        }
    }
    removed
}
