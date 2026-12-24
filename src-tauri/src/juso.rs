//! 도로명 주소 찾기 (12-24 숨형): 메모의 지번 주소로 행정안전부 도로명주소 검색 API(juso.go.kr)를 불러
//! "헌릉로571길 20"처럼 도로명 + 건물번호를 돌려줌. 승인키는 숨형이 설정 화면에 넣음(저장소에 넣지 않음)
use serde_json::Value;

const API: &str = "https://business.juso.go.kr/addrlink/addrLinkApi.do";

/// 돌려주는 값: 도로명 + 건물번호 (못 찾으면 None). 결과가 여러 개면 가장 위의 것
#[tauri::command]
pub async fn road_addr(key: String, keyword: String) -> Result<Option<String>, String> {
    let key = key.trim();
    let keyword = keyword.trim();
    if key.is_empty() || keyword.is_empty() {
        return Ok(None);
    }
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let url = reqwest::Url::parse_with_params(
        API,
        &[("confmKey", key), ("currentPage", "1"), ("countPerPage", "5"), ("keyword", keyword), ("resultType", "json")],
    )
    .map_err(|e| format!("주소 검색 주소를 만들지 못했습니다: {e}"))?;
    let client = reqwest::Client::builder()
        .user_agent(concat!("work-memo/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| format!("인터넷 연결을 준비하지 못했습니다: {e}"))?;
    let res = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("주소 검색 서버에 연결하지 못했습니다 ({e})"))?;
    let v: Value = res.json().await.map_err(|e| format!("주소 검색 결과를 읽지 못했습니다: {e}"))?;
    let common = &v["results"]["common"];
    let code = common["errorCode"].as_str().unwrap_or("");
    if code != "0" {
        let msg = common["errorMessage"].as_str().unwrap_or("알 수 없는 오류");
        return Err(format!("주소 검색 오류: {msg} (코드 {code})"));
    }
    let Some(j) = v["results"]["juso"].as_array().and_then(|a| a.first()) else {
        return Ok(None);
    };
    Ok(road_part(j))
}

/// 결과 한 줄에서 "도로명 건물번호(-부번)"
fn road_part(j: &Value) -> Option<String> {
    let s = |k: &str| j[k].as_str().unwrap_or("").trim().to_string();
    let rn = s("rn");
    let main = s("buldMnnm");
    if !rn.is_empty() && !main.is_empty() {
        let sub = s("buldSlno");
        let no = if sub.is_empty() || sub == "0" { main } else { format!("{main}-{sub}") };
        return Some(format!("{rn} {no}"));
    }
    // 예비: "서울특별시 강남구 헌릉로571길 20" 에서 '로/길'로 끝나는 말부터
    let part = s("roadAddrPart1");
    let words: Vec<&str> = part.split_whitespace().collect();
    let i = words.iter().position(|w| w.ends_with('로') || w.ends_with('길'))?;
    Some(words[i..].join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn road_part_reads_fields() {
        assert_eq!(road_part(&json!({"rn":"헌릉로571길","buldMnnm":"20","buldSlno":"0"})), Some("헌릉로571길 20".into()));
        assert_eq!(road_part(&json!({"rn":"테헤란로","buldMnnm":"152","buldSlno":"3"})), Some("테헤란로 152-3".into()));
        assert_eq!(road_part(&json!({"roadAddrPart1":"서울특별시 강남구 헌릉로571길 20"})), Some("헌릉로571길 20".into()));
        assert_eq!(road_part(&json!({})), None);
    }
}
