/** 진행 상태 목록 (숨형이 설정 화면에서 더하고·이름 바꾸고·순서 바꿈, 설정 statuses).
 *  맨 앞 = 새 고객의 기본 상태, 맨 끝 = 기표 완료(월 정산·사후관리 기준) */
export const DEFAULT_STATUSES = ["신용조회(접수)", "신용조회완료", "서류준비중", "심사중", "자서예정", "기표예정", "기표완료"];
let statusList: string[] = [...DEFAULT_STATUSES];
export function statuses(): string[] {
  return statusList;
}
export function setStatusList(raw: string | null): void {
  try {
    const v = JSON.parse(raw || "null");
    statusList = Array.isArray(v) && v.length && v.every((x) => typeof x === "string" && x.trim()) ? v.map((x: string) => x.trim()) : [...DEFAULT_STATUSES];
  } catch {
    statusList = [...DEFAULT_STATUSES];
  }
}
/** 처음 단계 이름(DEFAULT_STATUSES) → 지금 칸 이름 (12-22 숨형: 진행 상태 = 대시보드에 보이는 보드 칸).
 *  칸 이름을 바꿔도 Smemo 가져오기의 칸 배정 같은 규칙이 따라가도록 설정 status_canon에 둠 */
let canon: Record<string, string> = {};
export function setStatusCanon(raw: string | null): void {
  try {
    const v = JSON.parse(raw || "{}");
    canon = v && typeof v === "object" ? v : {};
  } catch {
    canon = {};
  }
}
export function statusCanon(): Record<string, string> {
  return canon;
}
/** 처음 단계 이름에 해당하는 지금 진행 상태 이름 (없으면 "") */
export function statusFor(stage: string): string {
  const v = canon[stage] ?? stage;
  return statusList.includes(v) ? v : "";
}
/** 기표 완료 상태인지 (맨 끝 상태, 예전 이름 "기표"도) */
export function isDone(status: string): boolean {
  return status === statusList[statusList.length - 1] || status === "기표";
}
/** 고르는 칸에 쓸 목록: 지금 값이 목록에 없으면(예전 이름·지운 상태) 맨 끝에 그대로 붙임 */
export function statusOptions(current: string): string[] {
  return current && !statusList.includes(current) ? [...statusList, current] : statusList;
}
/** 상태 표시 색: 목록 순서대로 연한 파랑 → 초록(맨 끝), 목록에 없으면 회색 */
export function statusColor(s: string): string {
  const i = statusList.indexOf(s);
  if (i < 0) return "background:#eceef2;color:#3a4352";
  if (i === statusList.length - 1) return "background:#ddf5e5;color:#14532d";
  const hue = 230 - Math.round((i / Math.max(1, statusList.length - 2)) * 200);
  return `background:hsl(${hue} 80% 93%);color:hsl(${hue} 60% 28%)`;
}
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
  /** 1 = 고객번호 붙은 폴더를 쓰는 고객, 0 = 그전부터 있던 고객 */
  folder_num: number;
  /** 폴더를 마지막으로 정리한 자리 work/done/stop */
  folder_at: string;
  report_text: string;
  /** 메모 밖 특이사항 */
  remark: string;
  existing_loans: string;
  recent_trade: string;
  tag: string;
  /** 고객 화면에서 직접 고친 칸 이름 목록(JSON). 이 칸은 메모를 다시 읽어도 바뀌지 않음 */
  manual: string;
  /** 직접 적은 기표일 (비어 있으면 메모에서 읽은 날) */
  funded_at: string;
  /** 직접 적은 진행금액, 만원 (비어 있으면 메모의 한도) */
  deal_amt: string;
  /** 직접 적은 담보제공자 주민번호·연락처·통신사·점수 (비어 있으면 메모에서 읽은 값) */
  provider_rrn: string;
  provider_phone: string;
  provider_carrier: string;
  provider_nice: string;
  provider_kcb: string;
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
  /** 'note' = 메모에서 읽어 자동으로 넣은 줄 */
  src?: string;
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

/** 직접 고친 칸 이름들 */
export function manualKeys(c: Pick<Customer, "manual"> | null | undefined): Set<string> {
  try {
    const v = JSON.parse(c?.manual || "[]");
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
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
