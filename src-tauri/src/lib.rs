use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_sql::{Migration, MigrationKind};

mod folders;
mod backup;
mod extras;
mod fastdb;
mod smemo;
mod update;
mod juso;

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
    /// 이미 열려 있어도 x, y 자리로 옮김 (진행 보드에서 두 번 눌러 열 때)
    #[serde(default)]
    reposition: bool,
    /// 배경 투명 창 (진행 보드)
    #[serde(default)]
    transparent: bool,
    /// 항상 위 (내용 보기 팝업)
    #[serde(default)]
    on_top: bool,
    /// false면 숨긴 채로 미리 만들어 둠 (내용 보기 팝업을 바로 띄우려고)
    #[serde(default = "yes")]
    visible: bool,
}
fn yes() -> bool {
    true
}

/// 스티커 메모·목록 창 열기. 이미 열려 있으면 새로 만들지 않고 앞으로 가져옵니다.
/// 돌려주는 값: 새로 만들었으면 true
#[tauri::command]
async fn open_sticky(app: AppHandle, lock: State<'_, OpenLock>, opts: StickyOpts) -> Result<bool, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    if let Some(w) = app.get_webview_window(&opts.label) {
        if let (true, Some(x), Some(y)) = (opts.reposition, opts.x, opts.y) {
            let _ = w.set_position(tauri::LogicalPosition::new(x, y));
        }
        // 숨겨 두는 창(내용 보기·메뉴)을 두 창이 동시에 준비해도 빈 창이 뜨지 않게
        if !opts.visible {
            return Ok(false);
        }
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
        // 숨긴 채 만들고, 윈도우 창 열림 애니메이션을 끈 다음 보여 줌 (바로 뜨게)
        .visible(false)
        .focused(opts.visible);
    if opts.transparent {
        b = b.transparent(true).shadow(false);
    }
    if opts.on_top {
        b = b.always_on_top(true).resizable(false);
    }
    b = match (opts.x, opts.y) {
        (Some(x), Some(y)) => b.position(x, y),
        _ => b.center(),
    };
    let w = b.build().map_err(|e| format!("창을 열 수 없습니다: {e}"))?;
    no_window_animation(&w);
    if opts.visible {
        let _ = w.show();
        let _ = w.set_focus();
    } else {
        // 켤 때 끄는 버튼 없는 빈 노란 창이 뜨던 문제 (내용 보기 팝업)
        put_away(&w);
    }
    Ok(true)
}

/// 내용 보기 팝업을 확실히 치움: 숨기고, 화면 밖으로도 옮김.
/// - w.hide()는 이미 숨긴 창으로 알고 있으면 아무 일도 안 함 → 실제로는 보이고 있어도 안 숨겨지므로 윈도우에 직접 숨기라고 함
/// - 창을 만들 때 화면 밖 자리를 주면 무시되고 윈도우가 아무 데나 놓음 → 만든 다음 옮김
fn put_away(w: &tauri::WebviewWindow) {
    let _ = w.hide();
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn ShowWindow(hwnd: isize, cmd: i32) -> i32;
        }
        const SW_HIDE: i32 = 0;
        if let Ok(h) = w.hwnd() {
            unsafe {
                ShowWindow(h.0 as isize, SW_HIDE);
            }
        }
    }
    let _ = w.set_position(tauri::PhysicalPosition::new(-20000, -20000));
}

/// 내용 보기 팝업·우클릭 메뉴 창 닫기 (그 창이 스스로 부름)
#[tauri::command]
fn hide_peek(window: tauri::WebviewWindow) {
    if window.label() == "peek" || window.label() == "menu" {
        put_away(&window);
    }
}

/// 윈도우의 창 열기·닫기 애니메이션(커지며 나타나기)을 끔. 스티커가 바로 뜨게
#[cfg(windows)]
fn no_window_animation(w: &tauri::WebviewWindow) {
    #[link(name = "dwmapi")]
    unsafe extern "system" {
        fn DwmSetWindowAttribute(hwnd: isize, attr: u32, value: *const core::ffi::c_void, size: u32) -> i32;
    }
    const DWMWA_TRANSITIONS_FORCEDISABLED: u32 = 3;
    if let Ok(h) = w.hwnd() {
        let on: i32 = 1;
        unsafe {
            DwmSetWindowAttribute(
                h.0 as isize,
                DWMWA_TRANSITIONS_FORCEDISABLED,
                &on as *const i32 as *const core::ffi::c_void,
                4,
            );
        }
    }
}
#[cfg(not(windows))]
fn no_window_animation(_w: &tauri::WebviewWindow) {}

/// 열려 있는 메모·목록 창을 모두 앞으로. 돌려주는 값: 창 개수
#[tauri::command]
fn show_all_stickies(app: AppHandle) -> usize {
    let mut n = 0;
    for (label, w) in app.webview_windows() {
        // 내용 보기 팝업(peek)과 우클릭 메뉴(menu)는 메모가 아니므로 꺼내지 않음 (꺼내면 빈 노란 창으로 보임)
        if label == "main" || label == "peek" || label == "menu" {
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

/// 새 고객 폴더를 만드는 기본 자리: D:\SCAN (D 드라이브가 없으면 문서\SCAN). 설정에서 바꿀 수 있음
#[tauri::command]
fn default_base_dir() -> String {
    if cfg!(windows) && Path::new("D:\\").exists() {
        return "D:\\SCAN".to_string();
    }
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home)
        .join("Documents")
        .join("SCAN")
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

/// 받은 서류 자동 정리용: 웨일 다운로드 폴더(D:\웨일다운로드)가 있으면 그곳, 없으면 이 PC의 다운로드 폴더
#[tauri::command]
fn default_downloads_dir() -> String {
    if cfg!(windows) && Path::new("D:\\웨일다운로드").is_dir() {
        return "D:\\웨일다운로드".to_string();
    }
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join("Downloads").to_string_lossy().to_string()
}

#[derive(serde::Serialize)]
struct NewFile {
    name: String,
    path: String,
    mtime: u64,
}

fn mtime_ms(p: &Path) -> u64 {
    std::fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 폴더 바로 안의 서류 파일(pdf·jpg·jpeg·png) 중 since(밀리초) 이후에 바뀐 것
#[tauri::command]
fn list_new_files(dir: String, since: u64) -> Result<Vec<NewFile>, String> {
    let rd = std::fs::read_dir(&dir).map_err(|e| format!("폴더를 읽을 수 없습니다: {e}"))?;
    let mut out = Vec::new();
    for ent in rd.flatten() {
        let p = ent.path();
        if !p.is_file() {
            continue;
        }
        let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !matches!(ext.as_str(), "pdf" | "jpg" | "jpeg" | "png") {
            continue;
        }
        let m = mtime_ms(&p);
        if m < since {
            continue;
        }
        out.push(NewFile {
            name: ent.file_name().to_string_lossy().to_string(),
            path: p.to_string_lossy().to_string(),
            mtime: m,
        });
    }
    Ok(out)
}

/// 같은 이름 파일이 있으면 "이름 (2).pdf"처럼 비어 있는 이름을 찾음
fn free_path(p: &Path) -> PathBuf {
    if !p.exists() {
        return p.to_path_buf();
    }
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = p.extension().map(|s| format!(".{}", s.to_string_lossy())).unwrap_or_default();
    let dir = p.parent().map(|d| d.to_path_buf()).unwrap_or_default();
    for i in 2..1000 {
        let c = dir.join(format!("{stem} ({i}){ext}"));
        if !c.exists() {
            return c;
        }
    }
    p.to_path_buf()
}

/// 파일 옮기기 (드라이브가 달라도 됨). to = 옮길 파일 경로. 돌려주는 값: (실제 경로, 바뀐 시각)
#[tauri::command]
fn move_file(from: String, to: String) -> Result<(String, u64), String> {
    let src = Path::new(&from);
    if !src.is_file() {
        return Err("파일이 없습니다 (이미 옮겼거나 지웠어요)".to_string());
    }
    let dest = free_path(Path::new(&to));
    if let Some(d) = dest.parent() {
        std::fs::create_dir_all(d).map_err(|e| format!("폴더를 만들 수 없습니다: {e}"))?;
    }
    if std::fs::rename(src, &dest).is_err() {
        // 다른 드라이브(C: → D:)면 복사 후 원본 삭제
        std::fs::copy(src, &dest).map_err(|e| format!("파일을 옮길 수 없습니다: {e}"))?;
        std::fs::remove_file(src).map_err(|e| format!("원본을 지우지 못했습니다(사용 중일 수 있어요): {e}"))?;
    }
    Ok((dest.to_string_lossy().to_string(), mtime_ms(&dest)))
}

/// 고객 폴더 경로를 만들고(없으면 생성) 그 경로를 돌려줍니다.
#[tauri::command]
fn ensure_customer_folder(base: String, name: String) -> Result<String, String> {
    let dir = Path::new(&base).join(safe_name(&name));
    std::fs::create_dir_all(&dir).map_err(|e| format!("폴더를 만들 수 없습니다: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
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
    },
    Migration {
        version: 5,
        description: "customer_remark",
        sql: include_str!("../migrations/005_remark.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 6,
        description: "doc_files",
        sql: include_str!("../migrations/006_docs.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 7,
        description: "lender_aliases",
        sql: include_str!("../migrations/007_lenders.sql"),
        kind: MigrationKind::Up,
    }, Migration {
        version: 8,
        description: "trash",
        sql: include_str!("../migrations/008_trash.sql"),
        kind: MigrationKind::Up,
    }, Migration {
        version: 9,
        description: "board_detach",
        sql: include_str!("../migrations/009_detach.sql"),
        kind: MigrationKind::Up,
    }, Migration {
        version: 10,
        description: "board_on_dash",
        sql: include_str!("../migrations/010_dash.sql"),
        kind: MigrationKind::Up,
    }, Migration {
        version: 11,
        description: "smemo_files",
        sql: include_str!("../migrations/011_smemo.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 12,
        description: "im_lender",
        sql: include_str!("../migrations/012_im_lender.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 13,
        description: "manual_fields",
        sql: include_str!("../migrations/013_manual.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 14,
        description: "customer_folders",
        sql: include_str!("../migrations/014_folders.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 15,
        description: "auto_list",
        sql: include_str!("../migrations/015_auto_list.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 16,
        description: "note_title",
        sql: include_str!("../migrations/016_note_title.sql"),
        kind: MigrationKind::Up,
    }]
}

/// 관리 창(main)을 다시 보이게
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// 작업 표시줄 오른쪽 아래(트레이) 아이콘. 왼쪽 클릭 = 관리 창, 오른쪽 클릭 = 메뉴
fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "관리 창 열기", true, None::<&str>)?;
    let stickies = MenuItem::with_id(app, "stickies", "스티커 모두 보이기", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "프로그램 끝내기", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &stickies, &sep, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main-tray")
        .tooltip("업무기록 메모")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "stickies" => {
                show_all_stickies(app.clone());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    extras::wait_if_restarting();
    tauri::Builder::default()
        // 두 번 실행 막기: 이미 켜져 있으면 새로 켜지 않고 켜져 있는 관리 창을 앞으로 (가장 먼저 등록해야 함)
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .manage(OpenLock(Mutex::new(())))
        .manage(extras::HitRects::default())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:work-memo.db", migrations())
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        // PC 켜면 자동 실행 (윈도우 시작 프로그램 등록). 켜고 끄기는 설정 화면에서
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--autostart"])))
        // 어디서든 단축키 (등록은 화면에서 설정값을 읽어 set_hotkeys 로)
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // 설정 화면의 [폴더 고르기] 창
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            backup::default_backup_dir,
            backup::backup_target,
            backup::backup_list,
            backup::backup_prune,
            backup::backup_delete,
            extras::autostart_get,
            extras::autostart_set,
            extras::set_hotkeys,
            extras::restore_backup,
            extras::set_hit_rects,
            extras::drag_cursor,
            extras::drag_follow,
            smemo::smemo_scan,
            fastdb::db_tune,
            juso::road_addr,
            update::check_update,
            update::install_update,
            update::idle_seconds,
            default_base_dir,
            ensure_customer_folder,
            folders::find_customer_folders,
            folders::move_folder,
            folders::default_sort_dirs,
            folder_exists,
            open_folder,
            open_sticky,
            show_all_stickies,
            hide_peek,
            list_fonts,
            default_downloads_dir,
            list_new_files,
            move_file
        ])
        .setup(|app| {
            extras::apply_pending_restore(app.handle());
            setup_tray(app)?;
            extras::start_click_through(app.handle());
            Ok(())
        })
        // 관리 창의 ✕는 끄지 않고 숨김 (트레이에 남음)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("프로그램을 시작하지 못했습니다")
        .run(|_app, event| {
            // 창이 모두 닫혀도 트레이에 남음. 트레이 메뉴 "프로그램 끝내기"로만 종료
            if let RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });
}
