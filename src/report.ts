import type { Customer } from "./types";
import { isDone, statuses, statusFor } from "./types";
import type { Rule } from "./db";
import { dealDate, directNow, isDirect, shortLender } from "./lender";
import type { DealKind } from "./lender";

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

/** 아침 보고 대상: 직접 진행건(kind)이고 진행 상태가 "서류준비중"부터 기표 완료 앞까지인 고객 (기표 완료는 일이 끝난 것이라 보고 안 함, 12-22 숨형).
 *  진행 상태 목록에 "서류준비중"이 없으면 맨 앞(접수) 상태만 빼고 모두 */
export function isReportTarget(c: Customer, kind: DealKind): boolean {
  const list = statuses();
  const i = list.indexOf(c.status);
  const from = Math.max(1, list.indexOf(statusFor("서류준비중")));
  return kind === "직접" && i >= from && !isDone(c.status);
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

/** 카톡 문구 머리에 쓰는 금융사 이름: BNK캐피탈 → BNK, 하나캐피탈 → 하나캐 */
export const headName = (lender: string) => shortLender(lender.trim().replace(/^([A-Za-z]+)캐피탈$/, "$1"));

/** 접수자에게 보낼 카톡 문구. 직접 담당한 금융사마다 "BNK>" 머리를 붙임 (금융사를 못 읽은 건은 지금 담당 금융사로) */
export function kakaoText(list: Customer[], rules: Rule[]): string {
  const by = new Map<string, string[]>();
  for (const c of list) {
    const k = headName(isDirect(c.lender, dealDate(c)) ? c.lender : (directNow()[0] ?? c.lender));
    by.set(k, [...(by.get(k) ?? []), `${c.name} - ${reportStatus(c, rules)}`]);
  }
  return `${[...by].map(([k, l]) => `${k}>\n\n${l.join("\n")}`).join("\n\n")}\n\n이상입니다.`;
}

/** 내 메모용 전체 요약: "고객명 - 상태 / 접수자" (접수자별 빈 줄로 구분) */
export function summaryText(groups: [string, Customer[]][]): string {
  return groups.map(([w, cs]) => cs.map((c) => `${c.name} - ${myStatus(c)} / ${w}`).join("\n")).join("\n\n");
}
