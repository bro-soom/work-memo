/* 메모장 가져오기 (숨형 12-23): 윈도우 메모장 파일(.txt) 하나에 쌓아 둔 고객들을 고객마다 나눠 스티커 메모로 옮김. 원본은 읽기만 함.
 * - 고객 경계 = ■■■■■■ / @@@@@@ 같은 줄. 고객 안의 ㅡㅡㅡ 아래에 쌓인 지난 건은 Smemo처럼 건마다 메모를 나눔
 * - 옛 자료이므로 프로그램에 이미 있는 고객은 정보를 바꾸지 않고 지난 메모로만 붙임.
 *   고객 정보는 '번호가 가장 큰 메모' 기준이라, 가져온 메모에는 날짜순으로 0보다 작은 번호를 줌 (늘 프로그램에서 쓴 메모보다 옛 메모)
 * - 진행 보드에는 넣지 않음
 * - 다시 가져오면 이미 가져온 글은 건너뛰고, 파일에서 고친 글만 고침 (프로그램에서 고친 메모는 건드리지 않음) */
import { getDb, getSetting, setSetting, updateCustomer } from "./db";
import { getNote, syncNote, updateNote } from "./notes-db";
import { trashNote } from "./trash";
import { parseNote } from "./parse";
import type { Parsed } from "./parse";
import { colorForKind, loadAliases } from "./lender";
import { cellDate, isFunded, matchRoster, readRoster, remarkFunded, rosterFields, rosterRows } from "./roster";
import type { Match, Roster } from "./roster";
import { cleanText, colorOfRound, editedHere, hashOf, idsOf, localTime, pyoDate, splitRounds } from "./smemo";
import type { Tracked } from "./smemo";
import { statuses, today } from "./types";

const db = () => getDb();
const MINE = "file LIKE 'txt:%'";

/* ---------- 파일 읽기 ---------- */

/** 메모장 저장 방식(UTF-8 · UTF-16 · ANSI(한글 윈도우))을 알아내 글자로 바꿈 */
export function decodeText(b: Uint8Array): string {
  const as = (enc: string, fatal = false) => new TextDecoder(enc, { fatal }).decode(b);
  if (b[0] === 0xff && b[1] === 0xfe) return as("utf-16le");
  if (b[0] === 0xfe && b[1] === 0xff) return as("utf-16be");
  if (b.subarray(0, 4000).includes(0)) return as("utf-16le");
  try {
    return as("utf-8", true);
  } catch {
    return as("euc-kr");
  }
}

/* ---------- 고객마다 나누기 ---------- */

/** 같은 기호만 10개 넘게 이어진 줄. ㅡ·-·= 같은 가로줄은 고객 안에서도 쓰므로 뺌 (splitRounds에서 봄) */
const EDGE = /^\s*([^\p{L}\p{N}\s─━\-=_~])\1{9,}\s*$/u;

/** 파일 글 → 고객마다 한 덩이. ■·@ 줄은 늘 경계, 다른 기호 줄(↓↓↓ 등)은 바로 아래가 고객 첫 줄일 때만 경계 */
export function splitBlocks(text: string): string[] {
  const lines = cleanText(text).split("\n");
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const ch = lines[i].match(EDGE)?.[1];
    if (!ch) continue;
    if (ch !== "■" && ch !== "@") {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j >= lines.length || !parseNote(lines[j]).isCustomer) continue;
    }
    out.push(lines.slice(start, i).join("\n"));
    start = i + 1;
  }
  out.push(lines.slice(start).join("\n"));
  return out
    .map(cleanText)
    .filter((s) => s.trim())
    .flatMap(splitPeople);
}

/** ㅡㅡㅡ 아래가 지난 건이 아니라 전화번호까지 따로 있는 다른 사람이면 다른 고객으로 나눔 */
function splitPeople(block: string): string[] {
  if (readRoster(block)) return [block]; // 고객관리 엑셀에서 옮긴 글은 한 사람씩 이미 나뉘어 있음
  const rounds = splitRounds(block);
  const out: string[][] = [];
  let head: Parsed | null = null;
  for (const r of rounds) {
    const p = parseNote(r);
    const other = head && p.name !== head.name && !!p.phone && !!head.phone && p.phone !== head.phone;
    if (!head || other) {
      out.push([r]);
      head = p;
    } else out[out.length - 1].push(r);
  }
  return out.length < 2 ? [block] : out.map((rs) => rs.join("\n" + "ㅡ".repeat(20) + "\n"));
}

/* ---------- 미리보기 ---------- */

interface Round {
  body: string;
  day: string; // 그 건의 마지막 이력 날짜 (없으면 파일에서 바로 앞 고객의 날짜)
}
interface Item {
  key: string;
  hash: string;
  rounds: Round[]; // 새 건 → 옛 건
  customer: boolean;
  prev: Tracked | null;
  roster: Roster | null; // 고객관리 엑셀에서 옮긴 글
}
/** 고객관리 엑셀 글 가운데 이미 프로그램에 있는 (것 같은) 고객 */
export interface Overlap {
  item: Item;
  name: string;
  match: Match;
  /** 넣을 곳: 고객 번호 / "new" 새 고객 / "" 넣지 않음 */
  to: number | "new" | "";
  /** 엑셀 셀 메모도 지난 메모로 붙일지 (처음엔 특이사항만) */
  withMemo: boolean;
  hasMemo: boolean;
}
export interface TextPlan {
  overlaps: Overlap[];
  /** 이미 가져온 엑셀 고객 가운데 반응도가 비어 있어 채울 고객 (12-30 숨형) */
  reactions: { id: number; value: number }[];
  files: string[];
  total: number; // 나눈 덩이
  customer: number;
  other: string[]; // 고객으로 못 알아본 글의 첫 줄
  known: number; // 가져올 것 중 이미 프로그램에 있는 고객 (지난 메모로 붙임)
  noDate: number; // 가져올 것 중 날짜를 못 찾은 글
  fresh: number;
  changed: number;
  same: number; // 이미 가져온 글·프로그램에 똑같은 메모가 있는 글·파일 안에서 겹치는 글
  editedHere: number;
  notes: number;
  items: Item[];
}

const digits = (s: string) => s.replace(/\D/g, "");
/** 같은 고객을 찾는 열쇠: 이름+휴대폰, 이름+식별번호 13자리 */
function keysOf(c: { name: string; phone: string; rrn: string }): string[] {
  const out: string[] = [];
  if (!c.name) return out;
  if (digits(c.phone).length >= 10) out.push(`${c.name}|p${digits(c.phone)}`);
  if (/^\d{6}-\d{7}$/.test(c.rrn)) out.push(`${c.name}|r${digits(c.rrn)}`);
  return out;
}

async function customerIndex(): Promise<Map<string, number>> {
  const rows = await db().select<{ id: number; name: string; phone: string; rrn: string }[]>("SELECT id, name, phone, rrn FROM customers ORDER BY id DESC");
  const m = new Map<string, number>();
  for (const c of rows) for (const k of keysOf(c)) m.set(k, c.id);
  return m;
}
const findIn = (m: Map<string, number>, p: Parsed) => keysOf(p).map((k) => m.get(k)).find((v) => v !== undefined);

/** 엑셀에서 만든 머리줄 말고 셀 메모가 있는 글인지 (만든 머리줄은 몇 줄뿐) */
const hasCellMemo = (r: Roster) => r.memo.split("\n").filter((l) => l.trim()).length > 4;

const dayOf = (ms: number) => localTime(new Date(ms)).slice(0, 10);

export async function scanText(files: { name: string; mtime: number; bytes: Uint8Array }[]): Promise<TextPlan> {
  const plan: TextPlan = { files: files.map((f) => f.name), total: 0, customer: 0, other: [], known: 0, noDate: 0, fresh: 0, changed: 0, same: 0, editedHere: 0, notes: 0, items: [], overlaps: [], reactions: [] };
  const tracked = await db().select<Tracked[]>(`SELECT * FROM smemo_files WHERE ${MINE}`);
  const done = new Set(tracked.map((t) => t.hash));
  const have = new Set((await db().select<{ body: string }[]>("SELECT body FROM notes")).map((n) => hashOf(cleanText(n.body))));
  const index = await customerIndex();
  let rows: Awaited<ReturnType<typeof rosterRows>> | null = null;
  const added = await loadRemarks();
  const notesOf = new Map(tracked.map((t) => [t.hash, idsOf(t)]));
  const seen = new Set<string>();
  for (const f of files) {
    const blocks = splitBlocks(decodeText(f.bytes)).map((text) => ({ text, hash: hashOf(text) }));
    const inFile = new Set(blocks.map((b) => b.hash));
    // 파일 이름에 붙인 날짜("… update 26.01.21.txt")가 바뀌어도 같은 파일로 봄
    const fkey = hashOf(f.name.replace(/\.[^.]*$/, "").replace(/[\d.\s_()\-]/g, ""));
    // 가져온 뒤 파일에서 사라진 글 = 고친 글일 수 있음 → 첫 줄이 같으면 그 글을 고침
    const gone = new Map<string, Tracked[]>();
    for (const t of tracked) {
      const [, fk, head] = t.file.split(":");
      if (fk !== fkey || inFile.has(t.hash) || !idsOf(t).length) continue;
      gone.set(head, [...(gone.get(head) ?? []), t]);
    }
    const last = dayOf(f.mtime || Date.now());
    let near = ""; // 바로 앞 고객의 날짜
    for (const b of blocks) {
      plan.total++;
      const base = new Date((near || last) + "T00:00:00");
      const roster = readRoster(b.text);
      let bodies = splitRounds(roster ? roster.memo : b.text);
      // 엑셀 셀 메모는 같은 고객 이름으로 시작하는 지난 건만 나눔 (구분선 아래 계좌·체크리스트 줄은 한 메모로 둠)
      if (roster && bodies.some((x) => parseNote(x).name !== parseNote(bodies[0]).name)) bodies = [roster.memo];
      if (roster) bodies[0] += `\n\n${"ㅡ".repeat(20)}\n${roster.info}`;
      const rounds = bodies.map((body) => {
        const day = parseNote(body, base).history.map((h) => h.date).filter((d) => d >= "2010" && d <= last).sort().pop() ?? "";
        return { body, day };
      });
      const p = parseNote(rounds[0].body, base);
      if (p.isCustomer) plan.customer++;
      const first = b.text.split("\n").find((l) => l.trim())!.trim();
      if (!p.isCustomer) plan.other.push(first);
      const noDate = !rounds.some((r) => r.day);
      // 날짜 없는 건: 같은 고객의 다음(더 새) 건 → 바로 앞 고객 → 파일 날짜
      let d = rounds.find((r) => r.day)?.day || (roster && cellDate(roster, "작성일")) || near || last;
      for (const r of rounds) d = r.day ||= d;
      near = rounds[0].day;

      if (seen.has(b.hash) || done.has(b.hash) || (rounds.length === 1 && have.has(b.hash))) {
        plan.same++;
        // 전에 특이사항만 넣은 고객: 그때 넣은 고객을 다시 찾아 빈 반응도를 채움
        const value = roster && !seen.has(b.hash) && done.has(b.hash) ? reactionOf(roster) : 0;
        if (roster && value) {
          const list = matchRoster(roster, p, (rows ??= await rosterRows()));
          const id = await importedTo(notesOf.get(b.hash) ?? [], roster, list, added);
          if (id !== null && !(await reactionNow(id))) plan.reactions.push({ id, value });
        }
        seen.add(b.hash);
        continue;
      }
      seen.add(b.hash);
      const head = hashOf(first);
      if (roster) {
        const item: Item = { key: `txt:${fkey}:${head}:${b.hash}`, hash: b.hash, rounds, customer: p.isCustomer, prev: null, roster };
        const match = matchRoster(roster, p, (rows ??= await rosterRows()));
        if (match.list.length) plan.overlaps.push({ item, name: p.name, match, to: match.auto ?? "", withMemo: false, hasMemo: hasCellMemo(roster) });
        else {
          plan.fresh++;
          plan.notes += rounds.length;
          plan.items.push(item);
        }
        continue;
      }
      const olds = gone.get(head) ?? [];
      const prev = olds.shift() ?? null;
      if (prev && (await editedHere(prev))) {
        plan.editedHere++;
        continue;
      }
      if (prev) plan.changed++;
      else plan.fresh++;
      if (noDate) plan.noDate++;
      if (!prev && p.isCustomer && findIn(index, p) !== undefined) plan.known++;
      plan.notes += rounds.length;
      plan.items.push({ key: `txt:${fkey}:${head}:${b.hash}`, hash: b.hash, rounds, customer: p.isCustomer, prev, roster: null });
    }
  }
  return plan;
}

/* ---------- 가져오기 ---------- */

const DAY0 = Date.UTC(2000, 0, 1);
/** 날짜순으로 커지는 0보다 작은 번호의 첫 자리 (하루에 1만 개까지) */
const idBase = (day: string) => -1_000_000_000 + Math.round((Date.parse(day + "T00:00:00Z") - DAY0) / 86400000) * 10000;

const track = (it: Item, ids: number[]) =>
  db().execute("INSERT OR REPLACE INTO smemo_files (file, hash, note_ids, imported_at) VALUES ($1, $2, $3, datetime('now','localtime'))", [it.key, it.hash, JSON.stringify(ids)]);

export interface TextResult {
  items: number;
  notes: number;
  customers: number;
  remarks: number; // 특이사항을 덧붙인 고객
  reactions: number; // 반응도를 채운 고객
}

/** 특이사항 칸에 덧붙인 기록 (되돌리기용) */
interface AddedRemark {
  id: number;
  text: string;
}
const loadRemarks = async () => JSON.parse((await getSetting("notepad_remarks")) || "[]") as AddedRemark[];

/** 고객 화면 '특이사항' 칸에 덧붙임. 이미 같은 글이 있으면 그대로. 메모·고객 정보·정렬 순서는 바꾸지 않음 */
async function addRemark(id: number, text: string): Promise<boolean> {
  const c = (await db().select<{ remark: string }[]>("SELECT remark FROM customers WHERE id = $1", [id]))[0];
  if (!c || !text || c.remark.includes(text)) return false;
  // 도중에 멈춰도 지우기에서 빠지지 않게 먼저 적어 둠
  await setSetting("notepad_remarks", JSON.stringify([...(await loadRemarks()), { id, text }]));
  await db().execute("UPDATE customers SET remark = $1 WHERE id = $2", [c.remark.trim() ? c.remark.replace(/\s+$/, "") + "\n" + text : text, id]);
  return true;
}

const reactionOf = (r: Roster) => Number(rosterFields(r).reaction) || 0;
/** 지금 반응도 (0 = 비어 있음). 없는 고객이면 1을 돌려줘 채우지 않게 함 */
const reactionNow = async (id: number) => (await db().select<{ reaction: number }[]>("SELECT reaction FROM customers WHERE id = $1", [id]))[0]?.reaction ?? 1;

/** 전에 가져온 엑셀 글을 어느 고객에게 넣었는지: 붙인 메모 → 덧붙인 특이사항 기록 → 자동으로 찾은 고객. 확실하지 않으면 null */
async function importedTo(noteIds: number[], r: Roster, match: Match, added: AddedRemark[]): Promise<number | null> {
  for (const id of noteIds) {
    const n = await getNote(id);
    if (n?.customer_id) return n.customer_id;
  }
  const hit = match.list.filter((c) => r.remark && added.some((a) => a.id === c.id && a.text === r.remark));
  return hit.length === 1 ? hit[0].id : match.auto;
}

/** 비어 있는 반응도만 채움. 숨형이 고른 반응도는 그대로 */
async function fillReaction(id: number, value: number): Promise<boolean> {
  if (!value || (await reactionNow(id))) return false;
  const log = JSON.parse((await getSetting("notepad_reactions")) || "[]") as { id: number; value: number }[];
  await setSetting("notepad_reactions", JSON.stringify([...log, { id, value }]));
  await db().execute("UPDATE customers SET reaction = $1 WHERE id = $2", [value, id]);
  return true;
}

export async function importText(plan: TextPlan, onProgress?: (done: number, total: number) => void): Promise<TextResult> {
  const aliases = await loadAliases();
  const index = await customerIndex();
  const made = new Set(JSON.parse((await getSetting("notepad_customers")) || "[]") as number[]);
  const used = new Set((await db().select<{ id: number }[]>("SELECT id FROM notes WHERE id < 0")).map((r) => r.id));
  const doneStatus = statuses()[statuses().length - 1];
  let notes = 0;
  let customers = 0;
  let i = 0;
  // 새 글부터: 고객은 가장 새 글로 만들고, 옛 글은 붙이기만 함
  let remarks = 0;
  let reactions = 0;
  for (const x of plan.reactions) if (await fillReaction(x.id, x.value)) reactions++;
  const target = new Map<Item, Overlap>();
  for (const o of plan.overlaps) if (o.to !== "") target.set(o.item, o);
  const items = [...plan.items, ...target.keys()].sort((a, b) => b.rounds[0].day.localeCompare(a.rounds[0].day));
  for (const it of items) {
    onProgress?.(i++, items.length);
    let cid: number | undefined;
    const over = target.get(it);
    if (over && over.to !== "new") {
      cid = over.to as number;
      if (await addRemark(cid, it.roster!.remark)) remarks++;
      if (await fillReaction(cid, reactionOf(it.roster!))) reactions++;
      if (!over.withMemo) {
        await track(it, []);
        continue;
      }
      // 특이사항은 고객 칸에 넣었으므로 메모에는 셀 메모만
      it.rounds = it.rounds.map((r) => ({ ...r, body: readRoster(r.body)?.memo ?? r.body }));
    }
    if (it.prev) {
      // 파일에서 고친 글: 고객은 그대로 두고 메모만 새 글로 바꿈
      for (const id of idsOf(it.prev)) {
        const n = await getNote(id);
        if (!n) continue;
        cid ??= n.customer_id ?? undefined;
        await trashNote(id);
      }
    }
    const p = parseNote(it.rounds[0].body, new Date(it.rounds[0].day + "T00:00:00"));
    if (it.customer) cid ??= findIn(index, p);
    const ids: number[] = [];
    // 옛 건부터 넣어 새 건의 번호가 더 크게
    for (const r of [...it.rounds].reverse()) {
      let id = Math.max(idBase(r.day), (ids[ids.length - 1] ?? -Infinity) + 1);
      while (used.has(id)) id++;
      used.add(id);
      await db().execute("INSERT INTO notes (id, board_id, body, color, customer_id, created_at, updated_at) VALUES ($1, NULL, $2, $3, $4, $5, $5)", [
        id,
        r.body,
        (/자건/.test(it.roster?.cell("구분") ?? "") && colorForKind("자건")) || colorOfRound(r.body, aliases),
        cid ?? null,
        r.day + " 00:00:00",
      ]);
      ids.push(id);
    }
    notes += ids.length;
    const top = ids[ids.length - 1];
    // 고객 정보는 메모장에서 새로 만든 고객만 채움. 이미 있던 고객은 붙이기만 함
    if (it.customer && (cid === undefined || made.has(cid))) {
      const fresh = cid === undefined;
      const { customer } = await syncNote(top, aliases);
      if (customer) {
        cid = customer.id;
        const day = it.rounds[0].day + " 00:00:00";
        if (fresh) {
          customers++;
          made.add(cid);
          // 도중에 멈춰도 지우기에서 빠지지 않게 바로 적어 둠
          await setSetting("notepad_customers", JSON.stringify([...made]));
          for (const id of ids.slice(0, -1)) await updateNote(id, { customer_id: cid });
          await db().execute("UPDATE customers SET created_at = $1, folder_num = 0 WHERE id = $2", [day, cid]); // 옛 폴더가 따로 있는 고객
        }
        const newest = await db().select<{ m: number }[]>("SELECT MAX(id) AS m FROM notes WHERE customer_id = $1", [cid]);
        if (newest[0].m === top) {
          const pyo = p.history.map(pyoDate).filter(Boolean).sort().pop();
          if (pyo && pyo <= today()) await db().execute("UPDATE customers SET status = $1, changed_at = $2 WHERE id = $3", [doneStatus, pyo, cid]);
          if (fresh && it.roster) {
            await updateCustomer(cid, rosterFields(it.roster));
            // 기표금융사만 있고 기표일은 모르는 고객: 날짜 없이 기표 완료 (월 정산에는 안 잡힘)
            if (!pyo && isFunded(it.roster)) await db().execute("UPDATE customers SET status = $1, changed_at = $2 WHERE id = $3", [doneStatus, remarkFunded(it.roster), cid]);
          }
          await db().execute("UPDATE customers SET updated_at = $1 WHERE id = $2", [day, cid]);
        }
      }
    }
    if (cid !== undefined) for (const k of keysOf(p)) if (!index.has(k)) index.set(k, cid);
    if (it.prev) await db().execute("DELETE FROM smemo_files WHERE file = $1", [it.prev.file]);
    await track(it, ids);
  }
  onProgress?.(items.length, items.length);
  await setSetting("notepad_last", localTime(new Date()));
  return { items: items.length, notes, customers, remarks, reactions };
}

/* ---------- 되돌리기 ---------- */

export async function textImported(): Promise<{ items: number; notes: number; last: string }> {
  const rows = await db().select<Tracked[]>(`SELECT * FROM smemo_files WHERE ${MINE}`);
  return { items: rows.length, notes: rows.reduce((s, r) => s + idsOf(r).length, 0), last: (await getSetting("notepad_last")) || "" };
}

/** 메모장에서 가져온 메모와, 가져오면서 새로 생긴 고객(다른 메모가 없는 경우), 덧붙인 특이사항을 모두 지움. Smemo에서 가져온 것은 그대로 */
export async function undoText(): Promise<{ notes: number[]; customers: number }> {
  for (const a of (await loadRemarks()).reverse()) {
    const c = (await db().select<{ remark: string }[]>("SELECT remark FROM customers WHERE id = $1", [a.id]))[0];
    const at = c ? c.remark.lastIndexOf(a.text) : -1; // 숨형이 고쳐 쓴 특이사항은 그대로 둠
    if (at < 0) continue;
    const left = (c.remark.slice(0, at).replace(/\n$/, "") + c.remark.slice(at + a.text.length)).replace(/^\n/, "");
    await db().execute("UPDATE customers SET remark = $1 WHERE id = $2", [left, a.id]);
  }
  await setSetting("notepad_remarks", "[]");
  for (const x of JSON.parse((await getSetting("notepad_reactions")) || "[]") as { id: number; value: number }[])
    await db().execute("UPDATE customers SET reaction = 0 WHERE id = $1 AND reaction = $2", [x.id, x.value]);
  await setSetting("notepad_reactions", "[]");
  const ids = (await db().select<Tracked[]>(`SELECT * FROM smemo_files WHERE ${MINE}`)).flatMap(idsOf);
  for (const id of ids) await db().execute("DELETE FROM notes WHERE id = $1", [id]);
  let customers = 0;
  for (const cid of JSON.parse((await getSetting("notepad_customers")) || "[]") as number[]) {
    const left = await db().select<{ n: number }[]>("SELECT COUNT(*) AS n FROM notes WHERE customer_id = $1", [cid]);
    if (left[0].n) continue;
    await db().execute("DELETE FROM quotes WHERE customer_id = $1", [cid]);
    await db().execute("DELETE FROM history WHERE customer_id = $1", [cid]);
    const r = await db().execute("DELETE FROM customers WHERE id = $1", [cid]);
    if (r.rowsAffected) customers++;
  }
  await db().execute(`DELETE FROM smemo_files WHERE ${MINE}`);
  await setSetting("notepad_customers", "[]");
  return { notes: ids, customers };
}
