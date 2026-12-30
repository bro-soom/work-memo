// 받은 서류 자동 정리: 다운로드 폴더에 새로 들어온 서류를 파일 이름 맨 앞의 고객 이름으로 찾아 고객 폴더로 옮김
// 파일 이름 예: "김수민 부가세.pdf", "김수민 소금원.pdf", "김수민 사업자.pdf"
import { invoke } from "@tauri-apps/api/core";
import { getDb, getSetting, setSetting, getCustomer } from "./db";
import { canAutoCreate, createFolder, docRetryDue, inTurn, locateFolder, SWEEP } from "./folders";
import type { Customer } from "./types";

const db = () => getDb();

export interface DocFile {
  id: number;
  name: string;
  src_path: string;
  dest_path: string;
  file_key: string;
  customer_id: number | null;
  state: "moved" | "pending" | "undone" | "ignored";
  reason: string;
  at: string;
}

export async function docSettings(): Promise<{ on: boolean; dir: string; since: number }> {
  const on = (await getSetting("doc_auto")) === "1";
  const dir = (await getSetting("doc_dir")) || (await invoke<string>("default_downloads_dir"));
  const since = Number((await getSetting("doc_since")) || "0");
  return { on, dir, since };
}

/** 켜는 순간부터 들어온 서류만 옮김 (다운로드 폴더에 원래 있던 파일은 건드리지 않음) */
export async function setDocAuto(on: boolean): Promise<void> {
  await setSetting("doc_auto", on ? "1" : "0");
  if (on) await startFrom((await docSettings()).dir);
}

/** 이 폴더를 지금부터 지켜봄: 원래 있던 파일은 옮기지 않음 */
async function startFrom(dir: string): Promise<void> {
  await setSetting("doc_since", String(Date.now()));
  await setSetting("doc_since_dir", dir);
}

export async function setDocDir(dir: string): Promise<void> {
  await setSetting("doc_dir", dir.trim());
  if ((await getSetting("doc_since_dir")) !== dir.trim()) await startFrom(dir.trim());
}

/** 파일 이름 맨 앞 이름 */
export function leadName(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const tok = stem.split(/[\s_\-()[\].,]+/).find(Boolean) ?? "";
  return /^[가-힣]{2,5}$/.test(tok) ? tok : "";
}

/** 연결된 폴더가 없어 숨형이 [번호 붙은 새 폴더 만들기]를 눌러야 하는 고객 */
export const NO_FOLDER = "nofolder:";

/** make: 폴더가 없으면 새로 만듦 (기존 고객은 옛 폴더가 따로 있을 수 있어 눌렀을 때만) */
async function customerFolder(c: Customer, make: boolean): Promise<string> {
  const at = await locateFolder(c);
  if (at) return at;
  if (make || canAutoCreate(c)) return createFolder(c);
  throw NO_FOLDER + c.id;
}

function join(dir: string, name: string): string {
  return dir.replace(/[\\/]+$/, "") + (dir.includes("/") && !dir.includes("\\") ? "/" : "\\") + name;
}

/** 한 서류를 고객 폴더로 옮기고 기록 */
export async function moveDocTo(src: string, name: string, key: string, c: Customer, rowId?: number, make = false): Promise<void> {
  const dir = await customerFolder(c, make);
  const [dest] = await invoke<[string, number]>("move_file", { from: src, to: join(dir, name) });
  if (rowId)
    await db().execute("UPDATE doc_files SET state='moved', dest_path=$1, customer_id=$2, reason='', at=datetime('now','localtime') WHERE id=$3", [dest, c.id, rowId]);
  else
    await db().execute("INSERT INTO doc_files (name, src_path, dest_path, file_key, customer_id, state) VALUES ($1,$2,$3,$4,$5,'moved')", [
      name,
      src,
      dest,
      key,
      c.id,
    ]);
}

let busy = false;
interface Found {
  name: string;
  path: string;
  mtime: number;
}
const keyOf = (f: Found) => f.path + "|" + f.mtime;

/** 폴더를 막 만든 고객: 그전에 받아 둔 서류도 모두 옮김 (12-30 숨형). 자동 정리를 켜기 전에 받은 것도 포함.
 *  동명이인은 그대로 두어 숨형이 고르고, 무시했거나 되돌린 서류는 다시 옮기지 않음 */
async function sweepNew(dir: string): Promise<number> {
  const marks = await db().select<{ key: string }[]>(`SELECT key FROM settings WHERE key LIKE '${SWEEP}%'`);
  if (!marks.length) return 0;
  const files = await invoke<Found[]>("list_new_files", { dir, since: 0 });
  let n = 0;
  for (const m of marks) {
    const c = await getCustomer(Number(m.key.slice(SWEEP.length)));
    let later = false;
    if (c && (await customersNamed(c.name)).length === 1)
      for (const f of files) {
        if (leadName(f.name) !== c.name) continue;
        if (Date.now() - f.mtime < 2000) {
          later = true;
          continue;
        }
        const row = (await db().select<DocFile[]>("SELECT * FROM doc_files WHERE file_key = $1 ORDER BY id DESC LIMIT 1", [keyOf(f)]))[0];
        if (row && (row.state !== "pending" || row.reason === "undone")) continue;
        try {
          await moveDocTo(f.path, f.name, keyOf(f), c, row?.id);
          n++;
        } catch {
          later = true; // 열려 있는 파일 등은 다음 확인 때 다시
        }
      }
    if (!later) await db().execute("DELETE FROM settings WHERE key = $1", [m.key]);
  }
  return n;
}

/** 고객을 등록하기 전에 받아 "고객을 못 찾음"으로 남은 서류: 이제 그 이름의 고객이 한 명 있으면 옮김 (12-30) */
async function retryNoMatch(files: Found[]): Promise<number> {
  const here = new Set(files.map(keyOf));
  const rows = (await db().select<DocFile[]>("SELECT * FROM doc_files WHERE state='pending' AND reason='nomatch'")).filter((r) => leadName(r.name) && here.has(r.file_key));
  if (!rows.length) return 0;
  const names = [...new Set(rows.map((r) => leadName(r.name)))];
  const custs = await db().select<{ id: number; name: string }[]>(`SELECT id, name FROM customers WHERE name IN (${names.map((_, i) => `$${i + 1}`).join(",")})`, names);
  let n = 0;
  for (const r of rows) {
    const same = custs.filter((c) => c.name === leadName(r.name));
    if (!same.length) continue;
    try {
      if (same.length > 1) await db().execute("UPDATE doc_files SET reason = $1 WHERE id = $2", ["dup:" + same[0].name, r.id]);
      else await moveDocManualNow(r.id, same[0].id, false);
      n++;
    } catch {
      /* 옮기지 못하면 그대로 둠 */
    }
  }
  return n;
}

/** 다운로드 폴더 한 번 살펴보기. 돌려주는 값: 새로 처리한 파일 수 */
export async function scanDownloads(): Promise<number> {
  if (busy) return 0;
  busy = true;
  return inTurn(async () => {
    const s = await docSettings();
    if (!s.on || !s.dir) return 0;
    // 지켜볼 폴더가 바뀌었으면(기본값이 바뀐 때도) 그 폴더는 지금부터
    if ((await getSetting("doc_since_dir")) !== s.dir) {
      await startFrom(s.dir);
      return 0;
    }
    const files = await invoke<Found[]>("list_new_files", { dir: s.dir, since: s.since });
    let n = 0;
    for (const f of files) {
      const key = keyOf(f);
      const seen = await db().select<{ n: number }[]>("SELECT COUNT(*) AS n FROM doc_files WHERE file_key = $1", [key]);
      if (seen[0].n) continue;
      // 내려받는 중인 파일은 다음 번에 (2초 안에 바뀐 파일)
      if (Date.now() - f.mtime < 2000) continue;
      const nm = leadName(f.name);
      const found = nm ? await db().select<Customer[]>("SELECT * FROM customers WHERE name = $1 ORDER BY id", [nm]) : [];
      n++;
      if (found.length === 1) {
        try {
          await moveDocTo(f.path, f.name, key, found[0]);
        } catch (e) {
          await db().execute("INSERT INTO doc_files (name, src_path, file_key, state, reason) VALUES ($1,$2,$3,'pending',$4)", [f.name, f.path, key, String(e)]);
        }
      } else {
        const reason = !nm || !found.length ? "nomatch" : "dup:" + nm;
        await db().execute("INSERT INTO doc_files (name, src_path, file_key, state, reason) VALUES ($1,$2,$3,'pending',$4)", [f.name, f.path, key, reason]);
      }
    }
    // 폴더가 없어 기다리던 서류: 그 고객 폴더가 생겼으면(같은 고객의 다른 서류로 [번호 붙은 새 폴더 만들기]를 눌렀을 때 등) 이어서 옮김 (12-28 숨형)
    n += await sweepNew(s.dir);
    if (!docRetryDue()) return n;
    n += await retryNoMatch(files);
    const waiting = await db().select<DocFile[]>(`SELECT * FROM doc_files WHERE state='pending' AND reason LIKE '${NO_FOLDER}%'`);
    for (const r of waiting) {
      const c = await getCustomer(Number(r.reason.slice(NO_FOLDER.length)));
      if (!c) continue;
      try {
        if (!(await locateFolder(c))) continue;
        await moveDocTo(r.src_path, r.name, r.file_key, c, r.id);
        n++;
      } catch {
        /* 파일이 없어졌거나 옮기지 못하면 그대로 둠 */
      }
    }
    return n;
  }).finally(() => (busy = false));
}

/** 대시보드용: 오늘 옮긴 서류 + 확인이 필요한 서류 */
export async function docLists(): Promise<{ moved: DocFile[]; pending: DocFile[] }> {
  const [moved, pending] = await Promise.all([
    db().select<DocFile[]>("SELECT * FROM doc_files WHERE state='moved' AND date(at) = date('now','localtime') ORDER BY id DESC"),
    db().select<DocFile[]>("SELECT * FROM doc_files WHERE state='pending' ORDER BY id DESC"),
  ]);
  return { moved, pending };
}

/** 되돌리기: 다운로드 폴더(원래 자리)로 다시 옮기고, 확인이 필요한 서류로 남김 */
export function undoDoc(id: number): Promise<void> {
  return inTurn(() => undoDocNow(id));
}
async function undoDocNow(id: number): Promise<void> {
  const r = (await db().select<DocFile[]>("SELECT * FROM doc_files WHERE id=$1", [id]))[0];
  if (!r || r.state !== "moved") return;
  const [back, mtime] = await invoke<[string, number]>("move_file", { from: r.dest_path, to: r.src_path });
  await db().execute("UPDATE doc_files SET state='undone' WHERE id=$1", [id]);
  // 되돌린 파일은 다시 자동으로 옮기지 않고, 직접 고르도록 남김
  await db().execute("INSERT INTO doc_files (name, src_path, file_key, state, reason) VALUES ($1,$2,$3,'pending','undone')", [
    r.name,
    back,
    back + "|" + mtime,
  ]);
}

/** 숨형이 고른 고객에게 옮김. 연결된 폴더가 없으면 false (make = 번호 붙은 새 폴더를 만들어 옮김) */
export function moveDocManual(id: number, customerId: number, make = false): Promise<boolean> {
  return inTurn(() => moveDocManualNow(id, customerId, make));
}
async function moveDocManualNow(id: number, customerId: number, make: boolean): Promise<boolean> {
  const r = (await db().select<DocFile[]>("SELECT * FROM doc_files WHERE id=$1", [id]))[0];
  const c = await getCustomer(customerId);
  if (!r || !c) return true;
  try {
    await moveDocTo(r.src_path, r.name, r.file_key, c, r.id, make);
  } catch (e) {
    if (!String(e).startsWith(NO_FOLDER)) throw e;
    await db().execute("UPDATE doc_files SET reason = $1 WHERE id = $2", [String(e), id]);
    return false;
  }
  return true;
}

export async function ignoreDoc(id: number): Promise<void> {
  await db().execute("UPDATE doc_files SET state='ignored' WHERE id=$1", [id]);
}

/** 같은 이름 고객 (확인이 필요한 서류의 고르기 목록 맨 위에 보여 줌) */
export async function customersNamed(name: string): Promise<Customer[]> {
  return db().select<Customer[]>("SELECT * FROM customers WHERE name = $1 ORDER BY id", [name]);
}
