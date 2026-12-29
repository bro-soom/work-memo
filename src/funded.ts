/* 기표일 읽기: 대시보드·고객 목록·진행 보드가 같은 기준으로 */
import { cachedSelect } from "./db";
import { isDone } from "./types";
import type { Customer } from "./types";
import { baseOf, parseSchedule } from "./schedule";
import { pyoDate } from "./smemo";

/** 고객별 기표일: 직접 적은 날 → 접수 이력 '기표' 단계의 날짜.
 *  "26.12.02 접수> … > 18(금) 기표"는 줄 맨 앞 접수일이 아니라 기표 단계의 날짜(12-18)가 기표일 */
export type FundedRow = { customer_id: number; date: string; text: string };
export const fundedRows = () =>
  cachedSelect<FundedRow>(
    "SELECT customer_id, date, text FROM history WHERE text LIKE '%기표%' AND text NOT LIKE '%예정%' AND text NOT LIKE '아침 보고%' AND text NOT LIKE '중개 보고%' AND text NOT LIKE '사후관리%'",
  );
export function fundedDates(list: Customer[], rows: FundedRow[]): Map<number, string> {
  const m = new Map<number, string>();
  for (const r of rows) {
    const d = pyoDate(r);
    if (d && d > (m.get(r.customer_id) ?? "")) m.set(r.customer_id, d);
  }
  for (const c of list) if (c.funded_at) m.set(c.id, c.funded_at);
  return m;
}
/** 기표일 하나. 이력에 없으면 내 메모 상태의 "18(금) 기표"에서 */
export const fundedOf = (c: Customer, dates: Map<number, string>): string =>
  dates.get(c.id) || parseSchedule(c.sub_status || "", baseOf(c.changed_at || c.updated_at)).find((e) => e.kind === "기표")?.date || "";
/** 화면에 보일 기표일. 기표 완료인데 메모에 날짜가 없으면 완료로 바뀐 날 */
export const fundedShown = (c: Customer, dates: Map<number, string>): string =>
  fundedOf(c, dates) || (isDone(c.status) ? (c.changed_at || "").slice(0, 10) : "");
/** 기표 완료 칸에서 달을 나누는 날: 기표일, 없으면 마지막으로 바뀐 날 */
export const fundedDay = (c: Customer, dates: Map<number, string>): string => fundedOf(c, dates) || (c.changed_at || c.updated_at || "").slice(0, 10);
