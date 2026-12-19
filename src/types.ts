export const STATUSES = ["상담", "서류준비중", "접수", "승인", "기표", "부결", "보류"] as const;
/** 진행 중으로 보는 상태 */
export const ACTIVE = ["서류준비중", "접수", "승인"];
export const RELATIONS = ["", "거래처", "자건", "반자건"] as const;
export const CHECK_ITEMS = [
  "대지권",
  "별도등기",
  "전입세대원",
  "건보",
  "연금",
  "국세",
  "지방세",
  "사업자·업종",
  "주택소유수",
] as const;

export interface Customer {
  id: number;
  name: string;
  provider: string;
  rrn: string;
  ownership: string;
  phone: string;
  carrier: string;
  ch_sms: number;
  ch_kakao: number;
  nice: string;
  kcb: string;
  partner: string;
  wrapper: string;
  referrer: string;
  relation: string;
  reaction: number;
  last_contact: string;
  status: string;
  sub_status: string;
  received_at: string;
  lender: string;
  addr_jibun: string;
  addr_road: string;
  kb_price: string;
  area: string;
  households: string;
  built_year: string;
  checklist: string;
  memo: string;
  folder_path: string;
  report_text: string;
  /** 메모 밖 특이사항 */
  remark: string;
  existing_loans: string;
  recent_trade: string;
  tag: string;
  changed_at: string;
  created_at: string;
  updated_at: string;
}

export interface Quote {
  id: number;
  customer_id: number;
  lender: string;
  rank: string;
  ltv: string;
  limit_amt: string;
  available: string;
  rate: string;
}

export interface HistoryItem {
  id: number;
  customer_id: number;
  date: string;
  text: string;
}

/** 체크리스트 한 칸: 완료 여부 + 짧은 메모 */
export type Checklist = Record<string, { done: boolean; note: string }>;

export function parseChecklist(s: string): Checklist {
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
}

/** 고객번호 표시: C-0001 */
export function customerNo(id: number): string {
  return "C-" + String(id).padStart(4, "0");
}

/** 오늘 날짜 YYYY-MM-DD (PC 시간 기준) */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 2026-12-10 → 26.12.10 */
export function shortDate(s: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(2, 10).replace(/-/g, ".") : s;
}

/** 2026-12-06 → 26.12.06(일) */
export function dateDow(s: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return `${shortDate(s)}(${"일월화수목금토"[new Date(y, m - 1, d).getDay()]})`;
}

/** 날짜로부터 지난 일수 (날짜가 없으면 null) */
export function daysSince(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  const t = new Date();
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.round((b - a) / 86400000);
}

/** 대출 절차 칸 (대시보드 분류용). 숨형이 대시보드에서 제목·칸을 바꾸고 더할 수 있음 (설정 stages)
 *  keys: 내 메모 상태에 이 글자가 있으면 이 칸 (쉼표로 여러 개, 띄어쓰기 무시)
 *  status: 내 메모 상태로 못 정하면 진행 상태가 이것인 고객을 이 칸에 (쉼표로 여러 개)
 *  맨 끝 칸 = 기표 완료 칸 (이번 달 것만, 기표일·기표 금액 표시) */
export interface StageDef {
  name: string;
  keys: string;
  status: string;
}
export const DEFAULT_STAGES: StageDef[] = [
  { name: "접수·신용조회", keys: "신용조회, 접수", status: "" },
  { name: "신용조회 완료", keys: "조회완료", status: "" },
  { name: "서류 준비중", keys: "서류, 직견", status: "서류준비중" },
  { name: "심사중", keys: "심사", status: "접수" },
  { name: "자서 예정", keys: "자필, 자서", status: "" },
  { name: "기표 예정", keys: "기표예정", status: "승인" },
  { name: "기표 완료", keys: "기표완료", status: "기표" },
];
let stageDefs: StageDef[] = DEFAULT_STAGES;
export function getStages(): StageDef[] {
  return stageDefs;
}
/** 설정에 저장된 칸 목록을 읽어 씀 (깨졌거나 없으면 기본 7칸) */
export function setStages(raw: string | null): void {
  try {
    const v = JSON.parse(raw || "null");
    stageDefs =
      Array.isArray(v) && v.length && v.every((d) => d && typeof d.name === "string")
        ? v.map((d) => ({ name: String(d.name), keys: String(d.keys ?? ""), status: String(d.status ?? "") }))
        : DEFAULT_STAGES;
  } catch {
    stageDefs = DEFAULT_STAGES;
  }
}
const words = (s: string) => s.split(",").map((w) => w.replace(/\s/g, "")).filter(Boolean);

/** 내 메모 상태(= 목록 메모 이름) 글자에서 칸을 읽고(가장 길게 맞는 글자 우선), 못 읽으면 진행 상태로. 해당 없으면 -1 */
export function stageOf(c: { sub_status: string; status: string }): number {
  const t = c.sub_status.replace(/\s/g, "");
  if (c.status !== "부결" && c.status !== "보류") {
    let best = -1;
    let len = 0;
    stageDefs.forEach((d, i) => {
      for (const w of words(d.keys)) if (t.includes(w) && w.length > len) [best, len] = [i, w.length];
    });
    if (best >= 0) return best;
  }
  return stageDefs.findIndex((d) => words(d.status).includes(c.status));
}

/** 주민번호(또는 생년월일 6자리) 앞부분에서 생일 읽기 (양력으로 봄). 못 읽으면 null */
export function birthdayOf(rrn: string): { m: number; d: number } | null {
  const x = rrn.match(/^\d{2}(\d{2})(\d{2})/);
  if (!x) return null;
  const m = Number(x[1]);
  const d = Number(x[2]);
  return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { m, d } : null;
}

/** 생일 안부 문자 추천 문구. {이름}은 고객 이름으로 바뀜 */
export const BIRTHDAY_MSGS = [
  "{이름} 고객님, 생일 진심으로 축하드립니다. 오늘 하루 행복하고 따뜻한 시간 보내세요.",
  "{이름} 고객님, 생신 축하드립니다! 늘 건강하시고 하시는 일마다 잘 풀리시길 바랍니다.",
  "생일 축하드립니다, {이름} 고객님. 맛있는 식사 하시고 편안한 하루 되세요.",
  "{이름} 고객님, 오늘은 고객님의 특별한 날이네요. 생일 축하드리며 한 해 동안 좋은 일만 가득하시길 응원합니다.",
  "{이름} 고객님, 생일을 진심으로 축하드립니다. 늘 믿어 주셔서 감사드리고, 앞으로도 건강하고 풍성한 한 해 되시길 바랍니다.",
  "{이름} 고객님, 생일 축하드려요! 오늘만큼은 일 잊으시고 가족분들과 즐거운 시간 보내시길 바랍니다.",
  "{이름} 고객님, 생신을 축하드립니다. 건강 잘 챙기시고 올 한 해도 모든 일이 술술 풀리시길 기원합니다.",
  "{이름} 고객님, 즐겁고 행복한 생일 보내세요. 사업도 가정도 늘 활짝 피시길 바랍니다. 축하드립니다!",
  "{이름} 고객님 덕분에 저도 힘이 나는 한 해였습니다. 생일 진심으로 축하드립니다.",
  "{이름} 고객님, 생일 축하드립니다. 작은 마음이지만 오늘 하루 웃음 가득하시길 바랍니다.",
  "{이름} 고객님, 해피 버스데이! 올해도 건강과 행운이 늘 함께하시길 바랍니다.",
  "{이름} 고객님, 생일 축하드립니다. 바쁜 중에도 오늘은 스스로를 위해 따뜻한 시간 가지시길 바랍니다.",
];
