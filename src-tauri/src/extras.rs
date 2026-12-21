//! PC 켜면 자동 실행, 어디서든 단축키, 백업 되살리기

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/* ---------- PC 켜면 자동 실행 ---------- */

#[tauri::command]
pub fn autostart_get(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
pub fn autostart_set(app: AppHandle, on: bool) -> Result<(), String> {
    let m = app.autolaunch();
    if on { m.enable() } else { m.disable() }.map_err(|e| e.to_string())
}

/* ---------- 어디서든 단축키 ---------- */

/// 단축키 다시 등록. 새 메모 / 검색. 빈 글자는 끔. 다른 프로그램이 쓰고 있으면 오류 글을 돌려줌
#[tauri::command]
pub fn set_hotkeys(app: AppHandle, new_memo: String, search: String) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut errs: Vec<String> = Vec::new();
    for (keys, action) in [(new_memo, "new"), (search, "search")] {
        let keys = keys.trim().to_string();
        if keys.is_empty() {
            continue;
        }
        let r = gs.on_shortcut(keys.as_str(), move |app, _sc, ev| {
            if ev.state != ShortcutState::Pressed {
                return;
            }
            if action == "search" {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
            let _ = app.emit_to("main", "wm-hotkey", action);
        });
        if let Err(e) = r {
            errs.push(format!("{keys}: {e}"));
        }
    }
    if errs.is_empty() {
        Ok(())
    } else {
        Err(errs.join(", "))
    }
}

/* ---------- 백업 되살리기 ---------- */

const PENDING: &str = "restore-pending.txt";
const DB: &str = "work-memo.db";

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    // tauri-plugin-sql 이 work-memo.db 를 두는 곳과 같은 폴더
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// 고른 백업으로 되살리기: 표시만 해 두고 프로그램을 다시 켬. 다시 켜질 때(자료를 열기 전에) 파일을 바꿔 끼움
#[tauri::command]
pub fn restore_backup(app: AppHandle, path: String) -> Result<(), String> {
    let p = Path::new(path.trim());
    let head = std::fs::read(p).map_err(|e| format!("백업 파일을 읽을 수 없습니다: {e}"))?;
    if head.len() < 100 || !head.starts_with(b"SQLite format 3\0") {
        return Err("백업 파일이 아니거나 깨져 있습니다".into());
    }
    let dir = data_dir(&app)?;
    std::fs::write(dir.join(PENDING), p.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    std::process::Command::new(exe)
        .arg("--after-restore")
        .spawn()
        .map_err(|e| format!("프로그램을 다시 켜지 못했습니다: {e}"))?;
    app.exit(0);
    Ok(())
}

/// 프로그램을 켤 때(자료를 열기 전) 되살리기 표시가 있으면 백업 파일로 바꿔 끼움.
/// 바꾸기 전 자료는 work-memo.before-restore.db 로 한 벌 남김
pub fn apply_pending_restore(app: &AppHandle) {
    let Ok(dir) = data_dir(app) else { return };
    let mark = dir.join(PENDING);
    let Ok(src) = std::fs::read_to_string(&mark) else { return };
    let _ = std::fs::remove_file(&mark);
    let src = PathBuf::from(src.trim());
    if !src.is_file() {
        return;
    }
    let db = dir.join(DB);
    let keep = dir.join("work-memo.before-restore.db");
    // WAL 저장 방식: 최근에 바뀐 내용이 옆 파일(-wal)에 남아 있을 수 있어 본 파일과 같이 옮겨 둠
    let wal = dir.join(format!("{DB}-wal"));
    let keep_wal = dir.join("work-memo.before-restore.db-wal");
    if db.exists() {
        let _ = std::fs::remove_file(&keep);
        let _ = std::fs::remove_file(&keep_wal);
        let _ = std::fs::remove_file(dir.join("work-memo.before-restore.db-shm"));
        if std::fs::rename(&db, &keep).is_err() {
            return; // 바꿔 끼울 수 없으면 아무것도 안 함
        }
        if wal.exists() && std::fs::rename(&wal, &keep_wal).is_err() {
            let _ = std::fs::rename(&keep, &db); // 같이 못 옮기면 원래대로 두고 그만둠
            return;
        }
    }
    for ext in ["-wal", "-shm"] {
        let _ = std::fs::remove_file(dir.join(format!("{DB}{ext}")));
    }
    if std::fs::copy(&src, &db).is_err() {
        // 실패하면 원래 자료를 되돌려 놓음
        let _ = std::fs::rename(&keep, &db);
        let _ = std::fs::rename(&keep_wal, &wal);
    }
}

/// 되살리기로 다시 켜진 경우: 앞 프로그램이 완전히 끝날 때까지 잠깐 기다림 (두 번 실행 막기에 걸리지 않게)
pub fn wait_if_restarting() {
    if std::env::args().any(|a| a == "--after-restore") {
        std::thread::sleep(std::time::Duration::from_millis(2500));
    }
}

/* ---------- 진행 보드: 투명한 곳은 클릭이 뒤(바탕화면)로 지나가게 ---------- */

use std::collections::HashMap;
use std::sync::Mutex;

/// 창별로 "보이는 부분" 사각형들 (창 안쪽 기준, 논리 좌표 [x, y, w, h]). None = 창 전체가 클릭됨
#[derive(Default)]
pub struct HitRects(pub Mutex<HashMap<String, Option<Vec<[f64; 4]>>>>);

#[tauri::command]
pub fn set_hit_rects(window: tauri::WebviewWindow, state: tauri::State<'_, HitRects>, rects: Option<Vec<[f64; 4]>>) {
    let off = rects.is_none();
    if let Ok(mut m) = state.0.lock() {
        m.insert(window.label().to_string(), rects);
    }
    if off {
        let _ = window.set_ignore_cursor_events(false);
    }
}

/// 마우스 위치를 계속 보다가, 창 안의 투명한 곳 위에 있으면 그 창이 클릭을 받지 않게 함
/// (창 가장자리 6px은 크기 조절용으로 남김)
pub fn start_click_through(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut ignoring: HashMap<String, bool> = HashMap::new();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(40));
            let map = match app.state::<HitRects>().0.lock() {
                Ok(m) => m.clone(),
                Err(_) => continue,
            };
            for (label, rects) in map {
                let Some(w) = app.get_webview_window(&label) else {
                    ignoring.remove(&label);
                    continue;
                };
                let want = match rects {
                    None => false,
                    Some(rs) => {
                        let (Ok(c), Ok(p), Ok(s), Ok(f)) = (w.cursor_position(), w.inner_position(), w.inner_size(), w.scale_factor()) else {
                            continue;
                        };
                        let x = (c.x - p.x as f64) / f;
                        let y = (c.y - p.y as f64) / f;
                        let (ww, hh) = (s.width as f64 / f, s.height as f64 / f);
                        if x < 0.0 || y < 0.0 || x > ww || y > hh {
                            continue; // 창 밖: 그대로 둠
                        }
                        const EDGE: f64 = 6.0;
                        let edge = x < EDGE || y < EDGE || x > ww - EDGE || y > hh - EDGE;
                        !(edge || rs.iter().any(|r| x >= r[0] && y >= r[1] && x <= r[0] + r[2] && y <= r[1] + r[3]))
                    }
                };
                if ignoring.get(&label) != Some(&want) && w.set_ignore_cursor_events(want).is_ok() {
                    ignoring.insert(label, want);
                }
            }
        }
    });
}

/// 스티커 메모를 끄는 동안: 마우스 위치(화면 기준 물리 픽셀)와 왼쪽 버튼이 아직 눌려 있는지.
/// 손을 떼면(눌림 false) 스티커가 진행 보드의 어느 칸 위에 놓였는지 봄
#[tauri::command]
pub fn drag_cursor(window: tauri::WebviewWindow) -> (f64, f64, bool) {
    let (x, y) = window.cursor_position().map(|p| (p.x, p.y)).unwrap_or((0.0, 0.0));
    (x, y, primary_button_down())
}

/// 원격 데스크톱(크롬 원격 데스크톱 등)에서 윈도우 기본 끌기가 안 먹을 때: 마우스 버튼을 뗄 때까지
/// 커서를 따라 창을 옮김 (프로그램 안에서 커서 위치를 직접 읽어 옮기므로 화면 이벤트보다 부드러움)
static FOLLOWING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub fn drag_follow(window: tauri::WebviewWindow) {
    use std::sync::atomic::Ordering;
    if FOLLOWING.swap(true, Ordering::SeqCst) {
        return;
    }
    let (Ok(c0), Ok(p0)) = (window.cursor_position(), window.outer_position()) else {
        FOLLOWING.store(false, Ordering::SeqCst);
        return;
    };
    std::thread::spawn(move || {
        let mut last = (p0.x, p0.y);
        while primary_button_down() {
            if let Ok(c) = window.cursor_position() {
                let x = p0.x + (c.x - c0.x).round() as i32;
                let y = p0.y + (c.y - c0.y).round() as i32;
                if (x, y) != last {
                    let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
                    last = (x, y);
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(8));
        }
        FOLLOWING.store(false, Ordering::SeqCst);
    });
}

#[cfg(windows)]
fn primary_button_down() -> bool {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetAsyncKeyState(vkey: i32) -> i16;
        fn GetSystemMetrics(index: i32) -> i32;
    }
    unsafe {
        // 마우스 왼쪽·오른쪽을 바꿔 쓰는 설정이면 오른쪽 버튼이 주 버튼
        let vk = if GetSystemMetrics(23) != 0 { 0x02 } else { 0x01 };
        (GetAsyncKeyState(vk) as u16 & 0x8000) != 0
    }
}
#[cfg(not(windows))]
fn primary_button_down() -> bool {
    false
}
