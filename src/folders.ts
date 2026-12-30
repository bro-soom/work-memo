// 고객 서류 폴더 (12-24 숨형)
//  - 새 고객 폴더: D:\SCAN\차주, 담보제공자 (접수자) C-0012 → 폴더를 옮겨도 끝의 번호로 다시 찾음
//  - 기표 완료 칸으로 가면 기표 고객 폴더로, 보류·취소 칸으로 가면 부결·보류 폴더로, 다시 진행하면 D:\SCAN으로 옮김 (되돌리기 있음)
//  - 그전부터 있던 고객(folder_num 0)의 옛 폴더는 찾거나 옮기지 않음
import { invoke } from "@tauri-apps/api/core";
import { getDb, getSetting, setSetting, loadStatuses, allCustomers } from "./db";
import { customerBoards, listBoards } from "./notes-db";
import { customerNo, statusFor } from "./types";
import type { Customer } from "./types";

const db = () => getDb();

export type Place = "work" | "done" | "stop";
export const PLACE_LABEL: Record<Place, string> = { work: "새 고객 폴더", done: "기표 고객", stop: "부결·보류" };

/** 정리 폴더 자리. 못 정한 자리는 "" */
export async function folderDirs(): Promise<Record<Place, string>> {
  const [work, done, stop] = await Promise.all([getSetting("dir_work"), getSetting("dir_done"), getSetting("dir_stop")]);
  const [d, s] = done && stop ? ["", ""] : await invoke<[string, string]>("default_sort_dirs");
  return { work: work || (await invoke<string>("default_base_dir")), done: done || d, stop: stop || s };
}
export async function setFolderDir(p: Place, dir: string): Promise<void> {
  await setSetting("dir_" + p, dir.trim());
  waiting.clear(); // 자리를 새로 정했으면 못 옮긴 폴더를 바로 다시
  retryNow = true;
}

/** 폴더 이름: "차주, 담보제공자 (접수자) C-0012". 담보제공자·접수자가 없으면 그 부분은 뺌 */
export function folderName(c: Customer): string {
  const name = c.name.trim() || "이름없음";
  const prov = (c.provider || "").trim();
  const intro = (c.partner || "").trim();
  return `${name}${prov && prov !== name ? `, ${prov}` : ""}${intro ? ` (${intro})` : ""} ${customerNo(c.id)}`;
}

/** 고객을 고친 때(updated_at)는 바꾸지 않음 → 고객 목록 순서가 흔들리지 않게 */
async function saveFolder(c: Customer, patch: { folder_path?: string; folder_at?: Place; folder_num?: number }): Promise<void> {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  await db().execute(`UPDATE customers SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`, [...keys.map((k) => patch[k]), c.id]);
  Object.assign(c, patch);
}

/** 폴더가 옮겨졌을 때: 고객의 폴더 자리와, 그 안에 넣은 서류 기록(되돌리기용 경로)을 새 자리로 */
async function setPath(c: Customer, to: string): Promise<void> {
  if (c.folder_path)
    await db().execute(
      "UPDATE doc_files SET dest_path = $1 || substr(dest_path, length($2) + 1) WHERE state = 'moved' AND substr(dest_path, 1, length($2) + 1) IN ($2 || '\\', $2 || '/')",
      [to, c.folder_path],
    );
  await saveFolder(c, { folder_path: to });
  wakeDocRetry();
}

/** 위 폴더. 드라이브 맨 위(D:\)면 "" */
function parentDir(p: string): string {
  const up = p.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
  return /[\\/]/.test(up) ? up : "";
}

/** 고객 폴더가 지금 있는 곳. 없으면 "" */
export async function locateFolder(c: Customer): Promise<string> {
  if (c.folder_path && (await invoke<boolean>("folder_exists", { path: c.folder_path }))) return c.folder_path;
  if (!c.folder_num) return "";
  const d = await folderDirs();
  const roots = [d.work, d.done, d.stop].filter(Boolean);
  const deep = [...new Set([d.done, d.stop].filter(Boolean).map(parentDir).filter(Boolean))];
  const hit = await invoke<string[]>("find_customer_folders", { roots, deep, number: customerNo(c.id) });
  if (hit.length > 1) throw new Error(`${customerNo(c.id)} 번호가 붙은 폴더가 여러 개입니다. 하나만 남겨 주세요: ${hit.join(" / ")}`);
  if (hit.length) await setPath(c, hit[0]);
  return hit[0] ?? "";
}

/** 폴더를 막 만들어 먼저 받아 둔 서류를 모아야 하는 고객 (설정 이름 앞부분, 뒤에 고객 id) */
export const SWEEP = "doc_sweep:";

/** 번호 붙은 새 폴더를 지금 상태에 맞는 자리에 만듦 */
export async function createFolder(c: Customer): Promise<string> {
  const d = await folderDirs();
  const want = (await placeFinder())(c) ?? "work";
  const at: Place = d[want] ? want : "work";
  const path = await invoke<string>("ensure_customer_folder", { base: d[at], name: folderName(c) });
  await saveFolder(c, { folder_path: path, folder_at: at, folder_num: 1 });
  // 지켜볼 폴더에 먼저 받아 둔 이 고객 서류를 다음 확인 때 옮김 (docs.ts). 스티커 창에서 만들어도 관리 창이 알도록 설정에 적어 둠
  if ((await getSetting("doc_auto")) === "1") await setSetting(SWEEP + c.id, "1");
  wakeDocRetry();
  return path;
}

/** 새로 만들었을 때 안내. 만들기만 하고 열지 않음 (12-30 숨형) → 다시 누르면 열림 */
export function madeText(path: string): string {
  return `폴더를 만들었습니다: ${path.split(/[\\/]/).pop()}`;
}

/** 물어보지 않고 새로 만들어도 되는지: 번호를 쓰는 고객이고 아직 폴더를 만든 적이 없음 */
export function canAutoCreate(c: Customer): boolean {
  return !!c.folder_num && !c.folder_path;
}

/* ---------- 상태에 맞는 자리로 옮기기 ---------- */

export const STOP = /보류|취소|부결|종료/;

/** 고객의 폴더가 있어야 할 자리. null = 지금 자리 그대로 (참고사항·관리필요 같은 목록, 보드에 없는 고객) */
async function placeFinder(): Promise<(c: Customer) => Place | null> {
  await loadStatuses();
  const boards = new Map((await listBoards()).map((b) => [b.id, b]));
  const inBoard = await customerBoards();
  // 맨 끝 칸이 아니라 "기표완료" 칸으로 판단 → 칸 순서를 바꿔도 폴더가 한꺼번에 움직이지 않음
  const doneName = statusFor("기표완료");
  const isDoneName = (s: string) => s === "기표" || /기표\s*완료/.test(s) || (!!doneName && s === doneName);
  return (c) => {
    const b = boards.get(inBoard.get(c.id) ?? -1);
    const s = (b ? b.title : c.status).trim();
    if (isDoneName(s)) return "done";
    if (STOP.test(s)) return "stop";
    return b && b.on_dash !== 0 ? "work" : null;
  };
}

export interface FolderProblem {
  id: number;
  name: string;
  why: string;
}
/** 못 옮긴 폴더: 고객 id → 까닭과 다시 해 볼 때 */
const waiting = new Map<number, FolderProblem & { place: Place; next: number }>();
/** 못 옮겨 기다리는 폴더 중 다시 해 볼 때가 된 것이 있는지 (10초마다 묻는 곳에서 씀) */
let retryNow = false; // 폴더 자리를 새로 정함 → 다음 확인 때 바로
export function folderRetryDue(): boolean {
  if (retryNow) return true;
  const now = Date.now();
  for (const w of waiting.values()) if (now >= w.next) return true;
  return false;
}

/* 폴더가 없어 기다리는 서류(docs.ts)를 다시 찾아볼 때: 폴더를 새로 만들었거나 다른 창이 고친 뒤 바로, 아니면 1분마다
   (12-28 숨형: 바뀐 게 없는데 10초마다 디스크에서 폴더를 다시 찾지 않게) */
let docRetryAt = 0;
export function docRetryDue(): boolean {
  if (Date.now() < docRetryAt) return false;
  docRetryAt = Date.now() + 60000;
  return true;
}
export function wakeDocRetry(): void {
  docRetryAt = 0;
}
export function folderProblems(): FolderProblem[] {
  return [...waiting.values()];
}

async function moveTo(c: Customer, from: string, dir: string): Promise<string> {
  const to = await invoke<string>("move_folder", { from, toDir: dir });
  if (to !== from) {
    c.folder_path = from;
    await setPath(c, to);
  }
  return to;
}

let chain: Promise<unknown> = Promise.resolve();
/** 서류 옮기기와 폴더 옮기기가 겹치지 않게 하나씩 */
export function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const r = chain.then(fn, fn);
  chain = r.catch(() => {});
  return r;
}

/** 상태가 바뀐 고객의 폴더를 옮김. 못 옮긴 것은 30초마다 다시. 돌려주는 값: 옮긴 안내, 새로 생긴 문제 */
export function syncFolders(): Promise<{ moved: string[]; problems: string[] }> {
  retryNow = false;
  return inTurn(async () => {
    const moved: string[] = [];
    const problems: string[] = [];
    // 고객 전체 읽기는 다른 화면과 같이 쓰는 저장본으로 (바뀐 게 없으면 다시 읽지 않음, 12-28)
    const custs = (await allCustomers()).filter((c) => c.folder_num === 1 && !!c.folder_path);
    if (!custs.length) {
      waiting.clear();
      return { moved, problems };
    }
    const placeOf = await placeFinder();
    let dirs: Record<Place, string> | null = null;
    const still = new Set<number>();
    for (const c of custs) {
      const place = placeOf(c);
      if (!place || place === c.folder_at) continue;
      still.add(c.id);
      const w = waiting.get(c.id);
      if (w && w.place === place && Date.now() < w.next) continue;
      try {
        dirs ??= await folderDirs();
        if (!dirs[place]) throw new Error(`설정에서 "${PLACE_LABEL[place]}" 폴더 자리를 골라 주세요`);
        const from = await locateFolder(c);
        if (!from) throw new Error("폴더를 찾지 못했습니다");
        const to = await moveTo(c, from, dirs[place]);
        await saveFolder(c, { folder_at: place });
        still.delete(c.id);
        if (to !== from) {
          await db().execute("INSERT INTO folder_moves (customer_id, from_path, to_path) VALUES ($1, $2, $3)", [c.id, from, to]);
          moved.push(`${c.name} 서류 폴더 → ${dirs[place]}`);
        }
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (w?.why !== why) problems.push(`${c.name} 서류 폴더를 못 옮겼습니다: ${why}`);
        waiting.set(c.id, { id: c.id, name: c.name, why, place, next: Date.now() + 30000 });
      }
    }
    for (const id of [...waiting.keys()]) if (!still.has(id)) waiting.delete(id);
    return { moved, problems };
  });
}

export interface FolderMove {
  id: number;
  customer_id: number;
  name: string;
  from_path: string;
  to_path: string;
  at: string;
}
/** 오늘 옮긴 폴더 가운데 지금도 그 자리에 있는 것 */
export async function folderMovesToday(): Promise<FolderMove[]> {
  return db().select<FolderMove[]>(
    `SELECT m.*, c.name AS name FROM folder_moves m JOIN customers c ON c.id = m.customer_id
     WHERE m.state = 'moved' AND date(m.at) = date('now','localtime') AND c.folder_path = m.to_path
       AND m.id = (SELECT MAX(id) FROM folder_moves WHERE customer_id = m.customer_id) ORDER BY m.id DESC`,
  );
}

/** 되돌리기: 폴더만 원래 자리로. 진행 상태는 그대로 두고, 상태가 또 바뀌기 전에는 다시 옮기지 않음 */
export function undoFolderMove(id: number): Promise<void> {
  return inTurn(async () => {
    const m = (await db().select<FolderMove[]>("SELECT * FROM folder_moves WHERE id = $1 AND state = 'moved'", [id]))[0];
    const c = m && (await db().select<Customer[]>("SELECT * FROM customers WHERE id = $1", [m.customer_id]))[0];
    if (!c) return;
    await moveTo(c, m.to_path, parentDir(m.from_path));
    await db().execute("UPDATE folder_moves SET state = 'undone' WHERE id = $1", [id]);
  });
}
