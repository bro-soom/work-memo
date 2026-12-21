//! 저장 속도 (12-21 숨형 요청)
//!
//! tauri-plugin-sql 이 만드는 연결은 SQLite 기본 저장 방식(DELETE 모드 + 매번 디스크 확정)이라
//! 한 줄 쓸 때마다 디스크에 여러 번 "확정"을 해서 느립니다.
//! 화면(JS)에서 자료를 연 뒤 이 명령으로 같은 파일에 대한 연결 묶음을 새로 만들어 바꿔 끼웁니다.
//!   - WAL: 바뀐 내용을 옆 파일(work-memo.db-wal)에 이어 쓰고 나중에 한꺼번에 본 파일에 옮김
//!   - synchronous = NORMAL: WAL 에서는 커밋마다 디스크 확정을 하지 않음.
//!     프로그램이 갑자기 꺼져도 자료가 깨지지는 않고, 정전 같은 경우 마지막 몇 초 저장만 빠질 수 있음
//! 이 설정은 연결마다 따로라서, 플러그인 연결을 그대로 쓰면 첫 연결에만 걸립니다. 그래서 묶음째 바꿉니다.

use std::time::Duration;

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_sql::{DbInstances, DbPool};

/// 화면에서 Database.load("sqlite:work-memo.db") 로 여는 이름과 같아야 함
const KEY: &str = "sqlite:work-memo.db";
const FILE: &str = "work-memo.db";

#[tauri::command]
pub async fn db_tune(app: AppHandle, instances: State<'_, DbInstances>) -> Result<(), String> {
    // tauri-plugin-sql 이 work-memo.db 를 두는 곳과 같은 폴더
    let path = app.path().app_config_dir().map_err(|e| e.to_string())?.join(FILE);
    let opts = SqliteConnectOptions::new()
        .filename(&path)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));
    // 새 묶음을 먼저 만든 뒤 바꿔 끼움 (그 사이 다른 창의 저장이 끊기지 않게). 못 만들면 원래 연결 그대로
    let pool = SqlitePoolOptions::new().connect_with(opts).await.map_err(|e| e.to_string())?;
    let old = instances.0.write().await.insert(KEY.into(), DbPool::Sqlite(pool));
    if let Some(DbPool::Sqlite(p)) = old {
        p.close().await;
    }
    Ok(())
}
