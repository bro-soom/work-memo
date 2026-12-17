import type { Customer } from "./types";
import type { Rule } from "./db";

/** 내 메모 상태(자세히): 세부 상태가 있으면 그것, 없으면 진행 상태 */
export function myStatus(c: Customer): string {
  return c.sub_status.trim() || c.status;
}

/** 거래처 보고 문구(간단히): 직접 고친 문구 > 변환 규칙 > 내 메모 상태 */
export function reportStatus(c: Customer, rules: Rule[]): string {
  if (c.report_text.trim()) return c.report_text.trim();
  return autoReport(c, rules);
}

export function autoReport(c: Customer, rules: Rule[]): string {
  const mine = myStatus(c);
  const hit = rules.find((r) => r.abbr === mine);
  return hit ? hit.report : mine;
}

/** 래퍼별로 묶기 */
export function groupByWrapper(list: Customer[]): [string, Customer[]][] {
  const m = new Map<string, Customer[]>();
  for (const c of list) {
    const k = c.wrapper.trim() || "(래퍼 없음)";
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(c);
  }
  return [...m.entries()];
}

/** 래퍼에게 보낼 카톡 문구 */
export function kakaoText(list: Customer[], rules: Rule[]): string {
  return `BNK>\n\n${list.map((c) => `${c.name} - ${reportStatus(c, rules)}`).join("\n")}\n\n이상입니다.`;
}

/** 내 메모용 전체 요약: "고객명 - 상태 / 래퍼" */
export function summaryText(list: Customer[]): string {
  return list.map((c) => `${c.name} - ${myStatus(c)} / ${c.wrapper.trim() || "-"}`).join("\n");
}
