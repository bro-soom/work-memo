/* 자동 백업: 일주일에 한 번(마지막 백업에서 7일이 지난 뒤 켤 때와, 켜 둔 채 7일이 지났을 때) 고객 자료 전체의 복사본을 백업 폴더에 만듭니다.
   최근 30개를 남기고 오래된 것은 정리합니다. 복사는 SQLite "VACUUM INTO"로 해서, 메모를 쓰는 중이어도 깨지지 않습니다. */
import { invoke } from "@tauri-apps/api/core";
import { getDb, getSetting, setSetting } from "./db";

export const KEEP = 30;
/** 자동 백업 간격(일) */
export const BACKUP_DAYS = 7;

export interface BackupFile {
  name: string;
  path: string;
  size: number;
}

export async function backupDir(): Promise<string> {
  return (await getSetting("backup_dir")) || (await invoke<string>("default_backup_dir"));
}

export async function setBackupDir(v: string): Promise<void> {
  await setSetting("backup_dir", v.trim());
}

/** 마지막으로 백업한 때 ("2026-12-20 14:30") */
export async function lastBackup(): Promise<string> {
  return (await getSetting("backup_last")) ?? "";
}

export function listBackups(dir: string): Promise<BackupFile[]> {
  return invoke<BackupFile[]>("backup_list", { dir });
}

/** 백업 파일 하나를 완전히 지움 (휴지통으로 가지 않음) */
export function deleteBackup(dir: string, name: string): Promise<void> {
  return invoke<void>("backup_delete", { dir, name });
}

const pad = (n: number) => String(n).padStart(2, "0");
function localStamp(d = new Date()): { stamp: string; text: string; day: string } {
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return { stamp: `${day}_${hm}`, text: `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}`, day };
}

/** 지금 바로 백업. 돌려주는 값: 만든 파일 경로 */
export async function runBackup(): Promise<string> {
  const dir = await backupDir();
  const t = localStamp();
  const path = await invoke<string>("backup_target", { dir, stamp: t.stamp });
  try {
    await getDb().execute("VACUUM INTO $1", [path]);
  } catch {
    // 다른 창(스티커 메모)이 저장 중이면 잠깐 막힐 수 있어 3초 뒤 한 번 더
    await new Promise((r) => setTimeout(r, 3000));
    await getDb().execute("VACUUM INTO $1", [path]);
  }
  await invoke<number>("backup_prune", { dir, keep: KEEP });
  await setSetting("backup_last", t.text);
  return path;
}

/** 마지막 백업에서 7일이 지났으면 백업. 실패하면 onError로 알림 */
export async function backupIfNeeded(onError?: (msg: string) => void): Promise<void> {
  const last = await lastBackup();
  // 12-28 숨형: 일주일에 한 번만. 마지막 백업 날짜에서 7일이 지났을 때 (날짜를 못 읽으면 백업)
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(last);
  if (d && (Date.now() - new Date(+d[1], +d[2] - 1, +d[3]).getTime()) / 86400000 < BACKUP_DAYS) return;
  try {
    await runBackup();
  } catch (e) {
    onError?.(`자동 백업을 못 했습니다: ${e}. 설정 → 자동 백업에서 폴더 위치를 확인해 주세요`);
  }
}
