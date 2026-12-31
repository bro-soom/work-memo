/* BNK 조견: 신용점수 → 등급, 등급·LTV → 금리 (12-31 숨형)
 * - NICE·KCB 중 높은 등급으로 인정. 조견표의 "구간"을 여기서는 등급이라고 부름
 * - 기준 점수·금리는 저장소(공개)에 넣지 않고 숨형 PC의 조견표 엑셀에서 읽음. 달마다 읽은 표를 설정에 남겨 두고, 기표하는 달의 표를 씀
 * - 메모에서 나갈 때·Ctrl+S 때, 이번에 새로 쓰거나 고친 점수·한도 줄만 고침 (옛 메모를 열어 보기만 해서는 바뀌지 않음) */
import { invoke } from "@tauri-apps/api/core";
import { getCustomer, getSetting, setSetting } from "./db";
import { DIRECT_LENDER, loadAliases, normLender } from "./lender";
import type { AliasMap } from "./lender";
import { parseNote } from "./parse";
import type { Parsed } from "./parse";
import { parseSchedule } from "./schedule";
import { stepDate } from "./smemo";
import { isDone, today } from "./types";

export interface BnkTable {
  /** 적용 달 "2027-01" */
  month: string;
  /** LTV 칸 (74, 78 …) */
  ltv: number[];
  /** 1등급부터. rate = LTV 칸 순서대로 (0.074 꼴) */
  grades: { grade: number; nice: number; kcb: number; rate: number[] }[];
}

export const RATE_FILE = "bnk_rate_file";
const TABLES = "bnk_rate_tables";
const KEEP_MONTHS = 6;

/** 등급: 두 점수 중 높은 등급. 7등급 기준에도 못 미치면 0 */
export function gradeOf(t: BnkTable, nice: number, kcb: number): number {
  return t.grades.find((g) => nice >= g.nice || kcb >= g.kcb)?.grade ?? 0;
}

/** 금리 (0.0837 꼴). LTV는 "82%이하"처럼 그 LTV가 들어가는 가장 낮은 칸. 표에 없으면 0 */
export function rateOf(t: BnkTable, grade: number, ltv: number): number {
  const col = t.ltv.filter((x) => x >= ltv).sort((a, b) => a - b)[0];
  const rates = new Set(t.grades.find((g) => g.grade === grade)?.rate.filter((_, i) => t.ltv[i] === col));
  // 같은 LTV 칸이 둘(1·2급지)이고 금리가 다르면 메모만으로는 모름
  return ltv > 0 && rates.size === 1 ? [...rates][0] : 0;
}

/** 0.0837 → "8.37%", 0.074 → "7.4%" */
export const rateText = (r: number) => `${Number((r * 100).toFixed(3))}%`;

/** 이 메모에 쓸 표. 기표일이 있으면 그달, 없으면 가장 새 표. 이미 기표했거나 그달 표가 없으면 null */
export function tableFor(tables: BnkTable[], body: string, now: string): BnkTable | null {
  const last = [...tables].sort((a, b) => (a.month < b.month ? 1 : -1))[0];
  if (!last) return null;
  const day = [...parseSchedule(body).filter((e) => e.kind === "기표").map((e) => e.date), ...parseNote(body).history.map((h) => stepDate(h, "기표"))].filter(Boolean).sort().pop();
  if (!day) return last;
  if (day < now) return null;
  const month = day.slice(0, 7);
  return month >= last.month ? last : tables.find((t) => t.month === month) ?? null;
}

const SCORE = /(?<![A-Za-z])[NnKk]\s?\d{3,4}(?!\d)/g;
const GRADE = /\d{1,2}\s?등급|등급\s?미달/;

/** 점수 줄에 등급 넣기·고치기 */
function putGrade(line: string, grade: number): string {
  const m = [...line.matchAll(SCORE)].pop();
  if (!m) return line;
  const at = (m.index ?? 0) + m[0].length;
  const tail = line.slice(at);
  const word = grade ? `${grade}등급` : "등급 미달";
  if (/^\s*\/?\s*(?:\d{1,2}\s?등급|등급\s?미달)/.test(tail)) return line.slice(0, at) + tail.replace(GRADE, word);
  // "나이스 미달", "> 2등급으로 변동"처럼 직접 적은 말이 있으면 그대로 둠
  return /등급|미달/.test(tail) ? line : `${line.slice(0, at)} ${word}${tail}`;
}

/** 한도 줄의 금리 넣기·고치기 */
function putRate(line: string, rate: string): string {
  // "8.19~9.22%"처럼 범위로 쓴 줄, "5등급 10.44% / 4등급 8.44%"처럼 등급을 여럿 쓴 줄은 그대로
  if (/\d\s*%?\s*~\s*\d/.test(line) || (line.match(/등급/g) ?? []).length > 1) return line;
  // "8.19% (4.71%)"의 괄호 속(가산금리 등)은 금리로 보지 않음
  const pcts = [...line.matchAll(/[\d.]+\s*%(?![^()]*\))/g)];
  if (pcts.length > 1) {
    const m = pcts[pcts.length - 1];
    const v = parseFloat(m[0]);
    if (v < 3 || v > 20 || Math.abs(v - parseFloat(rate)) < 0.0001) return line;
    return line.slice(0, m.index) + rate + line.slice((m.index ?? 0) + m[0].length);
  }
  // 금리가 없는 줄: 금액이나 가용 금액으로 끝날 때만 뒤에 붙임
  return /\d[\d,]*\s*\/?\s*$/.test(line) ? `${line.replace(/\s*\/?\s*$/, "")} / ${rate}` : line;
}

const scoreLine = (p: Parsed, lines: string[]) => (p.nice && p.kcb ? lines.findIndex((l) => [...l.matchAll(SCORE)].length > 1 && l.includes(p.nice) && l.includes(p.kcb)) : -1);

/** 메모 글을 조견에 맞춰 고친 새 글. prev = 지난번에 맞춘 글(처음 열었을 때의 글). funded = 이미 기표한 고객 */
export function fixBnk(body: string, prev: string, tables: BnkTable[], aliases: AliasMap, funded: boolean, now = today()): string {
  const latest = tableFor(tables, "", now);
  if (body === prev || !latest) return body;
  const table = funded ? null : tableFor(tables, body, now);
  const old = parseNote(prev);
  let p = parseNote(body);
  const lines = body.split("\n");

  const at = scoreLine(p, lines);
  const moved = p.nice !== old.nice || p.kcb !== old.kcb;
  if (at >= 0 && (moved || (!p.grade && !old.grade && !prev.split("\n").includes(lines[at])))) {
    lines[at] = putGrade(lines[at], gradeOf(table ?? latest, Number(p.nice), Number(p.kcb)));
    p = parseNote(lines.join("\n"));
  }
  if (!table) return lines.join("\n");

  const own = parseInt(p.grade) || (at >= 0 && !/미달/.test(lines[at]) ? gradeOf(table, Number(p.nice), Number(p.kcb)) : 0);
  const all = moved || p.grade !== old.grade;
  const mine = (x: Parsed) => x.quotes.filter((q) => q.line !== undefined && q.ltv && q.limit_amt && normLender(q.lender, aliases) === DIRECT_LENDER);
  // 금액만 고쳤거나 금리만 직접 고친 줄은 그대로 둠
  const had = new Set(mine(old).filter((q) => q.rate).map((q) => q.rank + q.ltv));
  for (const q of mine(p)) {
    if (!all && had.has(q.rank + q.ltv)) continue;
    const line = lines[q.line!];
    const grade = Number(line.match(/(\d)\s?등급/)?.[1]) || own; // "82% 5,000 / 5등급 8.89%"처럼 줄에 등급을 쓰면 그 등급
    const rate = rateOf(table, grade, parseFloat(q.ltv));
    if (rate) lines[q.line!] = putRate(line, rateText(rate));
  }
  return lines.join("\n");
}

async function savedTables(): Promise<BnkTable[]> {
  try {
    const v = JSON.parse((await getSetting(TABLES)) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

const readFile = async (path: string) => new Uint8Array(await invoke<ArrayBuffer>("review_read", { path }));

/** 조견표 자리: 설정에서 고른 파일, 없으면 심사의뢰서 양식에 연결된 파일 */
async function rateFiles(): Promise<string[]> {
  const own = (await getSetting(RATE_FILE)) ?? "";
  if (own) return [own];
  const form = (await getSetting("review_form")) ?? "";
  if (!form) return [];
  return (await import("./review-xlsx")).openForm(await readFile(form), form).linked;
}

/** 엑셀을 읽어 그달 표로 남김. 못 읽으면 오류 */
export async function readTable(path: string): Promise<BnkTable> {
  const t = (await import("./review-xlsx")).readBnkTable(await readFile(path));
  const old = await savedTables();
  const next = [t, ...old.filter((x) => x.month !== t.month)].sort((a, b) => (a.month < b.month ? 1 : -1)).slice(0, KEEP_MONTHS);
  if (JSON.stringify(next) !== JSON.stringify(old)) await setSetting(TABLES, JSON.stringify(next));
  return t;
}

/** 지금 조견표와 남겨 둔 지난 달 표. error = 엑셀을 못 읽은 까닭 */
export async function loadTables(): Promise<{ tables: BnkTable[]; error: string }> {
  let error = "설정 → 고객 서류에서 BNK 조견표를 골라 주세요";
  try {
    for (const f of await rateFiles()) {
      try {
        await readTable(f);
        error = "";
        break;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  return { tables: await savedTables(), error };
}

/** 켠 뒤와 몇 시간마다: 조견표가 새 달로 바뀌었으면 읽어 두고 그 달("2027-02")을 돌려줌. 그대로면 "" */
export async function checkNewMonth(): Promise<string> {
  const newest = (l: BnkTable[]) => l.map((t) => t.month).sort().pop() ?? "";
  const before = newest(await savedTables());
  const after = newest((await loadTables()).tables);
  return after > before ? after : "";
}

/** 지금 쓰는 조견의 달 "2027-01" (아직 못 읽었으면 "") */
export async function currentMonth(): Promise<string> {
  return (await savedTables()).map((t) => t.month).sort().pop() ?? "";
}

/** 점수나 한도 줄이 바뀌었는지 (안 바뀌었으면 엑셀을 읽지 않음) */
function touched(body: string, prev: string): boolean {
  if (body === prev) return false;
  const had = new Set(prev.split("\n"));
  return body.split("\n").some((l) => !had.has(l) && (/[NnKk]\s?\d{3}/.test(l) || /순위.*\d\s*%/.test(l)));
}

/** 메모 창에서 부르는 것. 고칠 것이 없으면 body는 null */
export async function withBnkRate(body: string, prev: string, customerId: number | null): Promise<{ body: string | null; error: string }> {
  if (!touched(body, prev)) return { body: null, error: "" };
  const { tables, error } = await loadTables();
  if (!tables.length) return { body: null, error };
  const c = customerId ? await getCustomer(customerId) : null;
  const nb = fixBnk(body, prev, tables, await loadAliases(), !!c && isDone(c.status));
  return { body: nb === body ? null : nb, error: "" };
}
