/* 스티커 메모·목록 메모 저장과, 메모 → 고객 정보 자동 정리 */
import { trashNote, trashCustomer } from "./trash";
import { getDb, cachedSelect, getSetting, setSetting, loadStatuses, getCustomer, insertCustomer, updateCustomer, listQuotes, listHistory } from "./db";
import { parseNote, firstLine, notLender } from "./parse";
import type { Parsed } from "./parse";
import type { Customer } from "./types";
import { DEFAULT_COLOR_KINDS, colorForKind, colorKind, dealDate, dealKind, loadAliases, normLender, pickLender } from "./lender";
import type { AliasMap, DealKind } from "./lender";
import { CHECK_ITEMS, statuses, parseChecklist, today, shortDate, DEFAULT_STATUSES, statusCanon, manualKeys } from "./types";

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
  /** 자동으로 모으는 글자(쉼표로 나눔, 예 "용증,용도증빙"): 메모에 "□ 용증" 줄이 있으면 옮기지 않고 이 칸에도 보임 */
  auto_kw: string;
  /** 자동 모으는 칸에서 '끝남'으로 뺀 메모 번호들(JSON 배열). 메모에 다시 □가 생기면 다시 보임 */
  auto_hide: string;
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
  /** 보드 줄에 보일 제목 (숨형이 정함). 비면 고객 이름·첫 줄 */
  title: string;
}

/** 메모 색: [위 띠, 본문, 목록 줄] */
export const COLORS: Record<string, { name: string; bar: string; body: string; row: string }> = {
  yellow: { name: "노랑", bar: "#F6D769", body: "#FFFDF2", row: "#FCE38A" },
  pink: { name: "분홍", bar: "#F193A0", body: "#FFF4F5", row: "#F9A8B4" },
  green: { name: "연두", bar: "#A8D682", body: "#F6FCEF", row: "#C5EAA4" },
  blue: { name: "하늘", bar: "#89C9ED", body: "#F1F9FE", row: "#AEDCF6" },
  purple: { name: "보라", bar: "#C0A9EE", body: "#F8F4FE", row: "#D6C6F7" },
  red: { name: "빨강", bar: "#E76C6E", body: "#FFF4F4", row: "#F4A6A8" },
  orange: { name: "주황", bar: "#F4B176", body: "#FFF6EE", row: "#F9C796" },
  gray: { name: "회색", bar: "#B9BEC5", body: "#FAFAFA", row: "#DDE0E4" },
};
export const colorOf = (k: string) => COLORS[k] ?? COLORS.yellow;

/** 자건·반자건 (가장 새 메모가 자건으로 정한 색. 처음에는 빨강) */
export const isOwn = (color: string | undefined) => colorKind(color) === "자건";
/** 색 이름 + 정해 둔 구분: "보라 (중개)" */
export const colorLabel = (k: string) => colorOf(k).name + (colorKind(k) ? ` (${colorKind(k)})` : "");

/** 고객마다 가장 새 메모(id가 가장 큰 것)의 색 */
export async function customerColors(): Promise<Map<number, string>> {
  const r = await cachedSelect<{ customer_id: number; color: string }>(
    "SELECT customer_id, color FROM notes WHERE id IN (SELECT MAX(id) FROM notes WHERE customer_id IS NOT NULL GROUP BY customer_id)",
  );
  return new Map(r.map((x) => [x.customer_id, x.color]));
}

/** 구분: 메모 색에 정한 구분이 있으면 그것, 아니면 진행 금융사로 자동 (접수한 날 내 담당이던 금융사=직접, 나머지=중개).
 *  자건 색은 중개가 아님 → 직접 담당 건이면 직접, 아니면 구분 없이 '자건' 표시만 (12-22 숨형) */
export function kindWithColor(c: Customer, color: string | undefined, aliases?: AliasMap): DealKind {
  if (isOwn(color)) return dealKind(c.lender, dealDate(c), aliases) === "직접" ? "직접" : "";
  const k = colorKind(color);
  return k === "직접" || k === "중개" ? k : dealKind(c.lender, dealDate(c), aliases);
}

/** 색과 메모 글(진행 금융사)이 어긋나는지. 직접 색인데 직접 담당이 아니거나 중개 색인데 직접 담당이면 어긋남.
 *  자건 색과 구분을 정하지 않은 색, 바꿀 색이 없는 경우는 비교 안 함. "그대로 두기"를 누른 같은 조합은 다시 묻지 않음 */
export interface ColorMismatch {
  color: string;
  colorKind: DealKind;
  autoKind: DealKind;
  lender: string;
}
export async function colorMismatch(c: Customer, color: string | undefined, aliases?: AliasMap, acks?: Record<string, string>): Promise<ColorMismatch | null> {
  const ck = colorKind(color);
  if (ck !== "직접" && ck !== "중개") return null;
  const auto = dealKind(c.lender, dealDate(c), aliases);
  if (!auto || auto === ck || !colorForKind(auto)) return null;
  if ((acks ?? (await colorAcks()))[c.id] === ackKey(color!, c.lender)) return null;
  return { color: color!, colorKind: ck, autoKind: auto, lender: c.lender };
}
/** 색의 구분을 처음과 다르게 정했으면 구분까지 적어, 구분을 바꾼 뒤에는 다시 물어봄 */
const ackKey = (color: string, lender: string) => `${color}|${lender}` + (colorKind(color) === (DEFAULT_COLOR_KINDS[color] ?? "") ? "" : `|${colorKind(color)}`);
/** "색 그대로 두기"를 누른 기록. 여러 고객을 한꺼번에 볼 때는 한 번만 읽어 colorMismatch에 넘김 */
export async function colorAcks(): Promise<Record<string, string>> {
  try {
    return JSON.parse((await getSetting("color_ack")) || "{}");
  } catch {
    return {};
  }
}
/** "색 그대로 두기": 이 색·금융사 조합은 다시 묻지 않음 */
export async function ackColor(customerId: number, color: string, lender: string): Promise<void> {
  const acks = await colorAcks();
  acks[customerId] = ackKey(color, lender);
  await setSetting("color_ack", JSON.stringify(acks));
}
/** 어긋남 안내 문구 */
export function mismatchText(m: ColorMismatch): string {
  const cn = colorOf(m.color).name;
  return `메모 색은 ${cn}(${m.colorKind})인데, 메모에 적힌 진행 금융사는 ${m.lender}(${m.autoKind})입니다.`;
}

const db = () => getDb();

/* ---------- 목록 메모 ---------- */

export async function listBoards(): Promise<Board[]> {
  return db().select<Board[]>("SELECT * FROM boards ORDER BY sort, id");
}

/** 고객마다 진행 보드의 어느 칸(목록)에 있는지: 고객 id → 칸 id (메모가 여럿이면 가장 최근에 고친 메모 기준) */
export async function customerBoards(): Promise<Map<number, number>> {
  const r = await cachedSelect<{ customer_id: number; board_id: number }>(
    "SELECT customer_id, board_id FROM notes WHERE customer_id IS NOT NULL AND board_id IS NOT NULL ORDER BY updated_at, id",
  );
  return new Map(r.map((x) => [x.customer_id, x.board_id]));
}

export async function getBoard(id: number): Promise<Board | null> {
  const r = await db().select<Board[]>("SELECT * FROM boards WHERE id = $1", [id]);
  return r[0] ?? null;
}

/** 대시보드 진행 칸 순서 (settings dash_order = 목록 id 배열). 순서에 없는 목록은 보드 순서대로 뒤에 */
export function dashSorted<T extends { id: number }>(boards: T[], raw: string | null): T[] {
  let order: number[] = [];
  try {
    order = JSON.parse(raw || "[]");
  } catch {
    /* 깨졌으면 보드 순서 */
  }
  const pos = (id: number) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return boards
    .map((b, i) => ({ b, i }))
    .sort((x, y) => pos(x.b.id) - pos(y.b.id) || x.i - y.i)
    .map((x) => x.b);
}

/** 대시보드에 보이는 칸 (대시보드 순서) */
export async function dashBoards(): Promise<Board[]> {
  return dashSorted(await listBoards(), await getSetting("dash_order")).filter((b) => b.on_dash !== 0);
}

let syncing: Promise<void> | null = null;
let again = false;
/** 진행 상태 = 대시보드에 보이는 보드 칸 (12-22 숨형). 칸 이름·순서·보이기가 바뀌면 불러서 맞춤:
 *  진행 상태 목록 = 보이는 칸 이름(순서대로), 칸마다 상태 = 자기 이름, 안 보이는 칸은 상태 없음.
 *  고객 상태도 새 이름으로 (칸 이름과 같은 상태 → 그 칸, 칸에 정해 두었던 상태 → 그 칸), 보이는 칸에 메모가 있는 고객은 그 칸 */
export async function syncStatuses(): Promise<void> {
  if (syncing) {
    again = true;
    return syncing;
  }
  syncing = (async () => {
    await loadStatuses(); // 다른 창에서 바꿨을 수 있어 늘 저장된 값에서 시작
    const dash = await dashBoards();
    const names: string[] = [];
    for (const b of dash) {
      const t = b.title.trim();
      if (t && !names.includes(t)) names.push(t);
    }
    if (!names.length) return; // 보이는 칸이 없으면 예전 목록 그대로
    const norm = (x: string) => x.replace(/\s/g, "");
    const old = statuses();
    const map = new Map<string, string>(); // 예전 상태 → 새 상태
    for (const b of dash) if (b.status && b.status !== b.title.trim() && names.includes(b.title.trim())) map.set(b.status, b.title.trim());
    for (const s of old) {
      const hit = names.find((n) => norm(n) === norm(s));
      if (hit) map.set(s, hit); // 이름이 같은 칸이 먼저
    }
    for (const n of names) map.delete(n); // 이미 새 이름인 것은 그대로
    // 처음 단계 이름 → 새 이름
    const canon: Record<string, string> = { ...statusCanon() };
    for (const d of DEFAULT_STATUSES) {
      const cur = canon[d] ?? d;
      const same = names.find((n) => norm(n) === norm(d));
      canon[d] = same ?? map.get(cur) ?? cur; // 없는 이름이어도 남겨 둠 (그 칸을 다시 보이면 이어짐)
    }
    // 보고 문구: 칸 이름을 바꾸면 새 이름으로 따라감
    for (const [from, to] of map) {
      await db().execute("INSERT OR IGNORE INTO status_rules (abbr, report) SELECT $1, report FROM status_rules WHERE abbr = $2", [to, from]);
      await db().execute("DELETE FROM status_rules WHERE abbr = $1", [from]);
    }
    // 고객 상태
    const custs = await db().select<{ id: number; status: string }[]>("SELECT id, status FROM customers");
    const inBoard = await customerBoards();
    const title = new Map(dash.map((b) => [b.id, b.title.trim()]));
    for (const c of custs) {
      const bt = title.get(inBoard.get(c.id) ?? -1);
      const want = bt ?? map.get(c.status) ?? c.status;
      if (want !== c.status) await db().execute("UPDATE customers SET status = $1 WHERE id = $2", [want, c.id]);
    }
    // 칸 상태
    for (const b of await listBoards()) {
      const want = b.on_dash !== 0 ? b.title.trim() : "";
      if (b.status !== want) await db().execute("UPDATE boards SET status = $1 WHERE id = $2", [want, b.id]);
    }
    await setSetting("statuses", JSON.stringify(names));
    await setSetting("status_canon", JSON.stringify(canon));
    await loadStatuses();
  })().finally(() => {
    syncing = null;
    if (again) {
      again = false;
      void syncStatuses();
    }
  });
  return syncing;
}

/** 목록 이름으로 진행 상태를 짐작 (목록 메뉴에서 바꿀 수 있음) */
export function guessStatus(title: string): string {
  const t = title.replace(/\s/g, "");
  // 목록 이름과 같거나 들어 있는 진행 상태가 있으면 그것 (긴 이름 먼저)
  const hit = [...statuses()].sort((a, b) => b.length - a.length).find((s) => t.includes(s.replace(/\s/g, "")));
  return hit ?? "";
}

/** 진행 상태를 새로 넣을 자리: 맨 끝(기표 완료 = 월 정산 기준) 바로 앞 → 기표 완료가 계속 맨 끝 */
async function placeBeforeLast(id: number): Promise<void> {
  const dash = (await dashBoards()).map((b) => b.id).filter((x) => x !== id);
  if (!dash.length) return;
  const rest = (await listBoards()).map((b) => b.id).filter((x) => x !== id && !dash.includes(x));
  dash.splice(dash.length - 1, 0, id);
  await setSetting("dash_order", JSON.stringify([...dash, ...rest]));
}

/** onDash 0 = 진행 상태와 관계없는 목록 (참고사항·관리필요 등) */
export async function createBoard(title: string, color = "yellow", x?: number, y?: number, onDash = 1): Promise<number> {
  const r = await db().execute(
    "INSERT INTO boards (title, status, color, x, y, on_dash, sort) VALUES ($1, $2, $3, $4, $5, $6, (SELECT COALESCE(MAX(sort),0)+1 FROM boards))",
    [title, onDash ? guessStatus(title) : "", color, x ?? null, y ?? null, onDash],
  );
  const id = Number(r.lastInsertId);
  if (onDash) await placeBeforeLast(id);
  await syncStatuses();
  return id;
}

const BOARD_COLS = ["title", "status", "color", "x", "y", "w", "h", "is_open", "sort", "detached", "on_dash", "auto_kw", "auto_hide"];
export async function updateBoard(id: number, patch: Partial<Board>): Promise<void> {
  const keys = Object.keys(patch).filter((k) => BOARD_COLS.includes(k));
  if (!keys.length) return;
  // 상태로 안 쓰는 칸("보류 및 취소" 등)의 이름을 바꾸면 그 이름으로 정리해 둔 고객도 따라감 (상태 칸은 syncStatuses가 맞춤)
  const was = patch.title !== undefined ? await getBoard(id) : null;
  if (was && was.on_dash === 0 && was.title.trim() && patch.title!.trim() && !statuses().includes(was.title.trim()))
    await db().execute("UPDATE customers SET status = $1 WHERE status = $2", [patch.title!.trim(), was.title.trim()]);
  const turnOn = !!patch.on_dash && (await getBoard(id))?.on_dash === 0;
  await db().execute(`UPDATE boards SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`, [
    ...keys.map((k) => (patch as Record<string, unknown>)[k]),
    id,
  ]);
  // 칸 이름 = 고객의 "내 메모 상태". 이름을 바꾸면 그 칸 고객들도 한 번에 (가장 새 메모가 이 칸에 있는 고객)
  if (patch.title !== undefined)
    await db().execute(
      `UPDATE customers SET sub_status = $1 WHERE id IN
         (SELECT n.customer_id FROM notes n WHERE n.board_id = $2 AND n.id = (SELECT MAX(id) FROM notes WHERE customer_id = n.customer_id))`,
      [patch.title, id],
    );
  if (turnOn) await placeBeforeLast(id); // 맨 끝에 붙으면 월 정산 기준이 바뀌어 버림
  if (keys.some((k) => k === "title" || k === "on_dash" || k === "sort")) await syncStatuses();
}

/** 진행 상태에서 빼거나 지우면 안 되는 이유 (괜찮으면 ""). 맨 끝 = 월 정산 기준이라 실수로 빠지면 정산이 틀어짐 */
export async function whyKeepStatus(id: number): Promise<string> {
  const dash = await dashBoards();
  const at = dash.findIndex((b) => b.id === id);
  if (at < 0) return "";
  if (dash.length === 1) return "진행 상태가 하나는 있어야 합니다";
  if (at < dash.length - 1) return "";
  const has = (await memosByStatus(await listBoards())).get(String(id))?.length;
  return has ? `맨 끝의 "${dash[at].title}"은(는) 월 정산 기준이라 메모가 있는 동안 뺄 수 없습니다. 먼저 순서를 바꿔 주세요` : "";
}

/** 목록 삭제: 그 안의 메모는 지우지 않고 "목록 없음"으로 */
export async function deleteBoard(id: number): Promise<void> {
  await db().execute("UPDATE notes SET board_id = NULL WHERE board_id = $1", [id]);
  await db().execute("DELETE FROM boards WHERE id = $1", [id]);
  await syncStatuses();
}

/* ---------- 메모 ---------- */

export async function getNote(id: number): Promise<Note | null> {
  const r = await db().select<Note[]>("SELECT * FROM notes WHERE id = $1", [id]);
  return r[0] ?? null;
}

export async function notesOfBoard(boardId: number): Promise<Note[]> {
  return db().select<Note[]>("SELECT * FROM notes WHERE board_id = $1 ORDER BY board_sort, id", [boardId]);
}

/** 자동 모으기 글자들 */
export function autoWords(kw: string): string[] {
  return kw
    .split(/[,，]/)
    .map((w) => w.trim())
    .filter(Boolean);
}
const reEsc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 메모 어디든 "□ 용증"(진행 중)이 있는지 (줄 맨 앞이 아니어도) */
export function autoMatch(body: string, words: string[]): boolean {
  if (!words.length) return false;
  return new RegExp(`[□☐][ \\t]*(${words.map(reEsc).join("|")})`).test(body);
}
/** "▣ 용증"(용증 마침)이 있는지 */
export function autoChecked(body: string, words: string[]): boolean {
  if (!words.length) return false;
  return new RegExp(`[▣■][ \\t]*(${words.map(reEsc).join("|")})`).test(body);
}
export function autoHidden(b: Board): number[] {
  try {
    const v = JSON.parse(b.auto_hide || "[]");
    return Array.isArray(v) ? v.map(Number) : [];
  } catch {
    return [];
  }
}
/** 자동 칸에서 메모 빼기 (끝남 처리). ids가 여럿이면 한꺼번에 */
export async function hideFromAuto(b: Board, ids: number[]): Promise<void> {
  const set = new Set([...autoHidden(b), ...ids]);
  await updateBoard(b.id, { auto_hide: JSON.stringify([...set]) });
}
/** "□ 용증" 줄을 "▣ 용증"으로 (끝남). 바뀐 글, 없으면 null */
export function autoDone(body: string, words: string[]): string | null {
  const re = new RegExp(`[□☐]([ \\t]*(?:${words.map(reEsc).join("|")}))`);
  return re.test(body) ? body.replace(re, "▣$1") : null;
}
/** 자동 모으는 칸에 보일 메모: 그 칸에 들어 있는 메모 + 기표 완료 칸에 있는 고객 중 "□ 용증"·"▣ 용증"이 있는 메모(auto=true, 옮기지 않음).
 *  ▣(마침)여도 '끝남'으로 빼기 전까지 남음(12-24 숨형). 뺀 메모라도 다시 □가 생기면 보임. done = ▣만 있음 */
export async function notesOfAutoBoard(b: Board): Promise<(Note & { auto?: boolean; done?: boolean })[]> {
  const own = await notesOfBoard(b.id);
  const words = autoWords(b.auto_kw || "");
  if (!words.length) return own;
  const like = words.map((_, i) => `body LIKE $${i + 1}`).join(" OR ");
  const found = await db().select<Note[]>(`SELECT * FROM notes WHERE (${like}) ORDER BY updated_at DESC, id`, words.map((w) => `%${w}%`));
  const have = new Set(own.map((n) => n.id));
  const hidden = new Set(autoHidden(b));
  // 기표 완료(대시보드 맨 끝 칸)에 있는 고객만 (12-24 숨형: 너무 옛 고객까지 보임)
  const dash = await dashBoards();
  const last = dash[dash.length - 1]?.id;
  const inBoard = await customerBoards();
  const funded = (n: Note) => last != null && (n.board_id === last || (n.customer_id != null && inBoard.get(n.customer_id) === last));
  const out: (Note & { auto?: boolean; done?: boolean })[] = [...own];
  for (const n of found) {
    if (have.has(n.id) || !funded(n)) continue;
    const open = autoMatch(n.body, words);
    if (open || (autoChecked(n.body, words) && !hidden.has(n.id))) out.push({ ...n, auto: true, done: !open });
  }
  return out;
}

/** 스티커 메모 화면의 한 줄: 고객 한 명(메모가 여럿이면 대표 메모 하나), 고객이 아닌 메모는 메모마다 한 줄 */
export interface MemoRow {
  note: Note;
  /** 이 고객의 메모 수 (고객이 아니면 1) */
  count: number;
}
/** 메모를 진행 상태별로 묶음 (12-23 숨형: 목록이 아니라 진행 상태 기준).
 *  열쇠 = 보드 칸 id, "none" = 상태를 정하지 않은 고객, "etc" = 고객이 아닌 메모.
 *  고객은 보드 칸 → 없으면 고객의 진행 상태(기표 완료 등). 맨 앞 상태는 새 고객에게 자동으로 붙는 값이라
 *  칸에 넣은 적 없는 고객은 "none"으로 둠 */
export async function memosByStatus(boards: Board[]): Promise<Map<string, MemoRow[]>> {
  const notes = await db().select<Note[]>("SELECT * FROM notes ORDER BY id DESC");
  const custs = await db().select<{ id: number; status: string }[]>("SELECT id, status FROM customers");
  const inBoard = await customerBoards();
  const statusOf = new Map(custs.map((c) => [c.id, c.status]));
  const boardIds = new Set(boards.map((b) => b.id));
  const byStatus = new Map<string, number>();
  for (const b of boards) if (b.title.trim() !== statuses()[0] && !byStatus.has(b.title.trim())) byStatus.set(b.title.trim(), b.id);

  const out = new Map<string, MemoRow[]>([...boards.map((b) => String(b.id)), "none", "etc"].map((k) => [k, []]));
  const byCust = new Map<number, Note[]>();
  for (const n of notes) {
    if (n.customer_id != null && statusOf.has(n.customer_id)) {
      const l = byCust.get(n.customer_id);
      if (l) l.push(n);
      else byCust.set(n.customer_id, [n]);
    } else out.get(n.board_id != null && boardIds.has(n.board_id) ? String(n.board_id) : "etc")!.push({ note: n, count: 1 });
  }
  for (const [cid, list] of byCust) {
    const b = inBoard.get(cid);
    const at = b != null && boardIds.has(b) ? b : byStatus.get(statusOf.get(cid)!);
    // 대표 메모: 그 칸에 든 메모 → 없으면 가장 새 메모
    out.get(at != null ? String(at) : "none")!.push({ note: list.find((n) => n.board_id === at) ?? list[0], count: list.length });
  }
  // 보드에 든 것은 보드 순서대로 먼저, 나머지는 최근에 고친 순
  for (const rows of out.values())
    rows.sort((x, y) => {
      const bx = x.note.board_id != null;
      const by = y.note.board_id != null;
      if (bx !== by) return bx ? -1 : 1;
      return bx ? x.note.board_sort - y.note.board_sort || x.note.id - y.note.id : y.note.updated_at.localeCompare(x.note.updated_at);
    });
  return out;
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

const NOTE_COLS = ["body", "color", "x", "y", "w", "h", "is_open", "board_id", "board_sort", "customer_id", "title"];
export async function updateNote(id: number, patch: Partial<Note>, touch = false): Promise<void> {
  const keys = Object.keys(patch).filter((k) => NOTE_COLS.includes(k));
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 1}`).join(", ") + (touch ? ", updated_at = datetime('now','localtime')" : "");
  await db().execute(`UPDATE notes SET ${sets} WHERE id = $${keys.length + 1}`, [
    ...keys.map((k) => (patch as Record<string, unknown>)[k]),
    id,
  ]);
}

/** 메모 삭제 = 휴지통으로 (30일 안에 되살리기). 고객의 마지막 메모면 고객도 함께 휴지통으로 (12-29 숨형: 메모·고객 중 하나를 지우면 둘 다).
 *  같은 고객의 다른 메모가 남아 있으면 그 메모만 지움. 여러 개를 고르면 고른 것을 한꺼번에 보고 판단. 돌려주는 값: 함께 지운 고객 이름 */
export async function deleteNotes(ids: number[]): Promise<string[]> {
  const { alone, last } = await splitForDelete(ids);
  for (const id of alone) await trashNote(id);
  for (const c of last) await trashCustomer(c.id);
  return last.map((c) => c.name || "(이름 없음)");
}

/** 지울 메모 나누기: alone = 메모만 지움, last = 메모가 하나도 안 남아 통째로 지울 고객, kept = 다른 메모가 남는 고객의 남은 메모 수 */
async function splitForDelete(ids: number[]): Promise<{ alone: number[]; last: { id: number; name: string }[]; kept: number }> {
  const alone: number[] = [];
  const last = new Map<number, string>();
  const kept = new Map<number, number>();
  for (const id of ids) {
    const n = await getNote(id);
    if (!n) continue;
    const c = n.customer_id != null ? await getCustomer(n.customer_id) : null;
    if (!c) {
      alone.push(id);
      continue;
    }
    if (last.has(c.id)) continue;
    if (!kept.has(c.id)) {
      const rest = (await notesOfCustomer(c.id)).filter((x) => !ids.includes(x.id)).length;
      if (!rest) {
        last.set(c.id, c.name);
        continue;
      }
      kept.set(c.id, rest);
    }
    alone.push(id);
  }
  return { alone, last: [...last].map(([id, name]) => ({ id, name })), kept: [...kept.values()].reduce((a, b) => a + b, 0) };
}

/** 메모 하나를 지우기 전에 묻는 말. 고객도 함께 지워지는지 알려 줌 */
export async function noteDeleteAsk(id: number, name = ""): Promise<string> {
  const { last, kept } = await splitForDelete([id]);
  const what = name ? `"${name}" 메모` : "이 메모";
  if (last.length) return `${what}를 지울까요? 고객 정보도 함께 지워집니다.\n(휴지통에 30일 보관)`;
  return `${what}를 지울까요? 휴지통에 30일 보관됩니다.${kept ? `\n(이 고객의 다른 메모 ${kept}개와 고객 정보는 남습니다)` : ""}`;
}

/** 빈 메모 닫을 때: 휴지통에도 남기지 않고 바로 지움 (숨형 요청). 고객의 마지막 메모를 비워서 닫은 것이면 고객과 함께 휴지통으로 */
export async function removeEmptyNote(id: number): Promise<void> {
  const n = await getNote(id);
  if (n && !(n.body ?? "").trim() && (await splitForDelete([id])).last.length) return void (await deleteNotes([id]));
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

/** 대시보드가 이 고객의 자리로 보는 메모 (customerBoards와 같은 기준). 보드에 없으면 가장 새 메모 */
export async function placeNote(cid: number): Promise<Note | null> {
  const r = await db().select<Note[]>(
    "SELECT * FROM notes WHERE customer_id = $1 AND board_id IS NOT NULL ORDER BY updated_at DESC, id DESC LIMIT 1",
    [cid],
  );
  return r[0] ?? (await noteOfCustomer(cid));
}

/** 영업 대시보드에서 고객을 다른 진행 상태·목록으로 옮김 (12-24 숨형). 진행 보드에서 메모를 옮기는 것과 같음 */
export async function moveCustomer(cid: number, boardId: number): Promise<void> {
  const n = await placeNote(cid);
  if (!n) throw new Error("이 고객의 메모가 없습니다");
  await moveNoteTo(n.id, boardId);
}

/** 메모 하나를 칸으로 옮기고, 고객 메모면 고객 진행 상태도 그 칸에 맞춤 */
export async function moveNoteTo(noteId: number, boardId: number): Promise<void> {
  await moveNote(noteId, boardId);
  const cid = (await getNote(noteId))?.customer_id;
  if (cid == null) return;
  // 보드에 없는 더 새 메모가 있는 고객은 syncNote가 상태를 바꾸지 않으므로 여기서 맞춤
  const [b, c] = [await getBoard(boardId), await getCustomer(cid)];
  if (b?.status && c && c.status !== b.status)
    await updateCustomer(cid, { status: b.status, sub_status: b.title, report_text: "", changed_at: today() });
}

/** 같은 고객인데 따로 생긴 두 고객을 하나로 (12-28 숨형). dropId의 메모·이력·서류 기록을 keepId로 옮기고,
 *  keepId에 비어 있는 칸은 dropId 값으로 채우고, 특이사항은 이어 붙임. dropId는 휴지통으로(30일 되살리기).
 *  그 뒤 가장 새 메모로 고객 정보를 다시 읽음. 같은 고객으로 묶인 메모는 다시 갈라지지 않음(syncNote는 연결된 고객을 그대로 씀) */
export async function mergeCustomers(keepId: number, dropId: number): Promise<void> {
  if (keepId === dropId) throw new Error("같은 고객입니다");
  const [keep, drop] = [await getCustomer(keepId), await getCustomer(dropId)];
  if (!keep || !drop) throw new Error("고객을 찾을 수 없습니다");
  await db().execute("UPDATE notes SET customer_id = $1 WHERE customer_id = $2", [keepId, dropId]);
  await db().execute("UPDATE history SET customer_id = $1 WHERE customer_id = $2", [keepId, dropId]);
  await db().execute("UPDATE doc_files SET customer_id = $1 WHERE customer_id = $2", [keepId, dropId]);
  await db().execute("UPDATE folder_moves SET customer_id = $1 WHERE customer_id = $2", [keepId, dropId]);
  const patch: Record<string, unknown> = {};
  const skip = new Set(["id", "created_at", "updated_at", "remark", "manual", "memo"]);
  for (const [k, v] of Object.entries(drop)) {
    if (skip.has(k) || typeof v !== "string" || !v.trim()) continue;
    if (typeof (keep as unknown as Record<string, unknown>)[k] === "string" && !String((keep as unknown as Record<string, unknown>)[k]).trim()) patch[k] = v;
  }
  const r1 = (keep.remark || "").trim();
  const r2 = (drop.remark || "").trim();
  if (r2 && !r1.includes(r2)) patch.remark = r1 ? `${r1}\n${r2}` : r2;
  if (Object.keys(patch).length) await updateCustomer(keepId, patch as Partial<Customer>);
  await trashCustomer(dropId); // 메모·이력을 옮긴 뒤라 고객 칸만 휴지통으로 (한도는 메모에서 다시 만듦)
  const newest = await db().select<{ id: number }[]>("SELECT MAX(id) AS id FROM notes WHERE customer_id = $1", [keepId]);
  if (newest[0]?.id != null) await syncNote(newest[0].id);
}

/** 스티커 메모 검색 (12-24 숨형): 띄어 쓴 낱말이 모두 든 메모. 숫자만 쓴 낱말은 하이픈·띄어쓰기를 빼고 비교(전화번호) */
export function noteMatches(body: string, q: string): boolean {
  const low = body.toLowerCase();
  const digits = body.replace(/\D/g, "");
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => low.includes(w) || (/^[\d-]+$/.test(w) && w.replace(/\D/g, "").length >= 3 && digits.includes(w.replace(/\D/g, ""))));
}

export async function searchNotes(q: string): Promise<Note[]> {
  const all = await db().select<Note[]>("SELECT * FROM notes ORDER BY updated_at DESC, id DESC");
  return all.filter((n) => noteMatches(n.body, q));
}

/* ---------- 메모 → 고객 정보 자동 정리 ---------- */

/** 한도: 메모에 한도가 있으면 메모 기준으로 다시 만듦. 돌려주는 값: 바뀌었는지 */
async function saveQuotes(cid: number, parsed: Parsed): Promise<boolean> {
  if (!parsed.quotes.length) return false;
  const cur = await listQuotes(cid);
  const same =
    cur.length === parsed.quotes.length &&
    cur.every((q, i) => ["lender", "rank", "ltv", "limit_amt", "available", "rate"].every((k) => (q as never)[k] === (parsed.quotes[i] as never)[k]));
  if (same) return false;
  await db().execute("DELETE FROM quotes WHERE customer_id = $1", [cid]);
  for (const q of parsed.quotes)
    await db().execute(
      "INSERT INTO quotes (customer_id, lender, rank, ltv, limit_amt, available, rate, src) VALUES ($1,$2,$3,$4,$5,$6,$7,'note')",
      [cid, q.lender, q.rank, q.ltv, q.limit_amt, q.available, q.rate],
    );
  return true;
}

/** 한도 읽는 방법이 바뀐 뒤 처음 켤 때 한 번: 모든 고객의 한도를 가장 새 메모에서 다시 읽음 */
export async function refreshQuotes(): Promise<void> {
  const rows = await db().select<{ cid: number; body: string }[]>(
    "SELECT customer_id AS cid, body FROM notes WHERE id IN (SELECT MAX(id) FROM notes WHERE customer_id IS NOT NULL GROUP BY customer_id)",
  );
  for (const r of rows) await saveQuotes(r.cid, parseNote(r.body));
}

/** 이름을 "용도증빙"·"용증"으로 잘못 읽었던 고객을 메모에서 다시 읽음 (읽는 방법이 바뀐 뒤 처음 켤 때 한 번) */
export async function refreshProofNames(): Promise<void> {
  const rows = await db().select<{ id: number }[]>(
    "SELECT MAX(n.id) AS id FROM notes n JOIN customers c ON c.id = n.customer_id WHERE c.name IN ('용도증빙', '용증') GROUP BY c.id",
  );
  for (const r of rows) await syncNote(r.id);
}

/** 메모에서 읽어 고객 정보에 넣는 칸들 (고객 화면 "메모에서 읽은 정보"에서 직접 고칠 수 있는 칸) */
export function memoFields(p: Parsed, aliases: AliasMap) {
  return {
    name: p.name,
    ownership: [p.role, p.ownership].filter(Boolean).join(" · "),
    rrn: p.rrn,
    phone: p.phone,
    carrier: p.carrier,
    nice: p.nice,
    kcb: p.kcb,
    provider: p.providers.join(", "), // 담제 = 둘째·셋째 줄 사람
    partner: p.partner,
    // 소개자(래퍼) = "○○ 팀장 소개". 따로 안 적었으면 접수자(첫 줄 괄호 = partner)가 소개자이기도 함 (12-22 숨형)
    wrapper: p.referrer || p.partner,
    addr_jibun: p.addr_jibun,
    addr_road: p.addr_road,
    kb_price: p.kb_price,
    area: p.area,
    households: p.households,
    built_year: p.built_year,
    existing_loans: p.existing_loans,
    lender: pickLender(p, aliases),
    received_at: p.received_at,
  };
}

/** 직접 고친 칸 하나를 메모에 적힌 값으로 되돌림 */
export async function resetManual(customerId: number, key: string): Promise<void> {
  const c = await getCustomer(customerId);
  if (!c) return;
  const mine = manualKeys(c);
  mine.delete(key);
  const patch: Record<string, unknown> = { manual: JSON.stringify([...mine]) };
  if (key === "funded_at" || key === "deal_amt") patch[key] = "";
  else {
    const n = await db().select<{ body: string }[]>("SELECT body FROM notes WHERE customer_id = $1 ORDER BY id DESC LIMIT 1", [customerId]);
    if (n[0]) {
      const p = parseNote(n[0].body);
      const read = memoFields(p, await loadAliases()) as Record<string, string>;
      patch[key] = key === "name" ? read.name || c.name : read[key];
      if (key === "wrapper") {
        patch.referrer = p.referrer;
        if (!p.referrer && mine.has("partner")) patch.wrapper = c.partner;
      }
      if (key === "partner" && !p.referrer && !mine.has("wrapper")) patch.wrapper = read.partner;
    }
  }
  await updateCustomer(customerId, patch as Partial<Customer>);
}

/** 메모를 읽어 고객 목록·대시보드에 반영. 고객 이름을 못 읽으면 아무것도 바꾸지 않음 */
export async function syncNote(noteId: number, aliases?: AliasMap): Promise<{ parsed: Parsed; customer: Customer | null }> {
  const note = await getNote(noteId);
  // 번호가 0보다 작은 메모 = 메모장에서 가져온 옛 메모 (notepad.ts) → 그 메모를 적은 때 기준으로 날짜를 읽음
  const parsed = parseNote(note?.body ?? "", note && note.id < 0 ? new Date(note.created_at.replace(" ", "T")) : undefined);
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

  const patch: Partial<Customer> = { tag: parsed.tag, memo: note.body };
  const mine = manualKeys(old);
  const read = memoFields(parsed, aliases ?? (await loadAliases()));
  // 소개자를 따로 안 적은 메모는 접수자가 소개자. 접수자를 직접 고쳤으면 고친 이름을 따름
  if (mine.has("partner") && !parsed.referrer) read.wrapper = old!.partner;
  // 메모에서 못 읽은 칸과 숨형이 직접 고친 칸은 그대로 둠
  for (const [k, v] of Object.entries(read)) if (v && !mine.has(k)) (patch as Record<string, unknown>)[k] = v;
  if (parsed.referrer && !mine.has("wrapper")) patch.referrer = parsed.referrer;
  if (parsed.partner && !old?.relation) patch.relation = "거래처";
  if (Object.keys(parsed.checks).length) {
    const ck = parseChecklist(old?.checklist ?? "{}");
    for (const k of CHECK_ITEMS) if (parsed.checks[k]) ck[k] = parsed.checks[k];
    patch.checklist = JSON.stringify(ck);
  }
  if (board) {
    patch.sub_status = board.title;
    if (board.status && board.status !== old?.status) {
      patch.status = board.status;
      patch.report_text = ""; // 칸이 바뀌면 전에 직접 고친 보고 문구는 지움
      patch.changed_at = today();
    }
  } else if (old && note.customer_id !== cid && noteId > 0 && old.status !== statuses()[statuses().length - 1] && !(await customerBoards()).has(old.id)) {
    // 보류·취소·자서예정으로 정리해 둔(보드 칸에는 없는) 고객에게 새 메모가 생기면 다시 시작한 건 → 처음 상태로
    patch.status = statuses()[0];
    patch.changed_at = today();
  }

  if (cid) await updateCustomer(cid, patch);
  else {
    if (!patch.status) patch.status = statuses()[0];
    cid = await insertCustomer(patch);
  }
  if (note.customer_id !== cid) await updateNote(noteId, { customer_id: cid });

  await saveQuotes(cid, parsed);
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
  if (p.proof) parts.push(p.proof === "대상" ? "용도증빙" : `용도증빙 ${p.proof}`);
  if (p.role) parts.push(p.role);
  if (p.rrn) parts.push(p.rrn.slice(0, 6));
  if (p.phone) parts.push("☎ " + p.phone.slice(-4));
  if (p.lender) parts.push(p.lender);
  if (p.received_at) parts.push("접수 " + shortDate(p.received_at));
  if (p.quotes.length) parts.push(`한도 ${p.quotes.length}`);
  const red = p.quotes.find((q) => q.reduced);
  if (red) parts.push(`감액승인 ${red.limit_amt}`);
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
  if ((c.wrapper || c.referrer) && c.wrapper !== c.partner) lines.push(c.wrapper || c.referrer.replace(/\s*소개.*$/, ""));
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

/** 첫 줄에 "(소개자 / 진행자)"라고 쓴 고객의 접수자·소개자와, 비어 있는 신용점수를 메모에서 다시 읽음 (읽는 방법이 바뀐 뒤 처음 켤 때 한 번).
 *  다른 칸·진행 상태·바뀐 날은 건드리지 않음 */
export async function refreshIntroPairs(): Promise<void> {
  const rows = await db().select<{ cid: number; body: string; nice: string; kcb: string; manual: string }[]>(
    `SELECT n.customer_id AS cid, n.body AS body, c.nice AS nice, c.kcb AS kcb, c.manual AS manual FROM notes n JOIN customers c ON c.id = n.customer_id
     WHERE n.id = (SELECT MAX(id) FROM notes WHERE customer_id = n.customer_id)`,
  );
  for (const r of rows) {
    const p = parseNote(r.body);
    const mine = manualKeys(r);
    if (!mine.has("partner") && !mine.has("wrapper") && /\([^)]*\/[^)]*\)/.test(firstLine(r.body)) && p.partner && p.referrer)
      await db().execute("UPDATE customers SET partner = $1, referrer = $2, wrapper = $2 WHERE id = $3", [p.partner, p.referrer, r.cid]);
    if (!mine.has("nice") && !mine.has("kcb") && !r.nice && !r.kcb && (p.nice || p.kcb))
      await db().execute("UPDATE customers SET nice = $1, kcb = $2 WHERE id = $3", [p.nice, p.kcb, r.cid]);
  }
}

/** 모든 고객의 진행 금융사만 메모에서 다시 읽음 (금융사 통일표를 바꿨을 때, 읽는 방법이 바뀐 뒤 처음 켤 때).
 *  다른 칸·진행 상태·바뀐 날은 건드리지 않음. 돌려주는 값: 바뀐 고객 수 */
export async function refreshLenders(): Promise<number> {
  const aliases = await loadAliases();
  // 고객마다 가장 새 메모 (고객 정보는 가장 새 메모 기준)
  const rows = await db().select<{ cid: number; body: string; lender: string; manual: string }[]>(
    `SELECT n.customer_id AS cid, n.body AS body, c.lender AS lender, c.manual AS manual FROM notes n JOIN customers c ON c.id = n.customer_id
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
    if (manualKeys(r).has("lender")) continue; // 직접 고친 금융사는 그대로
    const l = pickLender(parseNote(r.body), aliases);
    // 예전에 "변경" 같은 낱말을 금융사로 잘못 읽어 둔 것은 지움 (12-28 숨형)
    if (!l && r.lender && notLender(r.lender)) {
      await db().execute("UPDATE customers SET lender = '' WHERE id = $1", [r.cid]);
      changed++;
      continue;
    }
    if (l && l !== r.lender) {
      await db().execute("UPDATE customers SET lender = $1 WHERE id = $2", [l, r.cid]);
      changed++;
    }
  }
  return changed;
}
