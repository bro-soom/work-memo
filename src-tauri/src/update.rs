//! 자동 업데이트 (비공개 저장소용)
//!
//! 비공개 GitHub 저장소의 "가장 최근 릴리스"에서 새 버전을 받아 설치합니다.
//! 저장소가 공개면 열쇠 없이 되고, 비공개로 바꾸면 설정 화면에 "업데이트 열쇠"(GitHub 읽기 전용 토큰)를 넣어야 합니다.
//! 열쇠는 프로그램 파일 안에 넣지 않고 이 PC의 데이터에만 저장합니다.
//!
//! 순서
//! 1. 가장 최근 릴리스 정보를 읽어 latest.json(새 버전 안내 파일)의 주소를 찾음
//! 2. 업데이트 부품(tauri-plugin-updater)이 latest.json을 읽고 지금 버전보다 새것인지 비교
//! 3. 새 버전이면 설치 파일을 받아 서명(진짜 숨형 프로그램인지)을 확인한 뒤 설치하고 다시 켬

use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};

const REPO: &str = "bro-soom/work-memo";
const API_VERSION: &str = "2022-11-28";

#[derive(serde::Serialize)]
pub struct UpdateInfo {
    /// 지금 쓰는 버전
    current: String,
    /// 새 버전 (없으면 null)
    latest: Option<String>,
    /// 새 버전 설명
    notes: String,
}

#[derive(serde::Deserialize)]
struct Asset {
    name: String,
    /// API 주소 (Accept: application/octet-stream 로 받으면 파일 내용)
    url: String,
}

#[derive(serde::Deserialize)]
struct Release {
    assets: Vec<Asset>,
}

/// 열쇠는 저장소가 비공개일 때만 필요. 비어 있으면 열쇠 없이(공개 저장소로) 확인
fn clean_token(token: &str) -> Result<String, String> {
    let t = token.trim().to_string();
    if !t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("업데이트 열쇠 모양이 이상합니다. 복사할 때 다른 글자가 섞였는지 확인해 주세요".into());
    }
    Ok(t)
}

/// 가장 최근 릴리스에서 latest.json 의 API 주소를 찾음. 릴리스가 없으면 None
async fn feed_url(token: &str) -> Result<Option<String>, String> {
    // 업데이트 부품과 같은 방식으로 암호화 통신 준비 (이미 돼 있으면 그냥 넘어감)
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .user_agent(concat!("work-memo/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("인터넷 연결을 준비하지 못했습니다: {e}"))?;
    let mut req = client.get(format!("https://api.github.com/repos/{REPO}/releases/latest"));
    if !token.is_empty() {
        req = req.bearer_auth(token);
    }
    let res = req
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .send()
        .await
        .map_err(|e| format!("업데이트 서버에 연결하지 못했습니다. 인터넷을 확인해 주세요 ({e})"))?;
    match res.status().as_u16() {
        200 => {}
        401 => return Err("업데이트 열쇠가 맞지 않거나 기간이 끝났습니다. 새 열쇠를 넣어 주세요".into()),
        // 열쇠 없이 비공개 저장소를 보면 404 → 아래에서 Ok(None)
        // 릴리스가 하나도 없거나, 열쇠에 이 저장소 읽기 권한이 없을 때
        404 => return Ok(None),
        403 | 429 => return Err("잠시 뒤 다시 확인해 주세요 (업데이트 서버가 요청을 잠시 막았습니다)".into()),
        s => return Err(format!("업데이트 확인 중 문제가 생겼습니다 (코드 {s})")),
    }
    let rel: Release = res.json().await.map_err(|e| format!("업데이트 정보를 읽지 못했습니다: {e}"))?;
    Ok(rel.assets.into_iter().find(|a| a.name == "latest.json").map(|a| a.url))
}

async fn find_update(app: &AppHandle, token: &str) -> Result<Option<Update>, String> {
    let token = clean_token(token)?;
    let Some(url) = feed_url(&token).await? else {
        return Ok(None);
    };
    let url = url.parse().map_err(|e| format!("업데이트 주소가 이상합니다: {e}"))?;
    let mut builder = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| format!("업데이트 준비 중 문제가 생겼습니다: {e}"))?;
    if !token.is_empty() {
        builder = builder
            .header("Authorization", format!("Bearer {token}"))
            .map_err(|e| format!("업데이트 준비 중 문제가 생겼습니다: {e}"))?;
    }
    let updater = builder
        // latest.json 과 설치 파일 둘 다 "파일 내용"으로 받기
        .header("Accept", "application/octet-stream")
        .and_then(|b| b.header("X-GitHub-Api-Version", API_VERSION))
        .and_then(|b| b.build())
        .map_err(|e| format!("업데이트 준비 중 문제가 생겼습니다: {e}"))?;
    updater.check().await.map_err(|e| format!("업데이트 확인 중 문제가 생겼습니다: {e}"))
}

/// 새 버전이 있는지 확인만 함
#[tauri::command]
pub async fn check_update(app: AppHandle, token: String) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    let up = find_update(&app, &token).await?;
    Ok(UpdateInfo {
        current,
        latest: up.as_ref().map(|u| u.version.clone()),
        notes: up.and_then(|u| u.body).unwrap_or_default(),
    })
}

/// 새 버전을 받아 설치. 윈도우에서는 설치 프로그램이 뜨면서 이 프로그램은 저절로 꺼지고, 설치가 끝나면 다시 켜집니다
#[tauri::command]
pub async fn install_update(app: AppHandle, token: String) -> Result<(), String> {
    let Some(up) = find_update(&app, &token).await? else {
        return Err("설치할 새 버전이 없습니다".into());
    };
    up.download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| format!("새 버전을 설치하지 못했습니다: {e}"))?;
    // 윈도우가 아닌 곳에서만 여기까지 옴
    app.restart();
}

/// 마지막으로 키보드·마우스를 쓴 뒤 몇 초 지났는지 (윈도우 전체 기준, 다른 프로그램 포함).
/// 자동 업데이트를 쓰는 중이 아닐 때만 설치하려고 씀
#[tauri::command]
pub fn idle_seconds() -> u64 {
    #[cfg(windows)]
    {
        #[repr(C)]
        struct LastInputInfo {
            cb_size: u32,
            dw_time: u32,
        }
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetLastInputInfo(plii: *mut LastInputInfo) -> i32;
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetTickCount() -> u32;
        }
        let mut info = LastInputInfo { cb_size: std::mem::size_of::<LastInputInfo>() as u32, dw_time: 0 };
        unsafe {
            if GetLastInputInfo(&mut info) == 0 {
                return 0;
            }
            (GetTickCount().wrapping_sub(info.dw_time) / 1000) as u64
        }
    }
    #[cfg(not(windows))]
    {
        0
    }
}
