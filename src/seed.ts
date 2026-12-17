import type { Customer } from "./types";

// 시험판용 가짜 고객. 실제 고객 정보가 아닙니다.
const NAMES = [
  "홍길동", "김철수", "이영희", "박민수", "최지우", "정하늘", "강바다", "조은별", "윤산들", "장나무",
  "임구름", "한솔빛", "오가람", "서다온", "신보람", "권새봄", "황누리", "안하람", "송이슬", "전한결",
];
const PARTNERS = ["가나에셋", "다라파트너스", "마바금융", "사아컨설팅", ""];
const WRAPPERS = ["김래퍼", "이래퍼", "박래퍼"];
const LENDERS = ["BNK", "하나캐피탈", "OK", "페퍼", ""];
const STATUS_SET: [string, string][] = [
  ["상담", ""],
  ["서류준비중", "직견"],
  ["서류준비중", ""],
  ["접수", ""],
  ["심사승인", ""],
  ["심사승인", "신조완료"],
  ["기표", "18(금) 기표"],
  ["부결", ""],
  ["보류", ""],
];
const TOWNS = ["가상시 나동", "예시구 다동", "샘플시 라동", "시험구 마동"];

export const FAKE_CUSTOMERS: Partial<Customer>[] = NAMES.map((name, i) => {
  const [status, sub] = STATUS_SET[i % STATUS_SET.length];
  const town = TOWNS[i % TOWNS.length];
  const day = String((i % 28) + 1).padStart(2, "0");
  const checks = i % 3 === 0 ? { 대지권: { done: true, note: "" }, 전입세대원: { done: true, note: "본인 1" } } : {};
  return {
    name,
    provider: i % 4 === 0 ? `${name} 배우자(가짜)` : "",
    rrn: `800101-1${String(100000 + i).slice(1)}0`,
    ownership: i % 2 ? "단독" : "공동",
    phone: `010-0000-${String(1000 + i * 37).slice(-4)}`,
    carrier: ["SKT", "KT", "LGU+"][i % 3],
    ch_sms: i % 2,
    ch_kakao: i % 3 === 0 ? 0 : 1,
    nice: String(650 + i * 9),
    kcb: String(640 + i * 10),
    partner: PARTNERS[i % PARTNERS.length],
    wrapper: WRAPPERS[i % WRAPPERS.length],
    referrer: i % 5 === 0 ? "지인 소개(가짜)" : "",
    relation: ["거래처", "자건", "반자건"][i % 3],
    reaction: (i % 5) + 1,
    last_contact: `2026-12-${day}`,
    status,
    sub_status: sub,
    received_at: status === "상담" ? "" : `2026-11-${day}`,
    lender: sub === "직견" || i % 3 === 0 ? "BNK" : LENDERS[i % LENDERS.length],
    addr_jibun: `${town} ${100 + i}-${i + 1}`,
    addr_road: `${town.split(" ")[0]} 시험로 ${10 + i}`,
    kb_price: String(30000 + i * 1500),
    area: ["59㎡", "84㎡", "114㎡"][i % 3],
    households: String(300 + i * 20),
    built_year: String(1998 + (i % 25)),
    checklist: JSON.stringify(checks),
    memo:
      `※ 시험판 가짜 데이터입니다.\n\n` +
      `기존 대출> ${LENDERS[(i + 1) % LENDERS.length] || "없음"} ${5000 + i * 300}만\n` +
      `견적> BNK 2순위 LTV 80% 한도 ${8000 + i * 200}만 금리 9.9%\n\n` +
      `26.11.${day} 상담>\n` +
      (status !== "상담" ? `26.12.${day} 접수>\n` : ""),
  };
});
