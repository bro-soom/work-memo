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
export async function openNoteWindow(id: number, at?: { x: number; y: number; f?: number }): Promise<void> {
  const n = await getNote(id);
  if (!n) return;
  // 저장이 끝나기를 기다리지 않고 창부터 띄움
  let saved: Promise<unknown> | undefined;
  if (at) {
    n.x = at.x;
    n.y = at.y;
    saved = updateNote(id, { x: at.x, y: at.y, is_open: 1 });
  } else if (!n.is_open) saved = updateNote(id, { is_open: 1 });
  const opened = invoke("open_sticky", {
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
      reposition: !!at,
      scale: at?.f ?? null,
      // 진행 보드 위로 끌 때 반투명하게 보이려고 창 바탕을 투명하게(메모 바탕은 화면이 칠함, 12-24 숨형)
      transparent: true,
    },
  });
  await Promise.all([opened, saved]);
  // 다음 메모도 바로 뜨게 빈 창을 다시 준비 (방금 연 창이 뜨는 데 방해되지 않게 조금 뒤)
  window.setTimeout(prepareSpare, 1000);
}

/** 빈 스티커 창을 숨긴 채 미리 만들어 둠 (이미 있으면 아무 일도 안 함) */
export function prepareSpare(): void {
  // 여러 개(lib.rs SPARE_N)가 될 때까지 하나씩 조금 간격을 두고 (12-28 숨형: 연달아 열 때도 빠르게)
  invoke<boolean>("prepare_spare")
    .then((more) => {
      if (more) window.setTimeout(prepareSpare, 400);
    })
    .catch(() => {});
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

/** 진행 보드에서 떼어 낸 칸 하나만 보여 주는 창 (배경 투명, 위치는 boards.x, y, w, h) */
export async function openColWindow(id: number): Promise<void> {
  const b = await getBoard(id);
  if (!b) return;
  await invoke("open_sticky", {
    opts: {
      label: `col-${id}`,
      url: `index.html?kanban=1&only=${id}`,
      title: b.title,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      min_w: 120,
      min_h: 80,
      transparent: true,
    },
  });
}

/** 보드에서 떼어 낸 검색 칸 창 (12-30 숨형) */
export async function openSearchWindow(): Promise<void> {
  let g: { x?: number; y?: number; w?: number; h?: number } = {};
  try {
    g = JSON.parse((await getSetting("kb_search_geo")) || "{}");
  } catch {
    g = {};
  }
  await invoke("open_sticky", {
    opts: {
      label: "col-search",
      url: "index.html?kanban=1&only=-1",
      title: "보드 검색",
      x: g.x ?? null,
      y: g.y ?? null,
      w: g.w ?? 240,
      h: g.h ?? 520,
      min_w: 160,
      min_h: 80,
      transparent: true,
    },
  });
}

/** 떼어 낸 칸 창들을 모두 엶 */
export async function openDetachedCols(): Promise<void> {
  const { listBoards } = await import("./notes-db");
  for (const b of await listBoards()) if (b.detached) await openColWindow(b.id);
  if ((await getSetting("kb_search_out")) === "1") await openSearchWindow();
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
  await openDetachedCols();
}

/** 내용 보기 팝업 창을 숨긴 채 미리 만들어 둠 (진행 보드를 열 때). 누르면 새로 만들지 않고 바로 보여 줌 */
export async function preparePeekWindow(): Promise<void> {
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  if (await WebviewWindow.getByLabel("peek")) return;
  await invoke("open_sticky", {
    opts: {
      label: "peek",
      url: "index.html?peek=1",
      title: "메모 내용",
      // 화면 밖 자리를 주면 윈도우가 무시하고 아무 데나 놓음 → 구석에 만들고, 만든 직후 화면 밖으로 옮김 (lib.rs put_away)
      x: 0,
      y: 0,
      w: 340,
      h: 120,
      min_w: 200,
      min_h: 60,
      on_top: true,
      visible: false,
    },
  });
}

/** 우클릭 메뉴 창을 숨긴 채 미리 만들어 둠. 메뉴가 작은 스티커·목록 창 안에 갇혀 잘리지 않게 따로 띄움 (12-24 숨형) */
export async function prepareMenuWindow(): Promise<void> {
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  if (await WebviewWindow.getByLabel("menu")) return;
  await invoke("open_sticky", {
    opts: { label: "menu", url: "index.html?menu=1", title: "메뉴", x: 0, y: 0, w: 160, h: 120, min_w: 60, min_h: 20, on_top: true, visible: false },
  });
}

/** 열려 있는 모든 메모·목록 창을 앞으로 */
export async function showAllStickies(): Promise<number> {
  return invoke<number>("show_all_stickies");
}
