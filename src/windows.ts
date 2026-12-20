/* 스티커 메모 창·목록 메모 창 열기 (어느 창에서 불러도 됨)
   창 만들기는 프로그램 본체(Rust)에서 한 번에 하나씩 처리해서 같은 메모가 두 번 뜨지 않게 합니다. */
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getNote, updateNote, getBoard, updateBoard, firstLine } from "./notes-db";
import { getSetting, setSetting } from "./db";

export const CHANGED = "wm-changed";

/** 다른 창들에게 "내용이 바뀌었으니 다시 그려라" 알림 */
export function notifyChanged(kind: "note" | "board" | "all" | "font" | "note-deleted", id = 0): void {
  emit(CHANGED, { kind, id }).catch(() => {});
}

/** at: 이 자리(화면 좌표)에 펼침. 이미 열려 있어도 그 자리로 옮김 (진행 보드에서 두 번 누를 때) */
export async function openNoteWindow(id: number, at?: { x: number; y: number }): Promise<void> {
  const n = await getNote(id);
  if (!n) return;
  if (at) {
    n.x = at.x;
    n.y = at.y;
    await updateNote(id, { x: at.x, y: at.y, is_open: 1 });
  } else if (!n.is_open) await updateNote(id, { is_open: 1 });
  await invoke("open_sticky", {
    opts: {
      label: `note-${id}`,
      url: `index.html?note=${id}${at ? "&grow=1" : ""}`,
      title: firstLine(n.body).slice(0, 40) || "메모",
      x: n.x,
      y: n.y,
      // 진행 보드에서 열 때는 작게 만들어 메모 창이 스스로 펼침
      w: at ? 220 : n.w,
      h: at ? 140 : n.h,
      min_w: 220,
      min_h: 140,
      reposition: !!at,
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

/** 진행 보드 창 (목록들을 한 창에 칸으로) */
export async function openKanbanWindow(): Promise<void> {
  await setSetting("kanban_open", "1");
  let g: { x?: number; y?: number; w?: number; h?: number } = {};
  try {
    g = JSON.parse((await getSetting("kanban_geo")) || "{}");
  } catch {
    g = {};
  }
  await invoke("open_sticky", {
    opts: {
      label: "kanban",
      url: "index.html?kanban=1",
      title: "진행 보드",
      x: g.x ?? null,
      y: g.y ?? null,
      w: g.w ?? 960,
      h: g.h ?? 540,
      min_w: 360,
      min_h: 120,
      transparent: true,
    },
  });
}

/** 내용 보기 팝업 (테두리 없는 작은 창, 다른 곳을 누르면 닫힘). 한 번에 하나만 */
export async function openPeekWindow(noteId: number, x: number, y: number): Promise<void> {
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const old = await WebviewWindow.getByLabel("peek");
  if (old) await old.destroy().catch(() => {});
  await invoke("open_sticky", {
    opts: {
      label: "peek",
      url: `index.html?peek=${noteId}`,
      title: "메모 내용",
      x,
      y,
      w: 340,
      h: 120,
      min_w: 200,
      min_h: 60,
      on_top: true,
    },
  });
}

/** 열려 있는 모든 메모·목록 창을 앞으로 */
export async function showAllStickies(): Promise<number> {
  return invoke<number>("show_all_stickies");
}
