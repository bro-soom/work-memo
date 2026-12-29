/* 휴지통: 지운 스티커 메모·고객을 30일 동안 보관했다가 되살리기 */
import { getDb } from "./db";

export const TRASH_DAYS = 30;

export interface TrashItem {
  id: number;
  kind: "note" | "customer";
  label: string;
  data: string;
  deleted_at: string;
}

type Row = Record<string, unknown>;
const db = () => getDb();

function firstLineOf(s: unknown): string {
  return (
    String(s ?? "")
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean) ?? ""
  );
}

async function put(kind: TrashItem["kind"], label: string, data: unknown) {
  await db().execute("INSERT INTO trash (kind, label, data) VALUES ($1, $2, $3)", [kind, label.slice(0, 120), JSON.stringify(data)]);
}

/** 스티커 메모를 휴지통으로 */
export async function trashNote(id: number): Promise<void> {
  const r = await db().select<Row[]>("SELECT * FROM notes WHERE id = $1", [id]);
  if (r[0]) await put("note", firstLineOf(r[0].body) || "(빈 메모)", { note: r[0] });
  await db().execute("DELETE FROM notes WHERE id = $1", [id]);
}

/** 고객(한도·이력·스티커 메모 포함)을 휴지통으로. 돌려주는 값: 함께 지운 스티커 메모 번호 (열린 창 닫기용)
 *  메모가 남아 있으면 보드에 그대로 보이고, 메모를 고칠 때 고객이 다시 생기므로 함께 치움 */
export async function trashCustomer(id: number): Promise<number[]> {
  const c = await db().select<Row[]>("SELECT * FROM customers WHERE id = $1", [id]);
  const notes = await db().select<Row[]>("SELECT * FROM notes WHERE customer_id = $1", [id]);
  if (c[0]) {
    const quotes = await db().select<Row[]>("SELECT * FROM quotes WHERE customer_id = $1", [id]);
    const history = await db().select<Row[]>("SELECT * FROM history WHERE customer_id = $1", [id]);
    await put("customer", String(c[0].name ?? "") || "(이름 없음)", { customer: c[0], quotes, history, notes });
  }
  await db().execute("DELETE FROM notes WHERE customer_id = $1", [id]);
  await db().execute("DELETE FROM quotes WHERE customer_id = $1", [id]);
  await db().execute("DELETE FROM history WHERE customer_id = $1", [id]);
  await db().execute("DELETE FROM customers WHERE id = $1", [id]);
  return notes.map((n) => Number(n.id));
}

export async function listTrash(): Promise<TrashItem[]> {
  return db().select<TrashItem[]>("SELECT * FROM trash ORDER BY deleted_at DESC, id DESC");
}

/** 30일 지난 것은 완전히 지움 */
export async function purgeTrash(): Promise<void> {
  await db().execute(`DELETE FROM trash WHERE deleted_at < datetime('now','localtime','-${TRASH_DAYS} days')`);
  // 지운 지 오래된 메모의 이전 내용도 함께 (되살릴 메모가 없음)
  await db().execute(`DELETE FROM note_prev WHERE saved_at < datetime('now','localtime','-${TRASH_DAYS} days') AND note_id NOT IN (SELECT id FROM notes)`);
}

export async function deleteForever(id: number): Promise<void> {
  await db().execute("DELETE FROM trash WHERE id = $1", [id]);
}

async function exists(table: string, id: unknown): Promise<boolean> {
  if (id == null) return false;
  return (await db().select<Row[]>(`SELECT 1 FROM ${table} WHERE id = $1`, [id])).length > 0;
}

/** 행 하나를 다시 넣음. 같은 번호가 이미 쓰이고 있으면 새 번호로. 돌려주는 값: 들어간 번호 */
async function insertRow(table: string, row: Row): Promise<number> {
  const r = { ...row };
  if (await exists(table, r.id)) delete r.id;
  const keys = Object.keys(r);
  const res = await db().execute(
    `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
    keys.map((k) => r[k]),
  );
  return Number(r.id ?? res.lastInsertId);
}

/** 되살리기. 돌려주는 값: 되살린 종류와 번호 */
export async function restore(id: number): Promise<{ kind: TrashItem["kind"]; id: number } | null> {
  const t = (await db().select<TrashItem[]>("SELECT * FROM trash WHERE id = $1", [id]))[0];
  if (!t) return null;
  const d = JSON.parse(t.data) as { note?: Row; customer?: Row; quotes?: Row[]; history?: Row[]; notes?: Row[] };
  let newId = 0;
  if (t.kind === "note" && d.note) {
    const n: Row = { ...d.note, is_open: 0 };
    // 목록이나 고객이 그 사이 지워졌으면 연결만 끊음
    if (n.board_id != null && !(await exists("boards", n.board_id))) n.board_id = null;
    if (n.customer_id != null && !(await exists("customers", n.customer_id))) n.customer_id = null;
    newId = await insertRow("notes", n);
  } else if (t.kind === "customer" && d.customer) {
    const oldId = d.customer.id;
    // 고객번호 폴더가 생기기 전(12-24)에 지운 고객은 기존 고객으로. 번호가 바뀌면 옛 번호 폴더와 이어지지 않으므로 이것도 기존 고객으로
    const cust: Row = { folder_num: 0, ...d.customer };
    if (await exists("customers", oldId)) cust.folder_num = 0;
    newId = await insertRow("customers", cust);
    for (const q of d.quotes ?? []) {
      const rest = { ...q };
      delete rest.id;
      await insertRow("quotes", { ...rest, customer_id: newId });
    }
    for (const h of d.history ?? []) {
      const rest = { ...h };
      delete rest.id;
      await insertRow("history", { ...rest, customer_id: newId });
    }
    // 함께 지웠던 스티커 메모도 되살림 (닫힌 채로, 목록이 없어졌으면 목록 없이)
    for (const nr of d.notes ?? []) {
      const n: Row = { ...nr, is_open: 0, customer_id: newId };
      if (n.board_id != null && !(await exists("boards", n.board_id))) n.board_id = null;
      await insertRow("notes", n);
    }
    // 이 고객을 가리키던 메모를 다시 연결 (예전 방식으로 지운 고객)
    if (oldId !== newId) await db().execute("UPDATE notes SET customer_id = $1 WHERE customer_id = $2", [newId, oldId]);
  }
  await db().execute("DELETE FROM trash WHERE id = $1", [id]);
  return { kind: t.kind, id: newId };
}
