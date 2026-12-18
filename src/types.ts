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

/** 대출 절차 7단계 (대시보드 분류용) */
export const STAGES = ["접수·신용조회", "신용조회 완료", "서류 준비중", "심사중", "자서 예정", "기표 예정", "기표 완료"] as const;

/** 내 메모 상태(= 목록 메모 이름) 글자에서 단계를 읽고, 못 읽으면 진행 상태로 짐작. 해당 없으면 -1 */
export function stageOf(c: { sub_status: string; status: string }): number {
  const t = c.sub_status.replace(/\s/g, "");
  if (c.status !== "부결" && c.status !== "보류") {
    if (/기표예정/.test(t)) return 5;
    if (/기표완료/.test(t)) return 6;
    if (/자필|자서/.test(t)) return 4;
    if (/심사/.test(t)) return 3;
    if (/서류|직견/.test(t)) return 2;
    if (/조회완료/.test(t)) return 1;
    if (/신용조회|접수/.test(t)) return 0;
  }
  return ({ 서류준비중: 2, 접수: 3, 승인: 5, 기표: 6 } as Record<string, number>)[c.status] ?? -1;
}
