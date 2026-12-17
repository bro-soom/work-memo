/* 스티커 메모 창·목록 메모 창 열기 (어느 창에서 불러도 됨) */
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { emit } from "@tauri-apps/api/event";
import { getNote, updateNote, getBoard, updateBoard, firstLine } from "./notes-db";

export const CHANGED = "wm-changed";

/** 다른 창들에게 "내용이 바뀌었으니 다시 그려라" 알림 */
export function notifyChanged(kind: "note" | "board" | "all", id = 0): void {
  emit(CHANGED, { kind, id }).catch(() => {});
}

async function focusIfOpen(label: string): Promise<boolean> {
  const w = await WebviewWindow.getByLabel(label);
  if (!w) return false;
  await w.unminimize().catch(() => {});
  await w.show().catch(() => {});
  await w.setFocus().catch(() => {});
  return true;
}

function place(x: number | null, y: number | null) {
  return x == null || y == null ? { center: true } : { x, y };
}

export async function openNoteWindow(id: number): Promise<void> {
  if (await focusIfOpen(`note-${id}`)) return;
  const n = await getNote(id);
  if (!n) return;
  await updateNote(id, { is_open: 1 });
  new WebviewWindow(`note-${id}`, {
    url: `index.html?note=${id}`,
    title: firstLine(n.body).slice(0, 40) || "메모",
    ...place(n.x, n.y),
    width: n.w,
    height: n.h,
    minWidth: 220,
    minHeight: 140,
    decorations: false,
    skipTaskbar: true,
    dragDropEnabled: false,
    focus: true,
  });
}

export async function openBoardWindow(id: number): Promise<void> {
  if (await focusIfOpen(`board-${id}`)) return;
  const b = await getBoard(id);
  if (!b) return;
  await updateBoard(id, { is_open: 1 });
  new WebviewWindow(`board-${id}`, {
    url: `index.html?board=${id}`,
    title: b.title,
    ...place(b.x, b.y),
    width: b.w,
    height: b.h,
    minWidth: 150,
    minHeight: 80,
    decorations: false,
    skipTaskbar: true,
    dragDropEnabled: false,
    focus: true,
  });
}

/** 열려 있는 모든 메모·목록 창을 앞으로 */
export async function showAllStickies(): Promise<number> {
  const all = await WebviewWindow.getAll();
  let n = 0;
  for (const w of all) {
    if (w.label === "main") continue;
    await w.unminimize().catch(() => {});
    await w.show().catch(() => {});
    await w.setFocus().catch(() => {});
    n++;
  }
  return n;
}
