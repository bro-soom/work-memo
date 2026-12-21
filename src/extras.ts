/* PC 켜면 자동 실행 · 어디서든 단축키 · 백업 되살리기 (실제 동작은 src-tauri/src/extras.rs) */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getSetting, setSetting } from "./db";
import { runBackup } from "./backup";

/* ---------- PC 켜면 자동 실행 ---------- */

export const autostartGet = () => invoke<boolean>("autostart_get").catch(() => false);
export const autostartSet = (on: boolean) => invoke<void>("autostart_set", { on });

/** 처음 한 번은 자동 실행을 켜 둠 (숨형 요청: PC 켜면 자동 실행). 그 뒤로는 설정에서 고른 대로 */
async function autostartFirstRun(): Promise<void> {
  if (await getSetting("autostart_init")) return;
  await autostartSet(true);
  await setSetting("autostart_init", "1");
}

/* ---------- 어디서든 단축키 ---------- */

export const HK_DEFAULT = { new_memo: "Ctrl+Alt+N", search: "Ctrl+Alt+F" };

export async function hotkeys(): Promise<{ new_memo: string; search: string }> {
  const n = await getSetting("hk_new");
  const s = await getSetting("hk_search");
  return { new_memo: n ?? HK_DEFAULT.new_memo, search: s ?? HK_DEFAULT.search };
}

/** 저장하고 다시 등록. 다른 프로그램이 이미 쓰는 조합이면 오류 글을 던짐 */
export async function saveHotkeys(new_memo: string, search: string): Promise<void> {
  await setSetting("hk_new", new_memo);
  await setSetting("hk_search", search);
  await invoke<void>("set_hotkeys", { newMemo: new_memo, search });
}

/* ---------- 이 프로그램 창 안에서만 되는 단축키 ---------- */

export const LK_DEFAULT = { search: "Ctrl+K", new_memo: "Ctrl+N", back: "Esc" };
export type LocalKeys = typeof LK_DEFAULT;

export async function localKeys(): Promise<LocalKeys> {
  const out = { ...LK_DEFAULT };
  for (const k of Object.keys(out) as (keyof LocalKeys)[]) {
    const v = await getSetting("lk_" + k);
    if (v != null) out[k] = v;
  }
  return out;
}
export async function saveLocalKeys(keys: LocalKeys): Promise<void> {
  for (const k of Object.keys(keys) as (keyof LocalKeys)[]) await setSetting("lk_" + k, keys[k]);
}
/** 창 안 단축키용: 어디서든 단축키와 같고, Esc 하나만도 됨 */
export function localComboOf(e: KeyboardEvent): string {
  if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) return "Esc";
  return comboOf(e);
}
/** 복사·붙여넣기처럼 글 쓸 때 늘 쓰는 키는 막음 */
export const RESERVED_KEYS = ["Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y", "Ctrl+S"];

/** 누른 키를 "Ctrl+Alt+N" 같은 글로. 조합이 안 되면 "" */
export function comboOf(e: KeyboardEvent): string {
  const c = e.code;
  let key = "";
  if (/^Key[A-Z]$/.test(c)) key = c.slice(3);
  else if (/^Digit\d$/.test(c)) key = c.slice(5);
  else if (/^F([1-9]|1[0-2])$/.test(c)) key = c;
  else if (c === "Space") key = "Space";
  if (!key) return "";
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean) as string[];
  if (!mods.length && !key.startsWith("F")) return ""; // 글자 하나만으로는 안 됨 (타이핑과 겹침)
  if (mods.length === 1 && mods[0] === "Shift" && !key.startsWith("F")) return "";
  return [...mods, key].join("+");
}

/* ---------- 백업 되살리기 ---------- */

/** 지금 자료를 한 번 더 백업해 두고, 고른 백업으로 되살린 뒤 프로그램을 다시 켬 */
export async function restoreFrom(path: string): Promise<void> {
  await runBackup().catch(() => "");
  await invoke<void>("restore_backup", { path });
}

/** "work-memo_2026-12-20_143005.db" → "2026-12-20 14:30" */
export function backupLabel(name: string): string {
  const m = name.match(/(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})/);
  return m ? `${m[1]} ${m[2]}:${m[3]}` : name;
}

/* ---------- 켤 때 ---------- */

export async function startExtras(on: { newMemo: () => void; search: () => void; error: (m: string) => void }): Promise<void> {
  await autostartFirstRun().catch(() => {});
  await listen<string>("wm-hotkey", (e) => (e.payload === "new" ? on.newMemo() : on.search()));
  const hk = await hotkeys();
  try {
    await invoke<void>("set_hotkeys", { newMemo: hk.new_memo, search: hk.search });
  } catch (e) {
    on.error(`단축키를 등록하지 못했습니다 (다른 프로그램이 쓰는 중일 수 있음): ${e}. 설정 → 단축키에서 바꿔 주세요`);
  }
}
