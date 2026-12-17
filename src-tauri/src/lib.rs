use std::path::{Path, PathBuf};
use tauri_plugin_sql::{Migration, MigrationKind};

/// 시험판 기본 서류 폴더. 실제 고객자료 폴더(D:\고객자료)와 섞이지 않도록 별도 이름을 씁니다.
#[tauri::command]
fn default_base_dir() -> String {
    if cfg!(windows) && Path::new("D:\\").exists() {
        return "D:\\고객자료_시험판".to_string();
    }
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home)
        .join("Documents")
        .join("고객자료_시험판")
        .to_string_lossy()
        .to_string()
}

/// 폴더 이름에 쓸 수 없는 문자(\ / : * ? " < > |)를 지웁니다.
fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    let t = cleaned.trim().trim_end_matches('.').to_string();
    if t.is_empty() { "이름없음".to_string() } else { t }
}

/// 고객 폴더 경로를 만들고(없으면 생성) 그 경로를 돌려줍니다.
#[tauri::command]
fn ensure_customer_folder(base: String, name: String, number: String) -> Result<String, String> {
    let dir = Path::new(&base).join(format!("{}_{}", safe_name(&name), number));
    std::fs::create_dir_all(&dir).map_err(|e| format!("폴더를 만들 수 없습니다: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

/// 고객 폴더 경로를 계산만 하고(만들지 않음), 이미 있는지 함께 돌려줍니다.
#[tauri::command]
fn customer_folder_info(base: String, name: String, number: String) -> (String, bool) {
    let dir = Path::new(&base).join(format!("{}_{}", safe_name(&name), number));
    let exists = dir.is_dir();
    (dir.to_string_lossy().to_string(), exists)
}

/// 폴더가 있는지 확인합니다.
#[tauri::command]
fn folder_exists(path: String) -> bool {
    Path::new(&path).is_dir()
}

/// 폴더를 윈도우 탐색기로 엽니다. 없으면 먼저 만듭니다.
#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        std::fs::create_dir_all(p).map_err(|e| format!("폴더를 만들 수 없습니다: {e}"))?;
    }
    #[cfg(windows)]
    let cmd = "explorer";
    #[cfg(target_os = "macos")]
    let cmd = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let cmd = "xdg-open";
    std::process::Command::new(cmd)
        .arg(p)
        .spawn()
        .map_err(|e| format!("폴더를 열 수 없습니다: {e}"))?;
    Ok(())
}

fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "create_customers",
        sql: include_str!("../migrations/001_init.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 2,
        description: "morning_report",
        sql: include_str!("../migrations/002_report.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 3,
        description: "mockup_fields",
        sql: include_str!("../migrations/003_mockup.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 4,
        description: "sticky_notes",
        sql: include_str!("../migrations/004_notes.sql"),
        kind: MigrationKind::Up,
    }]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:work-memo.db", migrations())
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            default_base_dir,
            ensure_customer_folder,
            customer_folder_info,
            folder_exists,
            open_folder
        ])
        .run(tauri::generate_context!())
        .expect("프로그램을 시작하지 못했습니다");
}
