export const STATUSES = ["상담", "서류준비중", "접수", "심사승인", "기표", "부결", "보류"] as const;
export const RELATIONS = ["", "거래처", "자건", "반자건"] as const;
export const CHECK_ITEMS = [
  "대지권",
  "전입세대원",
  "건강보험",
  "국민연금",
  "국세",
  "지방세",
  "사업자·업종",
  "주택소유수",
  "대출·연체",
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
  created_at: string;
  updated_at: string;
}

/** 체크리스트 한 칸: 완료 여부 + 짧은 메모 */
export type Checklist = Record<string, { done: boolean; note: string }>;

export function customerNo(id: number): string {
  return String(id).padStart(4, "0");
}
