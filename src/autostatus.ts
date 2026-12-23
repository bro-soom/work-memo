/* 상태 없음 고객 자동 정리 (숨형 12-23): 보드 칸에 넣은 적 없고 상태도 정하지 않은 고객을 가장 새 메모의 글로 나눔.
 * - 기표한 건 → 맨 끝 상태(기표 완료)
 * - 자서까지만 적은 건 → 자서예정 (오래된 건도, 12-23 숨형)
 * - 부결·취소·진행불가·보류·다른 곳으로 간 건, 석 달 넘게 움직임이 없는 건 → "보류 및 취소" 칸
 * - 최근 석 달 안에 움직였고 끝났다는 말이 없는 건은 짐작하지 않고 상태 없음에 남김
 * 보드 칸에 넣었거나 상태를 정한 고객은 건드리지 않음. 바로 전 정리는 되돌릴 수 있음 */
import { getDb, getSetting, setSetting } from "./db";
import { customerBoards, listBoards } from "./notes-db";
import { parseNote } from "./parse";
import { pyoDate, stepsOf } from "./smemo";
import type { Step } from "./smemo";
import { addMonths } from "./schedule";
import { statuses, statusFor, today } from "./types";

const db = () => getDb();

/** 이 건이 끝났다는 말 */
const ENDED =
  /부결|거절|취소|ㅂㅇㅂㅇ|도망|컷오프|컷\s*$|보류|포기|철회|무산|바이바이|나가리|진행\s*(?:x|안\s*함|못)|불가|초과|과다|미달|타사|(?:으)?로\s*(?:감|도망|이탈)/i;
/** 날짜로 시작하지 않아 이력으로 못 읽은 줄의 기표: "* 26.03.02 접수 > 10 자서 > 15 기표", 이력을 다음 줄에 이어 쓴 "> 15일(월) 기표" */
const DONE_LINE = /\d\s*일?\s*(?:\(\s*[월화수목금토일]\s*\)|[월화수목금토일](?:요일)?(?=\s))?\s*기표(?!\s*(?:금액|가능|예정|필요|필수|희망|당시|전|시))/;
/** 진행 단계를 적은 줄이거나 날짜와 기표만 적은 줄 */
const STEP_LINE = /접수|심사|승인|자서|신조|재인증|^[>\s]*\d[\d.\/\s]*일?\s*(?:\([월화수목금토일]\))?\s*기표/;
/** 기존 대출을 적은 줄("OK 5,000 (24.03.02 기표)")의 기표일은 이 건의 기표가 아님 */
const LOAN_LINE = /\d,\d{3}|원금|잔액|현재/;

/** 이력을 이어 쓴 줄: 날짜나 > 로 시작하거나 "접수 > 자서"처럼 단계를 이은 줄 ("자서 후 기표 2주 소요" 같은 안내 글은 아님) */
const FLOW_LINE = /^[>*\s]*\d|^\s*>|접수.*>/;
/** 자서 단계. "자서서류 보완", "자서 무산"은 아님 */
const SIGN = /자서(?!\s*(?:서류|필수|가능|무산|취소|못|안\s|전))/;
const signOnly = (steps: Step[]) => steps.some((s) => SIGN.test(s.word)) && !ENDED.test(steps[steps.length - 1].word);

export type Verdict = { kind: "done"; date: string } | { kind: "sign" | "ended" | "idle" | "none" };

/** 메모 글 → 어디로 정리할지. day = 메모를 마지막으로 고친 날 (YYYY-MM-DD) */
export function verdict(body: string, day: string, base = new Date(), now = today()): Verdict {
  const p = parseNote(body, base);
  const done = p.history.map(pyoDate).filter((d) => d && d <= now).sort().pop();
  if (done) return { kind: "done", date: done };
  let more: Step[] = []; // 마지막 이력 줄 아래에 이어 쓴 단계
  let from = day; // 날짜 없이 이어 쓴 줄은 위 이력 줄의 날짜부터 셈
  for (const line of body.split("\n")) {
    const m = line.match(/(?<!\d)(20\d{2}|\d{2})[.\-/]\s?(\d{1,2})[.\-/]\s?(\d{1,2})(?!\d)\.?\s*(.*)$/);
    if (LOAN_LINE.test(line) || !STEP_LINE.test(line)) continue;
    if (m) from = `${m[1].length === 2 ? "20" + m[1] : m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    // 이어 쓴 줄은 첫 단계의 날짜("> 15일 기표"의 15일)도 읽게 앞에 > 를 붙임
    const h = { date: from, text: m ? m[4] : ">" + line.replace(/^[>*\s]+/, "") };
    const d = DONE_LINE.test(line) ? pyoDate(h) : "";
    if (d && d <= now) return { kind: "done", date: d };
    const steps = stepsOf(h).filter((s) => s.word);
    more = /^\s*\d+[.\-/]\s?\d+[.\-/]\s?\d/.test(line) ? [] : FLOW_LINE.test(line) ? [...more, ...steps] : more;
    from = steps[steps.length - 1]?.date ?? from;
  }
  const hist = p.history.filter((h) => h.date && h.date <= now).sort((a, b) => a.date.localeCompare(b.date));
  const last = hist[hist.length - 1];
  const steps = [...(last ? stepsOf(last).filter((s) => s.word) : []), ...more];
  if (steps.length && signOnly(steps)) return { kind: "sign" };
  if (steps.length && ENDED.test(steps[steps.length - 1].word)) return { kind: "ended" };
  const moved = last && last.date > day ? last.date : day;
  return { kind: moved < addMonths(now, -3) ? "idle" : "none" };
}

export interface SortPlan {
  done: { id: number; date: string }[];
  sign: number[];
  ended: number[];
  idle: number[];
  left: number; // 상태 없음에 남는 고객
  stopName: string; // "보류 및 취소" 칸 이름 (없으면 "")
  signName: string; // "자서예정" 상태 이름 (없으면 "")
}

/** 끝난 건을 넣을 칸: 상태로 안 쓰는 칸 가운데 이름에 보류·취소·부결·종료가 든 것 */
async function stopBoard(): Promise<string> {
  return (await listBoards()).find((b) => b.on_dash === 0 && /보류|취소|부결|종료/.test(b.title))?.title.trim() ?? "";
}

/** onlyImported = Smemo·메모장에서 가져온 메모만 (숨형이 프로그램에서 쓴 메모는 단추를 눌렀을 때만) */
export async function planSort(onlyImported = false): Promise<SortPlan> {
  const canon = statusFor("자서예정");
  const signName = statuses().includes(canon) ? canon : (statuses().find((s) => /자서/.test(s)) ?? "");
  const plan: SortPlan = { done: [], sign: [], ended: [], idle: [], left: 0, stopName: await stopBoard(), signName };
  const rows = await db().select<{ id: number; note: number; body: string; created_at: string; updated_at: string }[]>(
    `SELECT c.id AS id, n.id AS note, n.body AS body, n.created_at AS created_at, n.updated_at AS updated_at
     FROM customers c JOIN notes n ON n.id = (SELECT MAX(id) FROM notes WHERE customer_id = c.id) WHERE c.status = $1`,
    [statuses()[0]],
  );
  const inBoard = await customerBoards();
  let mine: Set<number> | null = null;
  if (onlyImported) {
    mine = new Set();
    for (const f of await db().select<{ note_ids: string }[]>("SELECT note_ids FROM smemo_files")) for (const id of JSON.parse(f.note_ids) as number[]) mine.add(id);
  }
  for (const r of rows) {
    if (inBoard.has(r.id) || (mine && !mine.has(r.note))) continue;
    const base = r.note < 0 ? new Date(r.created_at.replace(" ", "T")) : undefined;
    const v = verdict(r.body, r.updated_at.slice(0, 10), base);
    if (v.kind === "done") plan.done.push({ id: r.id, date: v.date });
    else if (v.kind === "sign" && signName) plan.sign.push(r.id);
    else if (v.kind === "none" || !plan.stopName) plan.left++;
    else if (v.kind === "sign") plan.idle.push(r.id);
    else plan[v.kind].push(r.id);
  }
  return plan;
}

/** 정리한 고객 수를 돌려줌 */
export async function applySort(plan: SortPlan): Promise<number> {
  const stop = [...plan.ended, ...plan.idle];
  const n = stop.length + plan.sign.length + plan.done.length;
  if (!n) return 0;
  const first = statuses()[0];
  const doneName = statuses()[statuses().length - 1];
  // 먼저 적어 두어 도중에 멈춰도 되돌릴 수 있게
  await setSetting("auto_sort_last", JSON.stringify({ stop, stopName: plan.stopName, sign: plan.sign, signName: plan.signName, done: plan.done.map((d) => d.id), doneName }));
  // 번호는 DB에서 읽은 숫자라 그대로 넣음 (한 번에 500명씩)
  for (const [ids, name] of [[stop, plan.stopName], [plan.sign, plan.signName]] as const)
    for (let i = 0; i < ids.length; i += 500)
      await db().execute(`UPDATE customers SET status = $1 WHERE status = $2 AND id IN (${ids.slice(i, i + 500).join(",")})`, [name, first]);
  for (const d of plan.done)
    await db().execute("UPDATE customers SET status = $1, changed_at = $2 WHERE id = $3 AND status = $4", [doneName, d.date, d.id, first]);
  return n;
}

/** 가져오기 뒤에 바로 정리. 알림에 붙일 글을 돌려줌 */
export async function sortImported(): Promise<string> {
  const plan = await planSort(true);
  const n = await applySort(plan);
  return n ? ` · 자동 정리: 기표 완료 ${plan.done.length}명${plan.sign.length ? `, ${plan.signName} ${plan.sign.length}명` : ""}${plan.stopName ? `, ${plan.stopName} ${plan.ended.length + plan.idle.length}명` : ""}` : "";
}

export async function lastSortCount(): Promise<number> {
  const v = JSON.parse((await getSetting("auto_sort_last")) || "null") as { stop: number[]; sign: number[]; done: number[] } | null;
  return v ? v.stop.length + v.sign.length + v.done.length : 0;
}

/** 바로 전 정리를 되돌림 (그 뒤에 숨형이 상태를 바꾼 고객은 그대로) */
export async function undoSort(): Promise<number> {
  const v = JSON.parse((await getSetting("auto_sort_last")) || "null") as { stop: number[]; stopName: string; sign: number[]; signName: string; done: number[]; doneName: string } | null;
  if (!v) return 0;
  let n = 0;
  const back = async (ids: number[], from: string, more: string) => {
    for (let i = 0; i < ids.length; i += 500)
      n += (await db().execute(`UPDATE customers SET status = $1${more} WHERE status = $2 AND id IN (${ids.slice(i, i + 500).join(",")})`, [statuses()[0], from])).rowsAffected;
  };
  await back(v.stop, v.stopName, "");
  await back(v.sign, v.signName, "");
  await back(v.done, v.doneName, ", changed_at = ''");
  await setSetting("auto_sort_last", "");
  return n;
}
