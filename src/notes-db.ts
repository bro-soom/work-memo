/* 스티커 메모·목록 메모 저장과, 메모 → 고객 정보 자동 정리 */
import { trashNote } from "./trash";
import { getDb, getSetting, setSetting, getCustomer, insertCustomer, updateCustomer, listQuotes, listHistory } from "./db";
import { parseNote, firstLine } from "./parse";
import type { Parsed } from "./parse";
import type { Customer } from "./types";
import { COLOR_KIND, OWN_COLOR, dealKind, loadAliases, normLender, pickLender } from "./lender";
import type { AliasMap, DealKind } from "./lender";
import { CHECK_ITEMS, statuses, parseChecklist, today, shortDate } from "./types";

export interface Board {
  id: number;
  title: string;
  status: string;
  color: string;
  x: number | null;
  y: number | null;
  w: number;
  h: number;
  is_open: number;
  sort: number;
  /** 1 = 진행 보드에서 떼어 내어 따로 창으로 둔 칸 */
  detached: number;
  /** 1 = 대시보드 '진행 중 고객 · 일정' 카드에 보이는 칸 */
  on_dash: number;
}

export interface Note {
  id: number;
  customer_id: number | null;
  board_id: number | null;
  board_sort: number;
  body: string;
  color: string;
  x: number | null;
  y: number | null;
  w: number;
  h: number;
  is_open: number;
  created_at: string;
  updated_at: string;
}

/** 메모 색: [위 띠, 본문, 목록 줄] */
export const COLORS: Record<string, { name: string; bar: string; body: string; row: string }> = {
  yellow: { name: "노랑", bar: "#F7D24A", body: "#FFFDF0", row: "#FCE38A" },
  pink: { name: "분홍", bar: "#F27C8D", body: "#FFF4F5", row: "#F9A8B4" },
  green: { name: "연두", bar: "#9BD46A", body: "#F6FCEF", row: "#C5EAA4" },
  blue: { name: "하늘", bar: "#6FC0EE", body: "#F1F9FE", row: "#AEDCF6" },
  purple: { name: "보라", bar: "#B79AF0", body: "#F8F4FE", row: "#D6C6F7" },
  red: { name: "빨강", bar: "#E5484D", body: "#FFF4F4", row: "#F4A6A8" },
  orange: { name: "주황", bar: "#F5A25A", body: "#FFF6EE", row: "#F9C796" },
  gray: { name: "회색", bar: "#B9BEC5", body: "#FAFAFA", row: "#DDE0E4" },
};
export const colorOf = (k: string) => COLORS[k] ?? COLORS.yellow;

/** 자건·반자건 (가장 새 메모가 빨강) */
export const isOwn = (color: string | undefined) => color === OWN_COLOR;

/** 고객마다 가장 새 메모(id가 가장 큰 것)의 색 */
export async function customerColors(): Promise<Map<number, string>> {
  const r = await db().select<{ customer_id: number; color: string }[]>(
    "SELECT customer_id, color FROM notes WHERE id IN (SELECT MAX(id) FROM notes WHERE customer_id IS NOT NULL GROUP BY customer_id)",
  );
  return new Map(r.map((x) => [x.customer_id, x.color]));
}

/** 구분: 메모 색(노랑·보라)이 있으면 그것, 아니면 진행 금융사로 자동 (BNK=직접, 나머지=중개). 빨강도 진행 금융사로 */
export function kindWithColor(c: Customer, color: string | undefined, aliases?: AliasMap): DealKind {
  return (color && COLOR_KIND[color]) || dealKind(c.lender, aliases);
}

/** 색과 메모 글(진행 금융사)이 어긋나는지. 노랑인데 BNK가 아니거나 보라인데 BNK면 어긋남.
 *  빨강(자건·반자건)과 다른 색은 비교 안 함. "그대로 두기"를 누른 같은 조합은 다시 묻지 않음 */
export interface ColorMismatch {
  color: string;
  colorKind: DealKind;
  autoKind: DealKind;
  lender: string;
}
export async function colorMismatch(c: Customer, color: string | undefined, aliases?: AliasMap): Promise<ColorMismatch | null> {
  const ck = color ? COLOR_KIND[color] : undefined;
  if (!ck) return null;
  const auto = dealKind(c.lender, aliases);
  if (!auto || auto === ck) return null;
  const acks = await colorAcks();
  if (acks[c.id] === `${color}|${c.lender}`) return null;
  return { color: color!, colorKind: ck, autoKind: auto, lender: c.lender };
}
async function colorAcks(): Promise<Record<string, string>> {
  try {
    return JSON.parse((await getSetting("color_ack")) || "{}");
  } catch {
    return {};
  }
}
/** "색 그대로 두기": 이 색·금융사 조합은 다시 묻지 않음 */
export async function ackColor(customerId: number, color: string, lender: string): Promise<void> {
  const acks = await colorAcks();
  acks[customerId] = `${color}|${lender}`;
  await setSetting("color_ack", JSON.stringify(acks));
}
/** 어긋남 안내 문구 */
export function mismatchText(m: ColorMismatch): string {
  const cn = colorOf(m.color).name;
  const ck = m.colorKind === "직접" ? "BNK 진행건" : m.colorKind;
  return `메모 색은 ${cn}(${ck})인데, 메모에 적힌 진행 금융사는 ${m.lender}(${m.autoKind})입니다.`;
}
/** 글에 맞는 색 (직접→노랑, 중개→보라) */
export const colorForKind = (k: DealKind) => (k === "직접" ? "yellow" : k === "중개" ? "purple" : "");

const db = () => getDb();

/* ---------- 목록 메모 ---------- */

export async function listBoards(): Promise<Board[]> {
  return db().select<Board[]>("SELECT * FROM boards ORDER BY sort, id");
}

/** 고객마다 진행 보드의 어느 칸(목록)에 있는지: 고객 id → 칸 id (메모가 여럿이면 가장 최근에 고친 메모 기준) */
export async function customerBoards(): Promise<Map<number, number>> {
  const r = await db().select<{ customer_id: number; board_id: number }[]>(
    "SELECT customer_id, board_id FROM notes WHERE customer_id IS NOT NULL AND board_id IS NOT NULL ORDER BY updated_at, id",
  );
  return new Map(r.map((x) => [x.customer_id, x.board_id]));
}

export async function getBoard(id: number): Promise<Board | null> {
  const r = await db().select<Board[]>("SELECT * FROM boards WHERE id = $1", [id]);
  return r[0] ?? null;
}

/** 목록 이름으로 진행 상태를 짐작 (목록 메뉴에서 바꿀 수 있음) */
export function guessStatus(title: string): string {
  const t = title.replace(/\s/g, "");
  // 목록 이름과 같거나 들어 있는 진행 상태가 있으면 그것 (긴 이름 먼저)
  const hit = [...statuses()].sort((a, b) => b.length - a.length).find((s) => t.includes(s.replace(/\s/g, "")));
  return hit ?? "";
}

export async function createBoard(title: string, color = "yellow", x?: number, y?: number): Promise<number> {
  const r = await db().execute(
    "INSERT INTO boards (title, status, color, x, y, sort) VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(sort),0)+1 FROM boards))",
    [title, guessStatus(title), color, x ?? null, y ?? null],
  );
  return Number(r.lastInsertId);
}

const BOARD_COLS = ["title", "status", "color", "x", "y", "w", "h", "is_open", "sort", "detached", "on_dash"];
export async function updateBoard(id: number, patch: Partial<Board>): Promise<void> {
  const keys = Object.keys(patch).filter((k) => BOARD_COLS.includes(k));
  if (!keys.length) return;
  await db().execute(`UPDATE boards SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`, [
    ...keys.map((k) => (patch as Record<string, unknown>)[k]),
    id,
  ]);
}

/** 목록 삭제: 그 안의 메모는 지우지 않고 "목록 없음"으로 */
export async function deleteBoard(id: number): Promise<void> {
  await db().execute("UPDATE notes SET board_id = NULL WHERE board_id = $1", [id]);
  await db().execute("DELETE FROM boards WHERE id = $1", [id]);
}

/* ---------- 메모 ---------- */

export async function getNote(id: number): Promise<Note | null> {
  const r = await db().select<Note[]>("SELECT * FROM notes WHERE id = $1", [id]);
  return r[0] ?? null;
}

export async function notesOfBoard(boardId: number): Promise<Note[]> {
  return db().select<Note[]>("SELECT * FROM notes WHERE board_id = $1 ORDER BY board_sort, id", [boardId]);
}

export async function notesWithoutBoard(): Promise<Note[]> {
  return db().select<Note[]>("SELECT * FROM notes WHERE board_id IS NULL ORDER BY updated_at DESC");
}

export async function openNotes(): Promise<Note[]> {
  return db().select<Note[]>("SELECT * FROM notes WHERE is_open = 1");
}

export async function noteOfCustomer(customerId: number): Promise<Note | null> {
  return (await notesOfCustomer(customerId))[0] ?? null;
}

/** 한 고객의 메모 전부 (새 메모부터) */
export async function notesOfCustomer(customerId: number): Promise<Note[]> {
  return db().select<Note[]>("SELECT * FROM notes WHERE customer_id = $1 ORDER BY id DESC", [customerId]);
}

export async function createNote(o: { board_id?: number | null; body?: string; color?: string; customer_id?: number | null }): Promise<number> {
  let color = o.color;
  if (!color && o.board_id) color = (await getBoard(o.board_id))?.color;
  const r = await db().execute(
    "INSERT INTO notes (board_id, board_sort, body, color, customer_id) VALUES ($1, (SELECT COALESCE(MAX(board_sort),0)+1 FROM notes WHERE board_id IS $1), $2, $3, $4)",
    [o.board_id ?? null, o.body ?? "", color ?? "yellow", o.customer_id ?? null],
  );
  return Number(r.lastInsertId);
}

const NOTE_COLS = ["body", "color", "x", "y", "w", "h", "is_open", "board_id", "board_sort", "customer_id"];
export async function updateNote(id: number, patch: Partial<Note>, touch = false): Promise<void> {
  const keys = Object.keys(patch).filter((k) => NOTE_COLS.includes(k));
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 1}`).join(", ") + (touch ? ", updated_at = datetime('now','localtime')" : "");
  await db().execute(`UPDATE notes SET ${sets} WHERE id = $${keys.length + 1}`, [
    ...keys.map((k) => (patch as Record<string, unknown>)[k]),
    id,
  ]);
}

/** 메모 삭제 = 휴지통으로 (30일 안에 되살리기) */
export async function deleteNote(id: number): Promise<void> {
  await trashNote(id);
}

/** 빈 메모 닫을 때: 휴지통에도 남기지 않고 바로 지움 (숨형 요청) */
export async function removeEmptyNote(id: number): Promise<void> {
  await db().execute("DELETE FROM notes WHERE id = $1 AND TRIM(COALESCE(body, '')) = ''", [id]);
}

/** 메모를 다른 목록(또는 같은 목록의 다른 자리)으로 옮김. beforeId 앞에 넣고, 없으면 맨 끝 */
export async function moveNote(noteId: number, boardId: number | null, beforeId?: number | null): Promise<void> {
  let sort: number;
  if (boardId == null) sort = 0;
  else {
    const list = (await notesOfBoard(boardId)).filter((n) => n.id !== noteId);
    const idx = beforeId ? list.findIndex((n) => n.id === beforeId) : -1;
    if (idx < 0) sort = (list.length ? list[list.length - 1].board_sort : 0) + 1;
    else sort = idx === 0 ? list[0].board_sort - 1 : (list[idx - 1].board_sort + list[idx].board_sort) / 2;
  }
  await updateNote(noteId, { board_id: boardId, board_sort: sort });
  await syncNote(noteId);
}

/* ---------- 메모 → 고객 정보 자동 정리 ---------- */

/** 메모를 읽어 고객 목록·대시보드에 반영. 고객 이름을 못 읽으면 아무것도 바꾸지 않음 */
export async function syncNote(noteId: number, aliases?: AliasMap): Promise<{ parsed: Parsed; customer: Customer | null }> {
  const note = await getNote(noteId);
  const parsed = parseNote(note?.body ?? "");
  if (!note || !parsed.name || (!parsed.isCustomer && !note.customer_id)) {
    return { parsed, customer: note?.customer_id ? await getCustomer(note.customer_id) : null };
  }
  const board = note.board_id ? await getBoard(note.board_id) : null;

  let cid = note.customer_id;
  if (cid && !(await getCustomer(cid))) cid = null;
  // 휴대폰 번호와 이름이 둘 다 같은 고객이 이미 있으면 같은 고객으로 묶음 (1차·2차 대출 메모)
  // 010-1234-1234 / 01012341234 / 010 1234 1234 모두 같은 번호로 봄
  const digits = parsed.phone.replace(/\D/g, "");
  if (!cid && digits.length >= 10) {
    const r = await db().select<{ id: number }[]>(
      "SELECT id FROM customers WHERE REPLACE(REPLACE(REPLACE(phone,'-',''),' ',''),'.','') = $1 AND name = $2 ORDER BY id LIMIT 1",
      [digits, parsed.name],
    );
    cid = r[0]?.id ?? null;
  }
  // 같은 고객에 더 새 메모가 있으면 이 메모는 연결만 하고 고객 정보는 새 메모 기준으로 둠
  if (cid) {
    const newer = await db().select<{ n: number }[]>("SELECT COUNT(*) AS n FROM notes WHERE customer_id = $1 AND id > $2", [cid, noteId]);
    if (newer[0].n) {
      if (note.customer_id !== cid) await updateNote(noteId, { customer_id: cid });
      return { parsed, customer: await getCustomer(cid) };
    }
  }
  const old = cid ? await getCustomer(cid) : null;

  const patch: Partial<Customer> = { name: parsed.name, tag: parsed.tag, memo: note.body };
  const set = (k: keyof Customer, v: string) => {
    if (v) (patch as Record<string, unknown>)[k] = v;
  };
  set("ownership", [parsed.role, parsed.ownership].filter(Boolean).join(" · "));
  set("rrn", parsed.rrn);
  set("phone", parsed.phone);
  set("carrier", parsed.carrier);
  set("nice", parsed.nice);
  set("kcb", parsed.kcb);
  set("referrer", parsed.referrer);
  set("provider", parsed.providers.join(", ")); // 담제 = 둘째·셋째 줄 사람
  set("wrapper", parsed.referrer); // 래퍼 = 소개자 (같은 사람)
  set("addr_jibun", parsed.addr_jibun);
  set("addr_road", parsed.addr_road);
  set("kb_price", parsed.kb_price);
  set("area", parsed.area);
  set("households", parsed.households);
  set("built_year", parsed.built_year);
  set("existing_loans", parsed.existing_loans);
  set("lender", pickLender(parsed, aliases ?? (await loadAliases())));
  set("received_at", parsed.received_at);
  if (parsed.partner) {
    patch.partner = parsed.partner;
    if (!old?.relation) patch.relation = "거래처";
  }
  if (Object.keys(parsed.checks).length) {
    const ck = parseChecklist(old?.checklist ?? "{}");
    for (const k of CHECK_ITEMS) if (parsed.checks[k]) ck[k] = parsed.checks[k];
    patch.checklist = JSON.stringify(ck);
  }
  if (board) {
    patch.sub_status = board.title;
    if (board.status && statuses().includes(board.status) && board.status !== old?.status) {
      patch.status = board.status;
      patch.changed_at = today();
    }
  }

  if (cid) await updateCustomer(cid, patch);
  else {
    if (!patch.status) patch.status = statuses()[0];
    cid = await insertCustomer(patch);
  }
  if (note.customer_id !== cid) await updateNote(noteId, { customer_id: cid });

  // 견적: 메모에 견적이 있으면 메모 기준으로 다시 만듦
  if (parsed.quotes.length) {
    const cur = await listQuotes(cid);
    const same =
      cur.length === parsed.quotes.length &&
      cur.every((q, i) => ["lender", "rank", "ltv", "limit_amt", "available", "rate"].every((k) => (q as never)[k] === (parsed.quotes[i] as never)[k]));
    if (!same) {
      await db().execute("DELETE FROM quotes WHERE customer_id = $1", [cid]);
      for (const q of parsed.quotes)
        await db().execute(
          "INSERT INTO quotes (customer_id, lender, rank, ltv, limit_amt, available, rate, src) VALUES ($1,$2,$3,$4,$5,$6,$7,'note')",
          [cid, q.lender, q.rank, q.ltv, q.limit_amt, q.available, q.rate],
        );
    }
  }
  // 접수 이력: 메모에서 읽은 줄만 다시 만듦 (직접 넣은 이력은 그대로)
  // 메모의 이력 줄이 지난번과 같으면 지우고 다시 쓰지 않음 (저장 속도)
  const hk = (h: { date: string; text: string }) => h.date + "|" + h.text;
  const hist = await listHistory(cid);
  const others = hist.filter((h) => h.src !== "note").map(hk);
  const want = parsed.history.filter((h) => !others.includes(hk(h))).map(hk);
  const have = hist.filter((h) => h.src === "note").sort((a, b) => a.id - b.id).map(hk);
  if (want.join("\n") !== have.join("\n")) {
    await db().execute("DELETE FROM history WHERE customer_id = $1 AND src = 'note'", [cid]);
    for (const h of parsed.history)
      if (!others.includes(hk(h)))
        await db().execute("INSERT INTO history (customer_id, date, text, src) VALUES ($1,$2,$3,'note')", [cid, h.date, h.text]);
  }

  return { parsed, customer: await getCustomer(cid) };
}

/** 메모 아래에 보여 줄 "인식됨" 한 줄 */
export function recognizedText(p: Parsed, c: Customer | null): string {
  if (!p.name || (!p.isCustomer && !c)) return "일반 메모 · 첫 줄에 이름 (소유자) 생년월일을 쓰면 고객으로 정리됩니다";
  const parts = [p.name];
  if (p.role) parts.push(p.role);
  if (p.rrn) parts.push(p.rrn.slice(0, 6));
  if (p.phone) parts.push("☎ " + p.phone.slice(-4));
  if (p.lender) parts.push(p.lender);
  if (p.received_at) parts.push("접수 " + shortDate(p.received_at));
  if (p.quotes.length) parts.push(`견적 ${p.quotes.length}`);
  if (p.todo) parts.push(`할 일 □${p.todo}`);
  return "인식됨: " + parts.join(" · ") + (c ? `  (C-${String(c.id).padStart(4, "0")})` : "");
}

export { firstLine };

/* ---------- 처음 한 번: 기존 가짜 고객으로 예시 목록·메모 만들기 ---------- */

export function sampleBody(c: Customer, quotes: Awaited<ReturnType<typeof listQuotes>>, hist: Awaited<ReturnType<typeof listHistory>>): string {
  const ck = parseChecklist(c.checklist);
  const lines: string[] = [];
  lines.push(`${c.tag ? c.tag + "] " : ""}${c.name} (소유자) ${c.rrn} ${c.ownership}${c.partner ? ` (${c.partner})` : ""}`);
  lines.push(`${c.phone} / ${c.carrier} / N${c.nice} K${c.kcb}`);
  if (c.wrapper || c.referrer) lines.push(c.wrapper || c.referrer.replace(/\s*소개.*$/, ""));
  lines.push("", c.addr_jibun, c.addr_road, "", `KB ${c.kb_price} / ${c.area} / ${c.households}세대`);
  if (c.existing_loans) lines.push("", c.existing_loans.replace(/만/g, ""));
  const byLender = new Map<string, string[]>();
  for (const q of quotes) {
    if (!byLender.has(q.lender)) byLender.set(q.lender, []);
    byLender.get(q.lender)!.push(`${q.rank} ${q.ltv} ${q.limit_amt.replace(/만/g, "")} / 가용 ${q.available.replace(/만/g, "")} / ${q.rate.replace(/^연\s*/, "")}`);
  }
  for (const [l, qs] of byLender) lines.push("", `${l}>`, ...qs);
  if (hist.length) lines.push("", ...[...hist].reverse().map((h) => `${shortDate(h.date)} ${h.text}`));
  lines.push("ㅡㅡㅡㅡㅡㅡㅡㅡㅡㅡㅡㅡ");
  for (const k of CHECK_ITEMS) lines.push(`${ck[k]?.done ? "▣" : "□"} ${k}${ck[k]?.note ? " : " + ck[k].note : ""}`);
  lines.push("", c.memo);
  return lines.join("\n");
}

export async function seedNotesOnce(all: Customer[]): Promise<boolean> {
  const done = await db().select<{ value: string }[]>("SELECT value FROM settings WHERE key = 'notes_seeded'");
  if (done.length) return false;
  const n = await db().select<{ n: number }[]>("SELECT COUNT(*) AS n FROM boards");
  if (!n[0].n) {
    const defs: [string, string][] = [
      ["진행중", "yellow"],
      ["1차 심사중", "green"],
      ["기표 예정", "orange"],
      ["기표 완료", "pink"],
    ];
    const ids: Record<string, number> = {};
    for (let i = 0; i < defs.length; i++) ids[defs[i][0]] = await createBoard(defs[i][0], defs[i][1], 40 + i * 215, 60);
    await updateBoard(ids["진행중"], { status: "서류준비중" });
    const statusBoard: Record<string, string> = { 서류준비중: "진행중", 심사중: "1차 심사중", 기표예정: "기표 예정", 기표완료: "기표 완료" };
    for (const c of all) {
      const b = statusBoard[c.status];
      const boardId = b ? ids[b] : null;
      const body = sampleBody(c, await listQuotes(c.id), await listHistory(c.id));
      await createNote({ board_id: boardId, body, customer_id: c.id });
    }
  }
  await db().execute("INSERT INTO settings (key, value) VALUES ('notes_seeded', '1') ON CONFLICT(key) DO NOTHING");
  return true;
}

/** 모든 고객의 진행 금융사만 메모에서 다시 읽음 (금융사 통일표를 바꿨을 때, 읽는 방법이 바뀐 뒤 처음 켤 때).
 *  다른 칸·진행 상태·바뀐 날은 건드리지 않음. 돌려주는 값: 바뀐 고객 수 */
export async function refreshLenders(): Promise<number> {
  const aliases = await loadAliases();
  // 고객마다 가장 새 메모 (고객 정보는 가장 새 메모 기준)
  const rows = await db().select<{ cid: number; body: string; lender: string }[]>(
    `SELECT n.customer_id AS cid, n.body AS body, c.lender AS lender FROM notes n JOIN customers c ON c.id = n.customer_id
     WHERE n.id = (SELECT MAX(id) FROM notes WHERE customer_id = n.customer_id)`,
  );
  let changed = 0;
  // 메모 없이 직접 넣은 금융사 이름도 통일 이름으로 (예: BNK → BNK캐피탈)
  const plain = await db().select<{ id: number; lender: string }[]>("SELECT id, lender FROM customers WHERE lender <> ''");
  for (const c of plain) {
    const n = normLender(c.lender, aliases);
    if (n !== c.lender) {
      await db().execute("UPDATE customers SET lender = $1 WHERE id = $2", [n, c.id]);
      changed++;
    }
  }
  for (const r of rows) {
    const l = pickLender(parseNote(r.body), aliases);
    if (l && l !== r.lender) {
      await db().execute("UPDATE customers SET lender = $1 WHERE id = $2", [l, r.cid]);
      changed++;
    }
  }
  return changed;
}
