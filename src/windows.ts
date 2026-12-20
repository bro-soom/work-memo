/* 스티커 메모 창·목록 메모 창 열기 (어느 창에서 불러도 됨)
   창 만들기는 프로그램 본체(Rust)에서 한 번에 하나씩 처리해서 같은 메모가 두 번 뜨지 않게 합니다. */
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getNote, updateNote, getBoard, updateBoard, firstLine } from "./notes-db";

export const CHANGED = "wm-changed";

/** 다른 창들에게 "내용이 바뀌었으니 다시 그려라" 알림 */
export function notifyChanged(kind: "note" | "board" | "all" | "font" | "note-deleted", id = 0): void {
  emit(CHANGED, { kind, id }).catch(() => {});
}

export async function openNoteWindow(id: number): Promise<void> {
  const n = await getNote(id);
  if (!n) return;
  if (!n.is_open) await updateNote(id, { is_open: 1 });
  await invoke("open_sticky", {
    opts: {
      label: `note-${id}`,
      url: `index.html?note=${id}`,
      title: firstLine(n.body).slice(0, 40) || "메모",
      x: n.x,
      y: n.y,
      w: n.w,
      h: n.h,
      min_w: 220,
      min_h: 140,
    },
  });
}

export async function openBoardWindow(id: number): Promise<void> {
  const b = await getBoard(id);
  if (!b) return;
  if (!b.is_open) await updateBoard(id, { is_open: 1 });
  await invoke("open_sticky", {
    opts: {
      label: `board-${id}`,
      url: `index.html?board=${id}`,
      title: b.title,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      min_w: 150,
      min_h: 80,
    },
  });
}

/** 열려 있는 모든 메모·목록 창을 앞으로 */
export async function showAllStickies(): Promise<number> {
  return invoke<number>("show_all_stickies");
}
