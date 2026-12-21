/* Smemo 가져오기 (숨형 12-21): D:\SMemo 메모를 스티커 메모로 옮김. Smemo 원본은 읽기만 함.
 * - 한 Smemo 메모에 ㅡㅡㅡ 아래로 쌓인 지난 건(1차·2차…)은 건마다 스티커 메모 1개로 나눔 (한 고객에 메모 여러 개)
 * - 옛 건부터 만들어 가장 새 건이 마지막(번호가 가장 큼) → 고객 정보는 가장 새 건 기준
 * - 색: 진행 금융사가 BNK(직접)면 노랑, 중개면 보라 (자건 빨강은 숨형이 직접)
 * - 다시 가져오면 바뀌지 않은 메모는 건너뛰고, Smemo에서 고친 메모만 고침 (프로그램에서 고친 메모는 건드리지 않음) */
import { invoke } from "@tauri-apps/api/core";
import { getDb, getSetting, setSetting } from "./db";
import { getNote, createNote, updateNote, syncNote } from "./notes-db";
import { trashNote } from "./trash";
import { parseNote } from "./parse";
import { loadAliases, pickLender, dealKind } from "./lender";
import type { AliasMap } from "./lender";
import { statuses } from "./types";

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
interface Tracked {
  file: string;
  hash: string;
  note_ids: string;
  imported_at: string;
}

const db = () => getDb();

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
function hashOf(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0") + "_" + s.length;
}

const pad = (n: number) => String(n).padStart(2, "0");
function localTime(d: Date): string {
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

function colorOfRound(body: string, aliases: AliasMap): string {
  const p = parseNote(body);
  return dealKind(pickLender(p, aliases), aliases) === "중개" ? "purple" : "yellow";
}

/** 이력 한 줄에서 기표한 날: "26.11.10 접수> 14(금) 자서 > 18(화) 기표" → 2026-11-18.
 *  기표 앞 날짜가 일(日)만 있으면 이력 날짜의 달, 그 날보다 앞이면 다음 달. 날짜가 없으면 이력 날짜 */
export function pyoDate(h: { date: string; text: string }): string {
  if (!h.date || !/기표/.test(h.text)) return "";
  const m = h.text.match(/(?:(\d{1,2})\/)?(\d{1,2})\s*일?\s*(?:\(\s*[월화수목금토일]\s*\))?\s*기표/);
  if (!m) return h.date;
  const [y, mo, d] = h.date.split("-").map(Number);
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
  if (dt.getDate() !== day) return h.date;
  return `${year}-${pad(month)}-${pad(day)}`;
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
  items: Item[];
}
interface Item {
  file: string;
  mtime: number;
  text: string;
  hash: string;
  rounds: string[];
  prev: Tracked | null;
}

export async function scanSmemo(dir: string): Promise<Plan> {
  const scan = await invoke<SmemoScan>("smemo_scan", { dir });
  const listed = scan.listed ? new Set(scan.listed.map((s) => s.replace(/\.stf$/i, ""))) : null;
  const tracked = new Map((await db().select<Tracked[]>("SELECT * FROM smemo_files")).map((t) => [t.file, t]));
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
    items: [],
  };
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
    plan.items.push({ file: f.name, mtime: f.mtime, text, hash, rounds, prev });
  }
  return plan;
}

const idsOf = (t: Tracked): number[] => {
  try {
    const v = JSON.parse(t.note_ids);
    return Array.isArray(v) ? v.map(Number) : [];
  } catch {
    return [];
  }
};

/** 가져온 뒤 프로그램에서 고친 메모가 있는지 */
async function editedHere(t: Tracked): Promise<boolean> {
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
    } else {
      for (const id of alive) await trashNote(id);
      ids = [];
      for (const body of want) ids.push(await createNote({ body, color: colorOfRound(body, aliases) }));
      notes += ids.length;
    }
    // 가장 새 건부터 고객 연결 → 지난 건은 같은 고객에 붙임 (지난 건엔 전화가 없을 수 있음)
    const newest = ids[ids.length - 1];
    const { customer } = await syncNote(newest, aliases);
    for (const id of ids.slice(0, -1)) {
      if (customer) await updateNote(id, { customer_id: customer.id });
      await syncNote(id, aliases);
    }
    // 기표까지 끝난 건이면 고객 상태 = 기표완료 (기표한 날)
    if (customer) {
      const p = parseNote(want[want.length - 1]);
      const pyo = p.history.map(pyoDate).filter(Boolean).sort().pop();
      if (pyo && customer.status !== last) await db().execute("UPDATE customers SET status = $1, changed_at = $2 WHERE id = $3", [last, pyo, customer.id]);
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
  const rows = await db().select<Tracked[]>("SELECT * FROM smemo_files");
  return { files: rows.length, notes: rows.reduce((s, r) => s + idsOf(r).length, 0), last: (await getSetting("smemo_last")) || "" };
}

/** Smemo에서 가져온 스티커 메모와, 가져오면서 새로 생긴 고객(다른 메모가 없는 경우)을 모두 지움.
 *  돌려주는 값: 지운 메모 번호 (열린 창 닫기용) */
export async function undoSmemo(): Promise<{ notes: number[]; customers: number }> {
  const rows = await db().select<Tracked[]>("SELECT * FROM smemo_files");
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
  await db().execute("DELETE FROM smemo_files");
  await setSetting("smemo_customers", "[]");
  return { notes: ids, customers };
}
