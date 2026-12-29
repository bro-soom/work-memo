import type { Customer } from "./types";
import { isDone, statuses } from "./types";
import type { Rule } from "./db";
import { dealDate, directNow, isDirect, shortLender } from "./lender";
import type { DealKind } from "./lender";
import { baseOf, mdLabel, parseSchedule } from "./schedule";
import { parseNote } from "./parse";
import { stepDate } from "./smemo";

/** 보드 줄 오른쪽과 아침 보고에 보일 예정일: 자서·기표 예정 칸만. 직접 적은 기표일 → 메모의 일정 줄 → 접수 이력 순. 날짜가 여러 개면 가장 늦은 날 */
export function planDate(boardTitle: string, n: { body: string; updated_at: string }, funded: string): string {
  const kind = /자서/.test(boardTitle) ? "자서" : /기표/.test(boardTitle) && !/완료/.test(boardTitle) ? "기표" : "";
  if (!kind) return "";
  if (kind === "기표" && funded) return funded;
  const line = parseSchedule(n.body, baseOf(n.updated_at)).filter((e) => e.kind === kind).map((e) => e.date).sort().pop();
  return line || parseNote(n.body).history.map((h) => stepDate(h, kind)).filter(Boolean).sort().pop() || "";
}

/** 예정일이 오늘보다 앞이면 지난 날짜 (보드·아침 보고에서 빨갛게) */
export const isLate = (date: string, now: string) => !!date && date < now;

/** 고객 id → 예정일 (자서·기표 예정 칸의 고객만) */
export type PlanDates = Map<number, string>;

/** 진행 보드 칸 이름 → 설정에서 정한 보고 문구 (안 정했으면 칸 이름 그대로, 12-23 숨형) */
export function boardReport(status: string, rules: Rule[]): string {
  return rules.find((r) => r.abbr === status)?.report.trim() || status;
}

/** 자동 보고 문구: 칸 이름의 보고 문구 + 자서·기표 예정일. 예) "기표예정 12.24(목)" (12-23 숨형) */
export function autoReport(status: string, rules: Rule[], date = ""): string {
  return date ? `${boardReport(status, rules)} ${mdLabel(date)}` : boardReport(status, rules);
}

/** 거래처 보고 문구: 고객별로 직접 고친 문구가 있으면 그것, 없으면 자동 문구. "내 메모 상태"(직견 등 세부 상태)는 보고하지 않음 */
export function reportStatus(c: Customer, rules: Rule[], dates: PlanDates): string {
  return c.report_text.trim() || autoReport(c.status, rules, dates.get(c.id));
}

/** 아침 보고 대상: 직접 진행건(kind)이고 진행 칸에 있는 고객. 접수부터 기표 완료 앞까지 모두 (12-28 숨형).
 *  기표 완료는 일이 끝난 것이라 보고 안 함 (12-22 숨형) */
export function isReportTarget(c: Customer, kind: DealKind): boolean {
  return kind === "직접" && statuses().includes(c.status) && !isDone(c.status);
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

/** 카톡 문구 머리에 쓰는 금융사 이름 = 설정의 약자 (BNK캐피탈 → BNK) */
export const headName = (lender: string) => shortLender(lender);

/** 접수자에게 보낼 카톡 문구. 직접 담당한 금융사마다 "BNK>" 머리를 붙임 (금융사를 못 읽은 건은 지금 담당 금융사로) */
export function kakaoText(list: Customer[], rules: Rule[], dates: PlanDates): string {
  const by = new Map<string, string[]>();
  for (const c of list) {
    const k = headName(isDirect(c.lender, dealDate(c)) ? c.lender : (directNow()[0] ?? c.lender));
    by.set(k, [...(by.get(k) ?? []), `${c.name} - ${reportStatus(c, rules, dates)}`]);
  }
  return `${[...by].map(([k, l]) => `${k}>\n\n${l.join("\n")}`).join("\n\n")}\n\n이상입니다.`;
}

/** 중개 건의 카톡 문구: 금융사가 고객마다 달라 "고객명 - 상태 (금융사 약자)" */
export function brokerText(list: Customer[], rules: Rule[], dates: PlanDates): string {
  return list.map((c) => `${c.name} - ${reportStatus(c, rules, dates)}${c.lender ? ` (${headName(c.lender)})` : ""}`).join("\n");
}

/** 내 메모용 전체 요약: "고객명 - 상태 / 접수자" (접수자별 빈 줄로 구분) */
export function summaryText(groups: [string, Customer[]][], rules: Rule[], dates: PlanDates): string {
  return groups.map(([w, cs]) => cs.map((c) => `${c.name} - ${reportStatus(c, rules, dates)} / ${w}`).join("\n")).join("\n\n");
}

/** 대출 절차 순 전체 요약 (12-29 숨형): 단계마다 "[접수] 2건" 머리 아래 "고객명 / 접수자".
 *  자서·기표 예정일은 이름 뒤에, 고객별로 직접 고친 보고 문구가 있으면 그것을 붙임. 고객이 없는 단계는 뺌 */
export function stageSummaryText(list: Customer[], stages: string[], rules: Rule[], dates: PlanDates): string {
  return stages
    .map((s) => {
      // 같은 단계 안: 예정일 빠른 순(날짜 없으면 뒤), 그다음 이름순
      const cs = list
        .filter((c) => c.status === s)
        .sort((a, b) => (dates.get(a.id) || "9999").localeCompare(dates.get(b.id) || "9999") || a.name.localeCompare(b.name, "ko"));
      if (!cs.length) return "";
      const row = (c: Customer) => {
        const date = dates.get(c.id);
        const more = c.report_text.trim() ? ` - ${c.report_text.trim()}` : date ? ` ${mdLabel(date)}` : "";
        return `${c.name}${more}${c.partner.trim() ? ` / ${c.partner.trim()}` : ""}`;
      };
      return `[${boardReport(s, rules)}] ${cs.length}건\n${cs.map(row).join("\n")}`;
    })
    .filter(Boolean)
    .join("\n\n");
}
