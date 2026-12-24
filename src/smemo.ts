/* Smemo 가져오기 (숨형 12-21): D:\SMemo 메모를 스티커 메모로 옮김. Smemo 원본은 읽기만 함.
 * - 한 Smemo 메모에 ㅡㅡㅡ 아래로 쌓인 지난 건(1차·2차…)은 건마다 스티커 메모 1개로 나눔 (한 고객에 메모 여러 개)
 * - 옛 건부터 만들어 가장 새 건이 마지막(번호가 가장 큼) → 고객 정보는 가장 새 건 기준
 * - 색: 진행 금융사가 직접 담당이면 직접 색(처음엔 노랑), 중개면 중개 색(보라). 자건 색은 숨형이 직접
 * - 다시 가져오면 바뀌지 않은 메모는 건너뛰고, Smemo에서 고친 메모만 고침 (프로그램에서 고친 메모는 건드리지 않음) */
import { invoke } from "@tauri-apps/api/core";
import { getDb, getSetting, setSetting } from "./db";
import { getNote, createNote, updateNote, syncNote, dashBoards } from "./notes-db";
import type { Board } from "./notes-db";
import { trashNote } from "./trash";
import { parseNote } from "./parse";
import { colorForKind, loadAliases, pickLender, dealKind } from "./lender";
import type { AliasMap } from "./lender";
import { statuses, today, statusFor, DEFAULT_STATUSES } from "./types";

export const DEFAULT_SMEMO_DIR = "D:\\SMemo";

interface SmemoFile {
  name: string;
  mtime: number;
  enc: string;
  text: string;
}
interface SmemoScan {
  files: SmemoFile[];
  listed: string[] | null;
}
export interface Tracked {
  file: string;
  hash: string;
  note_ids: string;
  imported_at: string;
}

const db = () => getDb();

/** 메모장에서 가져온 글(notepad.ts)도 같은 표에 적으므로, Smemo 것만 고름 */
const ONLY_SMEMO = "file NOT LIKE 'txt:%'";

export async function smemoDir(): Promise<string> {
  return (await getSetting("smemo_dir")) || DEFAULT_SMEMO_DIR;
}

/** 줄바꿈 통일·끝 빈칸 정리 */
export function cleanText(t: string): string {
  return t
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

const DIVIDER = /^\s*[ㅡ─━\-=_~]{5,}\s*$/;

/** 한 메모를 건(차수)으로 나눔. 돌려주는 값: [가장 새 건(맨 위), 그다음 지난 건, …]
 *  경계 = 구분선 다음(빈 줄 건너)에 머리줄 모양 줄(고객 이름 + 소유자·식별번호 등)이 올 때. 구분선 줄은 버림 */
export function splitRounds(text: string): string[] {
  const lines = text.split("\n");
  const cuts: number[] = []; // 구분선 줄 번호
  for (let i = 0; i < lines.length; i++) {
    if (!DIVIDER.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    if (j < lines.length && parseNote(lines[j]).isCustomer) cuts.push(i);
  }
  if (!cuts.length) return [text];
  const out: string[] = [];
  let start = 0;
  for (const c of cuts) {
    out.push(lines.slice(start, c).join("\n"));
    start = c + 1;
  }
  out.push(lines.slice(start).join("\n"));
  return out.map(cleanText).filter((s) => s.trim());
}

/** 바뀜 확인용 짧은 지문 (FNV-1a) */
export function hashOf(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0") + "_" + s.length;
}

const pad = (n: number) => String(n).padStart(2, "0");
export function localTime(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
/** 메모를 처음 만든 때: 파일 이름이 날짜(yyyymmdd[hhmmss])로 시작하면 그 날짜, 아니면 고친 때 */
export function createdOf(name: string, mtime: number): string {
  const m = name.match(/^(20\d{2})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?/);
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
    if (!isNaN(d.getTime()) && d.getMonth() === +m[2] - 1 && (!mtime || d.getTime() <= mtime + 86400000)) return localTime(d);
  }
  return localTime(new Date(mtime || Date.now()));
}

export function colorOfRound(body: string, aliases: AliasMap): string {
  const p = parseNote(body);
  return colorForKind(dealKind(pickLender(p, aliases), p.received_at, aliases) || "직접") || "yellow";
}

export interface Step {
  date: string; // YYYY-MM-DD
  word: string; // "접수" "자서" "기표" …
  /** 단계에 날짜가 직접 적혀 있음 (없으면 앞 단계 날짜를 따른 것) */
  dated: boolean;
}

/** 이력 한 줄을 단계로: "26.11.28 접수> 3(수) 자서 > 8(월) 기표" → 11-28 접수, 12-03 자서, 12-08 기표.
 *  일(日)만 있으면 앞 단계 날짜의 달, 그 날보다 앞이면 다음 달. 날짜 없는 단계는 앞 단계 날짜 */
export function stepsOf(h: { date: string; text: string }): Step[] {
  if (!h.date) return [];
  const out: Step[] = [];
  let [y, mo, d] = h.date.split("-").map(Number);
  h.text.split(/>+/).forEach((seg, i) => {
    seg = seg.trim();
    if (!seg) return;
    const m = i ? seg.match(/^(?:(\d{1,2})[/.])?(\d{1,2})(?!\d|\.\d|\s*%)\s*일?\s*(?:\(\s*[월화수목금토일]\s*\))?\s*(.*)$/) : null;
    if (m) {
      let month = m[1] ? +m[1] : mo;
      let year = y;
      const day = +m[2];
      if (!m[1] && day < d) month++;
      if (m[1] && month < mo) year++;
      if (month > 12) {
        month = 1;
        year++;
      }
      const dt = new Date(year, month - 1, day);
      if (dt.getDate() === day && day >= 1) [y, mo, d] = [year, month, day];
      seg = m[3].trim();
    }
    out.push({ date: `${y}-${pad(mo)}-${pad(d)}`, word: seg, dated: !i || !!m });
  });
  return out;
}

/** 기표 단계인지. "11월 내 기표필수"처럼 바라는 말은 기표가 아님 */
const isPyo = (word: string) => /기표/.test(word) && !/기표\s*(필수|희망|요청|필요|목표|원함|원하|가능|불가|전)|(내|까지|안에)\s*기표/.test(word);

/** 이력 줄 안 자서·기표 단계에 직접 적힌 날짜. 날짜 없이 "기표 예정"이라고만 쓴 단계는 "" */
export function stepDate(h: { date: string; text: string }, kind: "자서" | "기표"): string {
  return stepsOf(h).filter((s) => s.dated && (kind === "기표" ? isPyo(s.word) : /자서/.test(s.word))).map((s) => s.date).pop() ?? "";
}

/** 기표한 날 (기표 단계가 없으면 "") */
export function pyoDate(h: { date: string; text: string }): string {
  return stepsOf(h).filter((s) => isPyo(s.word)).map((s) => s.date).pop() ?? "";
}

const STOP = /부결|컷오프|취소|거절|진행불가|불가|부채과다|점수미달|보류|포기/;

/** 이번 달 진행 건이면 진행 단계(진행 상태 이름), 아니면 "".
 *  진행 건 = 이력 단계 날짜가 이번 달에 있거나 Smemo에서 이번 달에 고친 메모. 단, 마지막 단계가 부결·취소 등이면 빼고,
 *  기표가 지난 달 이전에 끝난 건도 뺌 */
export function stageOf(body: string, mtime: number, now = new Date()): string {
  const p = parseNote(body);
  if (!p.isCustomer) return "";
  const steps = p.history.flatMap(stepsOf).filter((s) => !/용도증빙|용증/.test(s.word));
  if (!steps.length) return "";
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const todayS = `${month}-${pad(now.getDate())}`;
  const mt = new Date(mtime);
  const touched = mtime > 0 && mt.getFullYear() === now.getFullYear() && mt.getMonth() === now.getMonth();
  if (!touched && !steps.some((s) => s.date.startsWith(month))) return "";
  const last = steps[steps.length - 1];
  if (STOP.test(last.word)) return "";
  const pick = (name: string) => name; // 처음 단계 이름으로 돌려줌 → 칸은 stageBoard에서
  const pyo = steps.filter((s) => isPyo(s.word)).pop();
  if (pyo) {
    if (pyo.date > todayS) return pick("기표예정");
    return pyo.date.startsWith(month) ? pick("기표완료") : "";
  }
  const jaseo = steps.filter((s) => /자서/.test(s.word)).pop();
  if (jaseo) return jaseo.date >= todayS ? pick("자서예정") : pick("기표예정");
  if (steps.some((s) => /승인/.test(s.word))) return pick("자서예정");
  if (steps.some((s) => /심사/.test(s.word))) return pick("심사중");
  return DEFAULT_STATUSES[0];
}

/** 단계(처음 단계 이름) → 넣을 진행 상태 칸. 진행 상태 = 대시보드에 보이는 칸 (12-22 숨형)
 *  기표완료 = 맨 끝 칸, 첫 단계 = 맨 앞 칸, 나머지는 그 단계였던 칸(이름이 바뀌어도 따라감) → 없으면 가까운 단계 칸(같으면 앞 단계) */
function stageBoard(dash: Board[], stage: string): Board | null {
  if (!dash.length) return null;
  const D = DEFAULT_STATUSES;
  const i = D.indexOf(stage);
  if (i < 0) return null;
  if (i === D.length - 1) return dash[dash.length - 1];
  const byName = (st: string) => {
    const name = statusFor(st);
    const norm = (t: string) => t.replace(/\s/g, "");
    const b = (name ? dash.find((x) => x.title.trim() === name) : undefined) ?? dash.find((x) => norm(x.title).includes(norm(st)));
    return b && b !== dash[dash.length - 1] ? b : null; // 기표 완료 칸엔 기표완료만
  };
  const order = D.slice(0, -1)
    .map((d, j) => ({ d, k: Math.abs(j - i) + (j > i ? 0.5 : 0) }))
    .sort((x, y) => x.k - y.k);
  for (const o of order) {
    const b = byName(o.d);
    if (b) return b;
  }
  return i === 0 ? dash[0] : null;
}

/* ---------- 읽기·미리보기 ---------- */

export interface Plan {
  dir: string;
  total: number; // 폴더 안 메모 파일
  listed: number | null; // Smemo 목록에 있는 메모 (못 읽으면 null)
  notListed: number; // 목록에 없는 파일 (Smemo에서 지운 메모) → 건너뜀
  rtf: number; // 서식 메모 (못 읽음) → 건너뜀
  empty: number; // 빈 메모 → 건너뜀
  customer: number; // 고객 메모
  other: number; // 그 밖의 메모 (개인 메모 등)
  multi: number; // 지난 건이 쌓인 메모
  rounds: number; // 만들 스티커 메모 수 (건 단위)
  fresh: number; // 처음 가져올 메모
  changed: number; // Smemo에서 고친 메모 (다시 가져옴)
  same: number; // 이미 가져왔고 그대로인 메모 (건너뜀)
  editedHere: number; // 프로그램에서 고친 메모 (건너뜀)
  toBoard: { title: string; n: number }[]; // 이번 달 진행 건 → 보드 칸별 수
  noBoard: { status: string; n: number }[]; // 이번 달 진행 건인데 맞는 칸이 없음
  items: Item[];
}
interface Item {
  file: string;
  mtime: number;
  text: string;
  hash: string;
  rounds: string[];
  prev: Tracked | null;
  board: number | null; // 넣을 보드 칸
}

export async function scanSmemo(dir: string): Promise<Plan> {
  const scan = await invoke<SmemoScan>("smemo_scan", { dir });
  const listed = scan.listed ? new Set(scan.listed.map((s) => s.replace(/\.stf$/i, ""))) : null;
  const tracked = new Map((await db().select<Tracked[]>(`SELECT * FROM smemo_files WHERE ${ONLY_SMEMO}`)).map((t) => [t.file, t]));
  const plan: Plan = {
    dir,
    total: scan.files.length,
    listed: listed ? scan.files.filter((f) => listed.has(f.name)).length : null,
    notListed: 0,
    rtf: 0,
    empty: 0,
    customer: 0,
    other: 0,
    multi: 0,
    rounds: 0,
    fresh: 0,
    changed: 0,
    same: 0,
    editedHere: 0,
    toBoard: [],
    noBoard: [],
    items: [],
  };
  const dash = await dashBoards();
  const cnt = new Map<string, number>();
  const miss = new Map<string, number>();
  // 옛 메모부터 (같은 고객이 여러 메모에 있으면 가장 최근 메모가 마지막 → 고객 정보 기준)
  const files = [...scan.files].sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
  for (const f of files) {
    if (listed && !listed.has(f.name)) {
      plan.notListed++;
      continue;
    }
    if (f.enc === "rtf") {
      plan.rtf++;
      continue;
    }
    const text = cleanText(f.text);
    if (!text.trim()) {
      plan.empty++;
      continue;
    }
    const rounds = splitRounds(text);
    if (parseNote(rounds[0]).isCustomer) plan.customer++;
    else plan.other++;
    if (rounds.length > 1) plan.multi++;
    const hash = hashOf(text);
    const prev = tracked.get(f.name) ?? null;
    if (prev && prev.hash === hash) {
      plan.same++;
      continue;
    }
    if (prev && (await editedHere(prev))) {
      plan.editedHere++;
      continue;
    }
    if (prev) plan.changed++;
    else plan.fresh++;
    plan.rounds += rounds.length;
    const stage = stageOf(rounds[0], f.mtime);
    const b = stage ? stageBoard(dash, stage) : null;
    if (b) cnt.set(b.title, (cnt.get(b.title) ?? 0) + 1);
    else if (stage) miss.set(stage, (miss.get(stage) ?? 0) + 1);
    plan.items.push({ file: f.name, mtime: f.mtime, text, hash, rounds, prev, board: b?.id ?? null });
  }
  plan.toBoard = dash.filter((b) => cnt.has(b.title)).map((b) => ({ title: b.title, n: cnt.get(b.title)! }));
  plan.noBoard = [...miss].map(([status, n]) => ({ status, n }));
  return plan;
}

export const idsOf = (t: Tracked): number[] => {
  try {
    const v = JSON.parse(t.note_ids);
    return Array.isArray(v) ? v.map(Number) : [];
  } catch {
    return [];
  }
};

/** 가져온 뒤 프로그램에서 고친 메모가 있는지 */
export async function editedHere(t: Tracked): Promise<boolean> {
  const ids = idsOf(t);
  for (const id of ids) {
    const n = await getNote(id);
    if (n && n.updated_at > t.imported_at) return true;
  }
  return false;
}

/* ---------- 가져오기 ---------- */

export interface ImportResult {
  files: number;
  notes: number;
  customers: number; // 새로 생긴 고객
}

export async function importSmemo(plan: Plan, onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const aliases = await loadAliases();
  const maxC = (await db().select<{ m: number | null }[]>("SELECT MAX(id) AS m FROM customers"))[0]?.m ?? 0;
  const last = statuses()[statuses().length - 1];
  let notes = 0;
  let i = 0;
  for (const it of plan.items) {
    onProgress?.(i++, plan.items.length);
    const created = createdOf(it.file, it.mtime);
    const updated = localTime(new Date(it.mtime || Date.now()));
    const oldIds = it.prev ? idsOf(it.prev) : [];
    const alive: number[] = [];
    for (const id of oldIds) if (await getNote(id)) alive.push(id);
    // ids: 옛 건 → 새 건 순서
    const want = [...it.rounds].reverse();
    let ids: number[];
    if (alive.length === want.length && alive.length) {
      // 같은 건 수: 글만 고침
      ids = alive;
      for (let k = 0; k < ids.length; k++) await updateNote(ids[k], { body: want[k] });
      // 아직 칸에 없는 메모만 칸에 넣음 (숨형이 옮긴 칸은 그대로)
      const top = await getNote(ids[ids.length - 1]);
      if (it.board && top && !top.board_id) {
        const mx = await db().select<{ m: number | null }[]>("SELECT MAX(board_sort) AS m FROM notes WHERE board_id = $1", [it.board]);
        await updateNote(top.id, { board_id: it.board, board_sort: (mx[0]?.m ?? 0) + 1 });
      }
    } else {
      for (const id of alive) await trashNote(id);
      ids = [];
      for (let k = 0; k < want.length; k++) {
        const newest = k === want.length - 1;
        ids.push(await createNote({ body: want[k], color: colorOfRound(want[k], aliases), board_id: newest ? it.board : null }));
      }
      notes += ids.length;
    }
    // 가장 새 건부터 고객 연결 → 지난 건은 같은 고객에 붙임 (지난 건엔 전화가 없을 수 있음)
    const newest = ids[ids.length - 1];
    const before = (await db().select<{ m: number | null }[]>("SELECT MAX(id) AS m FROM customers"))[0].m ?? 0;
    const { customer } = await syncNote(newest, aliases);
    // 가져온 고객은 옛 폴더가 따로 있을 수 있으므로 기존 고객으로 (폴더를 저절로 만들거나 옮기지 않음)
    if (customer && customer.id > before) await db().execute("UPDATE customers SET folder_num = 0 WHERE id = $1", [customer.id]);
    for (const id of ids.slice(0, -1)) {
      if (customer) await updateNote(id, { customer_id: customer.id });
      await syncNote(id, aliases);
    }
    // 기표까지 끝난 건이면 고객 상태 = 기표완료 (기표한 날)
    if (customer) {
      const p = parseNote(want[want.length - 1]);
      const pyo = p.history.map(pyoDate).filter(Boolean).sort().pop();
      if (pyo && pyo <= today()) await db().execute("UPDATE customers SET status = $1, changed_at = $2 WHERE id = $3", [last, pyo, customer.id]);
    }
    // 만든 때·고친 때 = Smemo 기준
    for (let k = 0; k < ids.length; k++) {
      // 지난 건은 그 건의 첫 이력 날짜를 만든 때로
      const first = k < ids.length - 1 ? parseNote(want[k]).history.map((h) => h.date).filter(Boolean).sort()[0] : "";
      const c = first ? first + " 00:00:00" : created;
      await db().execute("UPDATE notes SET created_at = $1, updated_at = $2 WHERE id = $3", [c, k < ids.length - 1 && first ? c : updated, ids[k]]);
    }
    if (customer) await db().execute("UPDATE customers SET updated_at = $1 WHERE id = $2", [updated, customer.id]);
    await db().execute(
      "INSERT INTO smemo_files (file, hash, note_ids, imported_at) VALUES ($1, $2, $3, datetime('now','localtime')) ON CONFLICT(file) DO UPDATE SET hash = excluded.hash, note_ids = excluded.note_ids, imported_at = excluded.imported_at",
      [it.file, it.hash, JSON.stringify(ids)],
    );
  }
  onProgress?.(plan.items.length, plan.items.length);
  const made = await db().select<{ id: number }[]>("SELECT id FROM customers WHERE id > $1", [maxC]);
  const before = JSON.parse((await getSetting("smemo_customers")) || "[]") as number[];
  await setSetting("smemo_customers", JSON.stringify([...new Set([...before, ...made.map((r) => r.id)])]));
  await setSetting("smemo_last", localTime(new Date()));
  return { files: plan.items.length, notes, customers: made.length };
}

/* ---------- 되돌리기 ---------- */

export async function importedCount(): Promise<{ files: number; notes: number; last: string }> {
  const rows = await db().select<Tracked[]>(`SELECT * FROM smemo_files WHERE ${ONLY_SMEMO}`);
  return { files: rows.length, notes: rows.reduce((s, r) => s + idsOf(r).length, 0), last: (await getSetting("smemo_last")) || "" };
}

/** Smemo에서 가져온 스티커 메모와, 가져오면서 새로 생긴 고객(다른 메모가 없는 경우)을 모두 지움.
 *  돌려주는 값: 지운 메모 번호 (열린 창 닫기용) */
export async function undoSmemo(): Promise<{ notes: number[]; customers: number }> {
  const rows = await db().select<Tracked[]>(`SELECT * FROM smemo_files WHERE ${ONLY_SMEMO}`);
  const ids = rows.flatMap(idsOf);
  for (const id of ids) await db().execute("DELETE FROM notes WHERE id = $1", [id]);
  const cids = JSON.parse((await getSetting("smemo_customers")) || "[]") as number[];
  let customers = 0;
  for (const cid of cids) {
    const left = await db().select<{ n: number }[]>("SELECT COUNT(*) AS n FROM notes WHERE customer_id = $1", [cid]);
    if (left[0].n) continue;
    await db().execute("DELETE FROM quotes WHERE customer_id = $1", [cid]);
    await db().execute("DELETE FROM history WHERE customer_id = $1", [cid]);
    const r = await db().execute("DELETE FROM customers WHERE id = $1", [cid]);
    if (r.rowsAffected) customers++;
  }
  await db().execute(`DELETE FROM smemo_files WHERE ${ONLY_SMEMO}`);
  await setSetting("smemo_customers", "[]");
  return { notes: ids, customers };
}
