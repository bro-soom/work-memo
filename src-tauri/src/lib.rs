use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_sql::{Migration, MigrationKind};

/// 같은 메모 창이 두 번 만들어지지 않도록 창 열기를 한 번에 하나씩 처리
struct OpenLock(Mutex<()>);

#[derive(serde::Deserialize)]
struct StickyOpts {
    label: String,
    url: String,
    title: String,
    x: Option<f64>,
    y: Option<f64>,
    w: f64,
    h: f64,
    min_w: f64,
    min_h: f64,
}

/// 스티커 메모·목록 창 열기. 이미 열려 있으면 새로 만들지 않고 앞으로 가져옵니다.
/// 돌려주는 값: 새로 만들었으면 true
#[tauri::command]
async fn open_sticky(app: AppHandle, lock: State<'_, OpenLock>, opts: StickyOpts) -> Result<bool, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    if let Some(w) = app.get_webview_window(&opts.label) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(false);
    }
    let mut b = WebviewWindowBuilder::new(&app, &opts.label, WebviewUrl::App(opts.url.into()))
        .title(&opts.title)
        .inner_size(opts.w, opts.h)
        .min_inner_size(opts.min_w, opts.min_h)
        .decorations(false)
        // 최대화 막기 (제목줄 두 번 누르기·윈도우 단축키로 커지지 않게)
        .maximizable(false)
        .skip_taskbar(true)
        .disable_drag_drop_handler()
        .focused(true);
    b = match (opts.x, opts.y) {
        (Some(x), Some(y)) => b.position(x, y),
        _ => b.center(),
    };
    b.build().map_err(|e| format!("창을 열 수 없습니다: {e}"))?;
    Ok(true)
}

/// 열려 있는 메모·목록 창을 모두 앞으로. 돌려주는 값: 창 개수
#[tauri::command]
fn show_all_stickies(app: AppHandle) -> usize {
    let mut n = 0;
    for (label, w) in app.webview_windows() {
        if label == "main" {
            continue;
        }
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        n += 1;
    }
    n
}

/// 글꼴 등록 이름에서 굵기·기울임 같은 말을 떼어 글꼴 이름만 남김
#[allow(dead_code)]
fn font_family(raw: &str) -> String {
    const STYLES: [&str; 16] = [
        "Bold", "Italic", "Light", "Semilight", "SemiLight", "SemiBold", "Semibold", "Black", "Medium", "Regular",
        "Thin", "ExtraBold", "ExtraLight", "UltraLight", "Oblique", "Condensed",
    ];
    let mut words: Vec<&str> = raw.split_whitespace().collect();
    while words.len() > 1 && STYLES.contains(words.last().unwrap()) {
        words.pop();
    }
    words.join(" ")
}

/// 이 PC에 설치된 글꼴 이름 목록 (윈도우 레지스트리에서 읽음)
#[tauri::command]
fn list_fonts() -> Vec<String> {
    #[cfg(windows)]
    {
        use std::collections::BTreeSet;
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;
        let mut set = BTreeSet::new();
        let path = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts";
        for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
            if let Ok(key) = RegKey::predef(root).open_subkey(path) {
                for (name, _) in key.enum_values().flatten() {
                    let base = match name.rfind(" (") {
                        Some(i) => &name[..i],
                        None => name.as_str(),
                    };
                    for part in base.split(" & ") {
                        let f = font_family(part.trim());
                        if !f.is_empty() && !f.starts_with('@') {
                            set.insert(f);
                        }
                    }
                }
            }
        }
        return set.into_iter().collect();
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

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
        .manage(OpenLock(Mutex::new(())))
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
            open_folder,
            open_sticky,
            show_all_stickies,
            list_fonts
        ])
        .run(tauri::generate_context!())
        .expect("프로그램을 시작하지 못했습니다");
}
