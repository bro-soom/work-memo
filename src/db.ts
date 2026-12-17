import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import type { Customer } from "./types";
import { customerNo } from "./types";
import { FAKE_CUSTOMERS } from "./seed";

let db: Database;

export async function openDb(): Promise<void> {
  db = await Database.load("sqlite:work-memo.db");
  const rows = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM customers");
  const seeded = await getSetting("seeded");
  if (rows[0].n === 0 && !seeded) {
    for (const c of FAKE_CUSTOMERS) await insertCustomer(c);
    await setSetting("seeded", "1");
  }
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

export async function baseDir(): Promise<string> {
  return (await getSetting("base_dir")) ?? (await invoke<string>("default_base_dir"));
}

/** 검색어: 이름·담보제공자·전화(숫자만 비교)·주소·거래처·래퍼·소개자·세부상태·메모·고객번호 어디서나.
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
        ` OR partner LIKE ${t} OR wrapper LIKE ${t} OR referrer LIKE ${t} OR sub_status LIKE ${t} OR lender LIKE ${t}` +
        ` OR memo LIKE ${t} OR printf('%04d', id) LIKE ${t}${phoneCond})`,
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

export async function deleteCustomer(id: number): Promise<void> {
  await db.execute("DELETE FROM customers WHERE id = $1", [id]);
}

/** 고객 폴더를 (없으면 만들고) 탐색기로 엽니다. 처음 열 때 경로를 고객 정보에 저장합니다. */
export async function openCustomerFolder(c: Customer): Promise<string> {
  let path = c.folder_path;
  if (!path) {
    path = await invoke<string>("ensure_customer_folder", {
      base: await baseDir(),
      name: c.name || "이름없음",
      number: customerNo(c.id),
    });
    await updateCustomer(c.id, { folder_path: path });
  }
  await invoke("open_folder", { path });
  return path;
}

export async function statusCounts(): Promise<Record<string, number>> {
  const r = await db.select<{ status: string; n: number }[]>(
    "SELECT status, COUNT(*) AS n FROM customers GROUP BY status",
  );
  return Object.fromEntries(r.map((x) => [x.status, x.n]));
}

/* ---------- 줄임말 → 거래처 보고 문구 변환 규칙 ---------- */

export interface Rule {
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

/** 아침 보고 대상: 직접 진행하는 BNK 고객 중 아직 끝나지 않은 사람 */
export async function reportCustomers(): Promise<Customer[]> {
  return db.select<Customer[]>(
    "SELECT * FROM customers WHERE lender = 'BNK' AND status IN ('서류준비중','접수','심사승인','기표') ORDER BY wrapper, name",
  );
}
