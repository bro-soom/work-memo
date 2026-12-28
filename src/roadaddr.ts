/* 도로명 주소 자동 넣기 (12-24 숨형)
 * 메모에 지번 주소 줄만 있고 도로명 줄이 없으면, 메모에서 나갈 때·Ctrl+S 때 도로명주소 검색 API로 찾아
 * 지번 주소 바로 다음 줄에 "헌릉로571길 20"처럼 넣음. 승인키는 설정 화면에서 숨형이 넣음(settings juso_key) */
import { invoke } from "@tauri-apps/api/core";
import { getSetting } from "./db";
import { parseNote } from "./parse";

/** 같은 주소를 여러 번 묻지 않게 (못 찾은 것도 기억). 프로그램을 끄면 비워짐 */
const cache = new Map<string, string | null>();
let lastError = "";

/** 지번 주소 줄에서 검색할 부분: "서울특별시 강남구 세곡동 579 강남엘에이치1단지 제106동…" → "서울특별시 강남구 세곡동 579" */
export function jibunKeyword(line: string): string {
  const words = line.replace(/[,()]/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 1; i < words.length; i++) {
    const w = words[i].replace(/번지$/, "");
    const lot = /^(산\s?)?\d+(-\d+)?$/.test(w);
    // "산 12" 처럼 띄어 쓴 산
    if (words[i] === "산" && /^\d+(-\d+)?$/.test(words[i + 1] ?? "")) return [...words.slice(0, i), `산${words[i + 1]}`].join(" ");
    if (lot && /(동|리|가|읍|면)\d*$/.test(words[i - 1])) return [...words.slice(0, i), w].join(" ");
  }
  // 번지를 못 찾으면 아파트 동·호(제106동, 1502호 등) 앞까지
  const cut = words.findIndex((w) => /^제?\d+(동|층|호)$/.test(w));
  return (cut > 0 ? words.slice(0, cut) : words).join(" ");
}

/** 메모에 도로명 줄을 넣은 새 글. 넣을 것이 없거나(이미 있음·지번 없음·승인키 없음·못 찾음) 실패하면 null */
export async function withRoadAddr(body: string): Promise<string | null> {
  fresh = "";
  const p = parseNote(body);
  if (!p.addr_jibun || p.addr_road) return null;
  const key = ((await getSetting("juso_key")) || "").trim();
  if (!key) return null;
  const kw = jibunKeyword(p.addr_jibun);
  if (!kw) return null;
  let road = cache.get(kw);
  if (road === undefined) {
    try {
      road = (await invoke<string | null>("road_addr", { key, keyword: kw })) ?? null;
      cache.set(kw, road);
      lastError = "";
    } catch (e) {
      lastError = String(e);
      fresh = lastError;
      return null; // 인터넷·승인키 문제는 다음에 다시
    }
  }
  if (!road) return null;
  const lines = body.split("\n");
  const at = lines.findIndex((l) => l.trim() === p.addr_jibun.trim());
  if (at < 0) return null;
  // 바로 다음 줄이 이미 같은 도로명이면 넣지 않음
  if ((lines[at + 1] ?? "").replace(/\s/g, "") === road.replace(/\s/g, "")) return null;
  lines.splice(at + 1, 0, road);
  return lines.join("\n");
}

/** 바로 전 withRoadAddr에서 난 오류 (없으면 ""). 메모 아래 줄에 보여 줌 (12-28 숨형: 자동으로 안 들어감) */
let fresh = "";
export function roadAddrFailed(): string {
  return fresh;
}

/** 마지막 검색 오류 (설정 화면 시험 단추용) */
export function roadAddrError(): string {
  return lastError;
}

/** 설정 화면 [시험]: 승인키로 한 번 찾아 봄 */
export async function testRoadAddr(key: string, keyword: string): Promise<string> {
  const r = await invoke<string | null>("road_addr", { key: key.trim(), keyword });
  return r ?? "";
}
