import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Customer, Quote, HistoryItem } from "./types";
import { setStatusList, setStatusCanon } from "./types";
import { FAKE_CUSTOMERS } from "./seed";

let db: Database;

const ALL_CUSTOMERS = "SELECT * FROM customers ORDER BY id";

/* 큰 자료 읽기 저장해 두기 (12-28 숨형: 대시보드·고객 목록 탭이 느림)
 * 탭을 옮길 때마다 고객 전체·메모 전체를 다시 읽던 것을, 바뀐 것이 없으면 저장해 둔 것을 씀.
 * 이 창에서 무엇이든 쓰거나(execute) 다른 창이 바꿨다고 알리면(markChanged) 모두 버림 */
const readCache = new Map<string, Promise<unknown[]>>();
/** 바뀐 것이 있음: 저장해 둔 읽기를 모두 버림 */
export function markChanged(): void {
  readCache.clear();
}
/** 같은 글의 읽기는 바뀐 것이 없으면 저장해 둔 것으로. 받은 줄은 복사본이라 고쳐도 됨 */
export async function cachedSelect<T extends object>(sql: string, args: unknown[] = []): Promise<T[]> {
  const k = sql + "\u0000" + JSON.stringify(args);
  let p = readCache.get(k) as Promise<T[]> | undefined;
  if (!p) {
    p = db.select<T[]>(sql, args);
    readCache.set(k, p);
    p.catch(() => readCache.delete(k));
  }
  return (await p).map((r) => ({ ...r }));
}
let heard = false;
/** 저장해 둔 읽기를 버리지 않는 쓰기 (무엇이 바뀌는지 정확히 아는 때만) */
let rawExecute: (sql: string, args?: unknown[]) => Promise<unknown>;
/** 쓰기가 일어나면 저장해 둔 읽기를 버리게 (창마다 연결을 열 때 한 번). 다른 창의 바뀜 알림(windows.ts CHANGED)도 */
function watchWrites(d: Database): Database {
  if (!heard) {
    heard = true;
    void listen("wm-changed", () => readCache.clear()).catch(() => {});
  }
  const orig = d.execute.bind(d);
  rawExecute = orig;
  d.execute = (async (sql: string, args?: unknown[]) => {
    readCache.clear();
    try {
      return await orig(sql, args);
    } finally {
      readCache.clear();
    }
  }) as typeof d.execute;
  return d;
}

/** 다른 파일(스티커 메모)에서 같은 데이터베이스를 쓰기 위해 */
export function getDb(): Database {
  return db;
}

/** 진행 상태 목록을 설정에서 다시 읽음 (설정 화면에서 바꾼 뒤 다른 창도) */
export async function loadStatuses(): Promise<void> {
  setStatusList(await getSetting("statuses"));
  setStatusCanon(await getSetting("status_canon"));
}

/** 예전 진행 상태 이름을 새 이름으로 한 번 바꿈 (12-21 숨형: 신용조회(접수)~기표완료 7단계) */
async function migrateStatusesOnce(): Promise<void> {
  if (await getSetting("status_v2")) return;
  const map: [string, string][] = [["상담", "신용조회(접수)"], ["접수", "심사중"], ["승인", "기표예정"], ["기표", "기표완료"]];
  for (const [a, b] of map) {
    await db.execute("UPDATE customers SET status = $1 WHERE status = $2", [b, a]);
    await db.execute("UPDATE boards SET status = $1 WHERE status = $2", [b, a]);
  }
  await setSetting("status_v2", "1");
}

/** 진행 상태 이름 바꾸기: 고객·목록에 붙은 이름도 같이 */
export async function renameStatus(oldName: string, newName: string): Promise<void> {
  await db.execute("UPDATE customers SET status = $1 WHERE status = $2", [newName, oldName]);
  await db.execute("UPDATE boards SET status = $1 WHERE status = $2", [newName, oldName]);
}

/** reuse: 스티커 창용. 관리 창이 이미 열어 둔 연결(WAL)을 그대로 씀 → 창이 빨리 열림.
    연결이 없으면(관리 창보다 먼저 뜬 경우) 아래 원래 방식으로 엶 */
export async function openDb(reuse = false): Promise<void> {
  if (reuse) {
    try {
      db = watchWrites(Database.get("sqlite:work-memo.db"));
      await db.select("SELECT 1");
      await loadStatuses();
      return;
    } catch {
      /* 원래 방식으로 */
    }
  }
  db = watchWrites(await Database.load("sqlite:work-memo.db"));
  // 저장 속도: 연결을 WAL 저장 방식으로 바꿔 끼움 (fastdb.rs). 실패해도 원래 방식으로 계속
  await invoke("db_tune").catch(() => {});
  await db.execute("PRAGMA foreign_keys = ON");
  const rows = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM customers");
  const seeded = await getSetting("seeded");
  // 가짜 고객은 개발 미리보기에서만. 실제 프로그램은 빈 상태로 시작
  if (import.meta.env.DEV && rows[0].n === 0 && !seeded) {
    for (const f of FAKE_CUSTOMERS) {
      const id = await insertCustomer(f.customer);
      for (const q of f.quotes) await addQuote(id, q);
      for (const h of f.history) await addHistory(id, h.date, h.text);
    }
    await setSetting("seeded", "1");
  }
  await migrateStatusesOnce();
  await loadStatuses();
}

/** 예전 시험판이 넣어 둔 가짜 고객(메모에 "시험판 가짜 데이터")과 그 스티커 메모를 휴지통으로. 한 번만. 돌려주는 값: 옮긴 고객 수 */
export async function clearFakeOnce(): Promise<number> {
  if (import.meta.env.DEV || (await getSetting("fake_cleared"))) return 0;
  const fakes = await db.select<{ id: number }[]>("SELECT id FROM customers WHERE memo LIKE '%시험판 가짜 데이터%'");
  const { trashCustomer, trashNote } = await import("./trash");
  for (const f of fakes) {
    const notes = await db.select<{ id: number }[]>("SELECT id FROM notes WHERE customer_id = $1", [f.id]);
    for (const n of notes) await trashNote(n.id);
    await trashCustomer(f.id);
  }
  await setSetting("fake_cleared", "1");
  return fakes.length;
}

export async function getSetting(key: string): Promise<string | null> {
  const r = await db.select<{ value: string }[]>("SELECT value FROM settings WHERE key = $1", [key]);
  return r.length ? r[0].value : null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.execute(
    "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

/* ---------- 고객 ---------- */

export async function allCustomers(): Promise<Customer[]> {
  const rows = await cachedSelect<Customer>(ALL_CUSTOMERS);
  if (contacting.size) for (const c of rows) Object.assign(c, contacting.get(c.id));
  return rows;
}

/** 검색어: 이름·담보제공자·전화(숫자만 비교)·주소·거래처·래퍼·소개자·상태·메모·고객번호 어디서나.
 *  띄어쓰기로 여러 단어를 넣으면 모두 들어 있는 고객만 보여 줍니다. */
export async function listCustomers(q: string, status: string): Promise<Customer[]> {
  const where: string[] = [];
  const args: unknown[] = [];
  const words = q.trim().split(/\s+/).filter(Boolean);
  for (const w of words) {
    args.push(`%${w}%`);
    const t = `$${args.length}`;
    const digits = w.replace(/\D/g, "");
    let phoneCond = "";
    if (digits.length >= 3) {
      args.push(`%${digits}%`);
      phoneCond = ` OR REPLACE(REPLACE(phone,'-',''),' ','') LIKE $${args.length}`;
    }
    where.push(
      `(name LIKE ${t} OR provider LIKE ${t} OR phone LIKE ${t} OR addr_jibun LIKE ${t} OR addr_road LIKE ${t}` +
        ` OR partner LIKE ${t} OR relation LIKE ${t} OR wrapper LIKE ${t} OR referrer LIKE ${t} OR sub_status LIKE ${t}` +
        ` OR lender LIKE ${t} OR tag LIKE ${t} OR memo LIKE ${t} OR printf('C-%04d', id) LIKE ${t}${phoneCond})`,
    );
  }
  if (status) {
    args.push(status);
    where.push(`status = $${args.length}`);
  }
  const sql =
    "SELECT * FROM customers" +
    (where.length ? " WHERE " + where.join(" AND ") : "") +
    " ORDER BY updated_at DESC, id DESC";
  return db.select<Customer[]>(sql, args);
}

export async function getCustomer(id: number): Promise<Customer | null> {
  const r = await db.select<Customer[]>("SELECT * FROM customers WHERE id = $1", [id]);
  return r[0] ?? null;
}

export async function insertCustomer(c: Partial<Customer>): Promise<number> {
  const keys = Object.keys(c).filter((k) => k !== "id");
  const cols = keys.join(", ");
  const ph = keys.map((_, i) => `$${i + 1}`).join(", ");
  const res = await db.execute(
    keys.length ? `INSERT INTO customers (${cols}) VALUES (${ph})` : "INSERT INTO customers DEFAULT VALUES",
    keys.map((k) => (c as Record<string, unknown>)[k]),
  );
  return Number(res.lastInsertId);
}

export async function updateCustomer(id: number, patch: Partial<Customer>): Promise<void> {
  const keys = Object.keys(patch).filter((k) => k !== "id");
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 1}`).join(", ");
  await db.execute(
    `UPDATE customers SET ${sets}, updated_at = datetime('now','localtime') WHERE id = $${keys.length + 1}`,
    [...keys.map((k) => (patch as Record<string, unknown>)[k]), id],
  );
}

/** 저장 중인 "오늘 연락함": 저장이 끝나기 전에 목록을 열어도 새 날짜로 보이게 */
const contacting = new Map<number, Pick<Customer, "last_contact" | "updated_at">>();

/** 오늘 연락함: 마지막 연락일만 바뀌므로 읽어 둔 자료를 버리지 않고 그 고객 줄만 고침 (12-31 숨형: 누른 뒤 고객 목록이 느리게 열림) */
export async function markCalled(id: number, date: string): Promise<void> {
  const t = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  const patch = { last_contact: date, updated_at: `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}:${two(t.getSeconds())}` };
  contacting.set(id, patch);
  try {
    await rawExecute("UPDATE customers SET last_contact = $1, updated_at = $2 WHERE id = $3", [patch.last_contact, patch.updated_at, id]);
    for (const [k, p] of [...readCache]) {
      const sql = k.split("\u0000")[0];
      if (sql === ALL_CUSTOMERS) await p.then((rows) => Object.assign((rows as Customer[]).find((c) => c.id === id) ?? {}, patch)).catch(() => {});
      else if (/\bcustomers\b/i.test(sql)) readCache.delete(k);
    }
  } finally {
    contacting.delete(id);
  }
}

/** 고객 삭제 = 휴지통으로 (30일 안에 되살리기) */
export async function deleteCustomer(id: number): Promise<number[]> {
  const { trashCustomer } = await import("./trash");
  return trashCustomer(id);
}

/* ---------- 상품 한도 ---------- */

export async function listQuotes(customerId: number): Promise<Quote[]> {
  return db.select<Quote[]>("SELECT * FROM quotes WHERE customer_id = $1 ORDER BY id", [customerId]);
}

export async function allQuotes(): Promise<Quote[]> {
  return db.select<Quote[]>("SELECT * FROM quotes ORDER BY id");
}

export async function addQuote(customerId: number, q: Partial<Quote> = {}): Promise<number> {
  const res = await db.execute(
    "INSERT INTO quotes (customer_id, lender, rank, ltv, limit_amt, available, rate) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [customerId, q.lender ?? "", q.rank ?? "", q.ltv ?? "", q.limit_amt ?? "", q.available ?? "", q.rate ?? ""],
  );
  return Number(res.lastInsertId);
}

const QUOTE_COLS = ["lender", "rank", "ltv", "limit_amt", "available", "rate"];
export async function updateQuote(id: number, col: string, value: string): Promise<void> {
  if (!QUOTE_COLS.includes(col)) return;
  await db.execute(`UPDATE quotes SET ${col} = $1 WHERE id = $2`, [value, id]);
}

export async function deleteQuote(id: number): Promise<void> {
  await db.execute("DELETE FROM quotes WHERE id = $1", [id]);
}

/* ---------- 접수 이력 ---------- */

export async function listHistory(customerId: number): Promise<HistoryItem[]> {
  return db.select<HistoryItem[]>("SELECT * FROM history WHERE customer_id = $1 ORDER BY date DESC, id DESC", [
    customerId,
  ]);
}

export async function addHistory(customerId: number, date: string, text: string): Promise<void> {
  await db.execute("INSERT INTO history (customer_id, date, text) VALUES ($1, $2, $3)", [customerId, date, text]);
}

/** 같은 날 같은 글이 이미 있으면 다시 넣지 않음 */
export async function addHistoryOnce(customerId: number, date: string, text: string): Promise<void> {
  const r = await db.select<{ n: number }[]>(
    "SELECT COUNT(*) AS n FROM history WHERE customer_id = $1 AND date = $2 AND text = $3",
    [customerId, date, text],
  );
  if (!r[0].n) await addHistory(customerId, date, text);
}

/** 그날 남긴 같은 글 지우기 (연락함 취소) */
export async function removeHistory(customerId: number, date: string, text: string): Promise<void> {
  await db.execute("DELETE FROM history WHERE customer_id = $1 AND date = $2 AND text = $3", [customerId, date, text]);
}

/** 여러 고객에게 한 번에 "연락함" 기록 (같은 날 같은 글이 있으면 건너뜀) + 최근 연락일 */
export async function markContacted(ids: number[], date: string, text: string): Promise<void> {
  const list = ids.filter(Number.isInteger).join(",");
  if (!list) return;
  await db.execute(
    `INSERT INTO history (customer_id, date, text) SELECT id, $1, $2 FROM customers WHERE id IN (${list})
       AND NOT EXISTS (SELECT 1 FROM history h WHERE h.customer_id = customers.id AND h.date = $1 AND h.text = $2)`,
    [date, text],
  );
  await db.execute(`UPDATE customers SET last_contact = $1, updated_at = datetime('now','localtime') WHERE id IN (${list})`, [date]);
}

export async function deleteHistory(id: number): Promise<void> {
  await db.execute("DELETE FROM history WHERE id = $1", [id]);
}

/* ---------- 진행 보드 칸 이름 → 거래처 보고 문구 ---------- */

export interface Rule {
  /** 칸 이름 (= 진행 상태) */
  abbr: string;
  report: string;
}

export async function listRules(): Promise<Rule[]> {
  return db.select<Rule[]>("SELECT abbr, report FROM status_rules ORDER BY abbr");
}

export async function saveRule(abbr: string, report: string): Promise<void> {
  await db.execute(
    "INSERT INTO status_rules (abbr, report) VALUES ($1, $2) ON CONFLICT(abbr) DO UPDATE SET report = excluded.report",
    [abbr, report],
  );
}

export async function deleteRule(abbr: string): Promise<void> {
  await db.execute("DELETE FROM status_rules WHERE abbr = $1", [abbr]);
}
