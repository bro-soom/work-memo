//! 심사의뢰서 엑셀 (12-28 숨형): 양식·조견표 읽기, 새 엑셀 저장. 내용은 화면(review-xlsx.ts)에서 만듦
use std::io::Write;
use std::path::Path;

/// 엑셀 파일(.xlsx·.xlsm) 읽기. 엑셀에서 열어 둔 파일도 읽음
#[tauri::command(async)]
pub fn review_read(path: String) -> Result<tauri::ipc::Response, String> {
    let p = Path::new(&path);
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !matches!(ext.as_str(), "xlsx" | "xlsm") {
        return Err("엑셀 파일(.xlsx)이 아닙니다".to_string());
    }
    std::fs::read(p).map(tauri::ipc::Response::new).map_err(|e| format!("엑셀 파일을 읽을 수 없습니다: {e}"))
}

/// 고객 폴더에 새 엑셀 저장. 같은 이름이 있으면 덮어쓰지 않고 "이름 (2).xlsx"로. 돌려주는 값: 저장한 자리
#[tauri::command(async)]
pub fn review_save(dir: String, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let dir = Path::new(&dir);
    if !dir.is_dir() {
        return Err("고객 서류 폴더가 없습니다".to_string());
    }
    let dest = crate::free_path(&dir.join(crate::safe_name(&name)));
    let mut f = std::fs::File::create_new(&dest).map_err(|e| format!("엑셀을 저장할 수 없습니다: {e}"))?;
    f.write_all(&bytes).map_err(|e| format!("엑셀을 저장할 수 없습니다: {e}"))?;
    Ok(dest.to_string_lossy().to_string())
}
