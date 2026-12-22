import type { Customer } from "./types";
import { isDone, statuses, statusFor } from "./types";
import type { Rule } from "./db";

/** 내 메모 상태(자세히): 세부 상태가 있으면 그것, 없으면 진행 상태 */
export function myStatus(c: Customer): string {
  return c.sub_status.trim() || c.status;
}

/** 줄임말 규칙을 글 안에서 모두 바꿔 줌 (예: "직견" → "서류준비중") */
export function convert(text: string, rules: Rule[]): string {
  return rules.reduce((t, r) => (r.abbr ? t.split(r.abbr).join(r.report) : t), text);
}

/** 거래처 보고 문구(간단히): 직접 고친 문구가 있으면 그것, 없으면 자동 변환 */
export function reportStatus(c: Customer, rules: Rule[]): string {
  return c.report_text.trim() || convert(myStatus(c), rules);
}

/** 아침 보고 대상: BNK 진행건(메모 색이 노랑이면 BNK, 보라·빨강이면 아님, 다른 색이면 진행 금융사로 판단)이고 진행 상태가 "서류준비중"부터 기표 완료 앞까지인 고객 (기표 완료는 일이 끝난 것이라 보고 안 함, 12-22 숨형).
 *  진행 상태 목록에 "서류준비중"이 없으면 맨 앞(접수) 상태만 빼고 모두 */
export function isReportTarget(c: Customer, colorKind?: string): boolean {
  const list = statuses();
  const i = list.indexOf(c.status);
  const from = Math.max(1, list.indexOf(statusFor("서류준비중")));
  const bnk = colorKind ? colorKind === "직접" : c.lender.trim().toUpperCase().startsWith("BNK");
  return bnk && i >= from && !isDone(c.status);
}

/** 접수자(첫 줄 괄호)별로 묶기. 아침 보고는 접수자에게 함 (12-22 숨형) */
export function groupByPartner(list: Customer[]): [string, Customer[]][] {
  const m = new Map<string, Customer[]>();
  for (const c of list) {
    const k = c.partner.trim() || "(접수자 없음)";
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(c);
  }
  return [...m.entries()];
}

/** 접수자에게 보낼 카톡 문구 */
export function kakaoText(list: Customer[], rules: Rule[]): string {
  return `BNK>\n\n${list.map((c) => `${c.name} - ${reportStatus(c, rules)}`).join("\n")}\n\n이상입니다.`;
}

/** 내 메모용 전체 요약: "고객명 - 상태 / 접수자" (접수자별 빈 줄로 구분) */
export function summaryText(groups: [string, Customer[]][]): string {
  return groups.map(([w, cs]) => cs.map((c) => `${c.name} - ${myStatus(c)} / ${w}`).join("\n")).join("\n\n");
}
