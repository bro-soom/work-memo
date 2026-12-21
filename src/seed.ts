import type { Customer, Quote } from "./types";

// 시험판용 가짜 고객. 실제 고객 정보가 아닙니다.
export interface Seed {
  customer: Partial<Customer>;
  quotes: Partial<Quote>[];
  history: { date: string; text: string }[];
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const NAMES = [
  "홍길동", "김철수", "이영희", "박민수", "최지우", "정하늘", "강바다", "조은별", "윤산들", "장나무",
  "임구름", "한솔빛", "오가람", "서다온", "신보람", "권새봄", "황누리", "안하람", "송이슬", "김철수",
];
const PARTNERS = ["가나에셋", "다라파트너스", "마바컨설팅"];
const WRAPPERS = ["김래퍼 팀장", "이래퍼 팀장", "박래퍼 팀장"];
const LENDERS = ["하나캐피탈", "OK", "페퍼"];
// [진행 상태, 내 메모 상태, 기표 금융사]
const STATUS_SET: [string, string, string][] = [
  ["상담", "", ""],
  ["서류준비중", "직견", "BNK"],
  ["서류준비중", "", "BNK"],
  ["접수", "", "BNK"],
  ["승인", "", "하나캐피탈"],
  ["승인", "신조완료", "BNK"],
  ["기표", "18(금) 기표", "BNK"],
  ["부결", "", "OK"],
  ["보류", "", ""],
  ["상담", "", ""],
];
const TOWNS = ["가상시 나동 ○○아파트", "예시구 다동 ○○아파트", "샘플시 라동 ○○아파트", "시험구 마동 ○○아파트"];
const LAST_AGO = [1, 19, 3, 7, 2, 5, 15, 93, 48, 27, 0, 4, 11, 2, 6, 9, 40, 1, 3, 12];

export const FAKE_CUSTOMERS: Seed[] = NAMES.map((name, i) => {
  const [status, sub, lender] = STATUS_SET[i % STATUS_SET.length];
  const town = TOWNS[i % TOWNS.length];
  const rel = ["거래처", "자건", "반자건", "거래처"][i % 4];
  const checks: Record<string, { done: boolean; note: string }> =
    i % 3 === 0
      ? { 대지권: { done: true, note: "" }, 전입세대원: { done: true, note: "본인 외 1" }, 국세: { done: true, note: "완납" } }
      : i % 3 === 1
        ? { 대지권: { done: true, note: "" } }
        : {};
  const received = status === "상담" ? "" : daysAgo(10 + i);
  const history = [{ date: daysAgo(20 + i), text: "첫 상담 (가짜 이력)" }];
  if (received) history.push({ date: received, text: `접수 > ${lender || LENDERS[i % 3]}` });
  return {
    customer: {
      name,
      provider: i % 4 === 0 ? `${name} 배우자(가짜)` : name,
      rrn: `800101-1${String(100000 + i).slice(1)}0`,
      ownership: i % 2 ? "단독" : "공동",
      phone: `010-0000-${String(1000 + i * 37).slice(-4)}`,
      carrier: ["SKT", "KT", "LGU+"][i % 3],
      ch_sms: i % 2,
      ch_kakao: i % 3 === 0 ? 0 : 1,
      nice: String(650 + i * 9),
      kcb: String(640 + i * 10),
      partner: rel === "거래처" ? PARTNERS[i % PARTNERS.length] : "",
      wrapper: WRAPPERS[i % WRAPPERS.length],
      referrer: i % 5 === 0 ? "지인 소개(가짜)" : "",
      relation: rel,
      reaction: (i % 5) + 1,
      last_contact: daysAgo(LAST_AGO[i]),
      status,
      sub_status: sub,
      received_at: received,
      lender,
      tag: i % 6 === 0 ? "2차" : "",
      addr_jibun: `${town} ${100 + i}동`,
      addr_road: `${town.split(" ")[0]} 시험로 ${10 + i}`,
      kb_price: String(30000 + i * 1500),
      area: ["59㎡", "84㎡", "114㎡"][i % 3],
      households: String(300 + i * 20),
      built_year: String(1998 + (i % 25)),
      grade: String(1 + (i % 7)),
      recent_trade: `${29000 + i * 1500}만`,
      existing_loans: `가은행 ${15000 + i * 500}만 (1순위)`,
      checklist: JSON.stringify(checks),
      changed_at: i === 1 ? daysAgo(0) : "",
      memo: `※ 시험판 가짜 데이터입니다.\n\n통화: 오전엔 통화 어려움, 카톡 선호.\n배우자 명의 차량 할부 있음 (DSR 영향 확인).`,
    },
    quotes:
      status === "상담" || status === "보류"
        ? []
        : [
            { lender: "BNK", rank: "2순위", ltv: "80%", limit_amt: `${8000 + i * 200}만`, available: `${3000 + i * 100}만`, rate: "연 9.9%" },
            { lender: "하나캐피탈", rank: "2순위", ltv: "75%", limit_amt: `${7500 + i * 200}만`, available: `${2500 + i * 100}만`, rate: "연 10.5%" },
          ],
    history,
  };
});
