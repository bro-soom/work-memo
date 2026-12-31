/* 바탕화면에 띄우는 스티커 메모 창과 목록 메모 창 */
import { toggleMark, addBox, setTextKeepCaret } from "./marks";
import { withRoadAddr, roadAddrFailed } from "./roadaddr";
import { withBnkRate } from "./bnkrate";
import { linkClicks } from "./links";
import { getCurrentWindow, LogicalSize, LogicalPosition, PhysicalPosition } from "@tauri-apps/api/window";
import { emit, emitTo } from "@tauri-apps/api/event";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { isLate, planDate } from "./report";
import { today } from "./types";
import { normalizeScheduleText, mdLabel } from "./schedule";
import { canAutoCreate, createFolder, folderName, locateFolder, madeText } from "./folders";
import { openDb, loadStatuses, getCustomer, getSetting, setSetting, allCustomers, allQuotes, listQuotes } from "./db";
import { colorForKind, loadAliases, customerAmount, shortLender } from "./lender";
import {
  whyKeepStatus,
  COLORS,
  colorOf,
  getNote,
  updateNote,
  createNote,
  deleteNotes,
  deletePlan,
  removeEmptyNote,
  syncNote,
  recognizedText,
  listBoards,
  dashBoards,
  getBoard,
  updateBoard,
  notesOfBoard,
  notesOfAutoBoard,
  autoWords,
  autoDone,
  hideFromAuto,
  moveNote,
  deleteBoard,
  createBoard,
  firstLine,
  kindWithColor,
  colorMismatch,
  ackColor,
  mismatchText,
  colorLabel,
  noteOfCustomer,
  allNotesCached,
  noteMatches,
} from "./notes-db";
import type { Note, Board } from "./notes-db";
import type { Customer, Quote } from "./types";
import type { AliasMap } from "./lender";
import { parseNote, DONE_MARKS, TODO_MARKS } from "./parse";
import { openPrev } from "./note-prev";
import { fundedDates, fundedDay, fundedRows } from "./funded";
import { FEEDBACKS, feedbackTexts, loadFeedbackNames, loadFeedbacks } from "./guide";
import type { FeedbackKey } from "./guide";
import { copyText } from "./clip";
import { askDeleteNotes } from "./del-ask";
import { magnet } from "./magnet";
import { openNoteWindow, prepareSpare, preparePeekWindow, prepareMenuWindow, openColWindow, openSearchWindow, notifyChanged, CHANGED } from "./windows";

const win = getCurrentWindow();
const app = document.querySelector<HTMLDivElement>("#app")!;
document.body.classList.add("sticky");

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toast(msg: string) {
  const el = document.createElement("div");
  el.className = "s-toast";
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

/** 설정에서 고른 메모 글꼴·크기 적용 */
async function applyFont() {
  const font = (await getSetting("memo_font")) || "";
  const size = Number(await getSetting("memo_font_size")) || 13;
  document.body.style.fontFamily = font ? `"${font.replace(/"/g, "")}", "Malgun Gothic", sans-serif` : "";
  document.body.style.fontSize = size + "px";
}

function applyColor(key: string) {
  const c = colorOf(key);
  document.body.style.setProperty("--bar", c.bar);
  document.body.style.setProperty("--body", c.body);
  document.body.style.setProperty("--row", c.row);
}

/** 바로 줄여 둔 스티커의 원래 크기 (줄여 둔 동안에도 저장은 원래 크기로) */
let rolledFrom: { w: number; h: number } | null = null;
/** 줄인 바의 너비 = 보드 칸 너비(.kb-col 130px)와 같게 (12-28 숨형) */
const ROLL_W = 130;

/** 창을 옮기거나 크기를 바꾸면 위치를 저장 (다음에 같은 자리에 열림) */
function rememberGeometry(save: (g: { x: number; y: number; w: number; h: number }) => Promise<void>) {
  let t: number | undefined;
  const run = () => {
    clearTimeout(t);
    t = window.setTimeout(async () => {
      if (await win.isMinimized().catch(() => false)) return;
      const f = await win.scaleFactor();
      const p = (await win.outerPosition()).toLogical(f);
      const s = (await win.innerSize()).toLogical(f);
      await save({ x: Math.round(p.x), y: Math.round(p.y), w: Math.round(rolledFrom?.w ?? s.width), h: Math.round(rolledFrom?.h ?? s.height) });
    }, 400);
  };
  win.onMoved(run);
  win.onResized(run);
}

/** 색 고르기 작은 판 */
function colorPicker(anchor: HTMLElement, current: string, onPick: (k: string) => void) {
  document.querySelector(".s-pop")?.remove();
  const pop = document.createElement("div");
  pop.className = "s-pop";
  pop.innerHTML = Object.entries(COLORS)
    .map(
      ([k, c]) =>
        `<button class="swatch ${k === current ? "on" : ""}" data-k="${k}" title="${colorLabel(k)}" style="background:${c.bar}"></button>`,
    )
    .join("");
  const r = anchor.getBoundingClientRect();
  pop.style.top = r.bottom + 2 + "px";
  pop.style.right = Math.max(4, window.innerWidth - r.right) + "px";
  document.body.appendChild(pop);
  pop.addEventListener("click", (e) => {
    const k = (e.target as HTMLElement).dataset.k;
    if (k) {
      onPick(k);
      pop.remove();
    }
  });
  setTimeout(() => document.addEventListener("click", () => pop.remove(), { once: true }), 0);
}

type MenuItem = { label: string; run: () => void; danger?: boolean };
type MenuLine = MenuItem | MenuItem[] | { color: string; pick: (k: string) => void } | "-";
/** 메뉴 그리기. 묶음([..])은 한 줄에 나란히, color는 색 고르기 한 줄. 무엇이든 고르면 close 먼저 */
function drawMenu(items: MenuLine[], close: () => void): HTMLDivElement {
  const m = document.createElement("div");
  m.className = "s-menu";
  const button = (o: MenuItem) => {
    const b = document.createElement("button");
    b.textContent = o.label;
    if (o.danger) b.className = "danger";
    b.addEventListener("click", () => {
      close();
      o.run();
    });
    return b;
  };
  for (const it of items) {
    if (it === "-") {
      const hr = document.createElement("div");
      hr.className = "sep";
      m.appendChild(hr);
    } else if (Array.isArray(it)) {
      const row = document.createElement("div");
      row.className = "s-row";
      row.append(...it.map(button));
      m.appendChild(row);
    } else if ("color" in it) {
      const row = document.createElement("div");
      row.className = "s-colors";
      for (const [k, c] of Object.entries(COLORS)) {
        const b = document.createElement("button");
        b.className = `swatch${k === it.color ? " on" : ""}`;
        b.title = colorLabel(k);
        b.setAttribute("aria-label", colorLabel(k));
        b.style.background = c.bar;
        b.addEventListener("click", () => {
          close();
          it.pick(k);
        });
        row.appendChild(b);
      }
      m.appendChild(row);
    } else m.appendChild(button(it));
  }
  return m;
}

/** 메뉴 창에 보내는 모양 (할 일은 이 창에 두고, 고른 번호만 돌려받음) */
type PlainLine = "-" | { color: string } | { label: string; danger?: boolean }[];
type MenuShow = { token: string; from: string; x: number; y: number; f: number; area: { l: number; t: number; r: number; b: number }; lines: PlainLine[] };
let openMenu: { token: string; items: MenuLine[]; shown: () => void } | null = null;

/** 간단한 메뉴 (오른쪽 클릭 등). 따로 띄우는 메뉴 창을 써서 이 창이 아무리 작아도 다 보이고, 다른 곳(바탕화면 등)을 누르면 닫힘 (12-24 숨형).
 *  x, y는 이 창 안의 자리 */
async function menu(x: number, y: number, items: MenuLine[]) {
  document.querySelector(".s-menu")?.remove();
  const token = `${win.label}-${Date.now()}-${Math.random()}`;
  const shown = new Promise<boolean>((ok) => {
    openMenu = { token, items, shown: () => ok(true) };
    setTimeout(() => ok(false), 700);
  });
  try {
    const f = await win.scaleFactor();
    const p = (await win.innerPosition()).toLogical(f);
    const s = window.screen as Screen & { availLeft?: number; availTop?: number };
    const l = s.availLeft ?? 0;
    const t = s.availTop ?? 0;
    const lines = items.map((it): PlainLine => (it === "-" ? it : "color" in it ? { color: it.color } : (Array.isArray(it) ? it : [it]).map(({ label, danger }) => ({ label, danger }))));
    await emitTo("menu", "wm-menu-show", { token, from: win.label, x: p.x + x, y: p.y + y, f, area: { l, t, r: l + s.availWidth, b: t + s.availHeight }, lines } satisfies MenuShow);
    if (await shown) return;
  } catch {
    // 아래에서 창 안에 그림
  }
  if (openMenu?.token !== token) return; // 그사이 다른 메뉴를 열었음
  openMenu = null;
  void emitTo("menu", "wm-menu-hide", {}).catch(() => {});
  void prepareMenuWindow().catch(() => {});
  // 메뉴 창이 대답하지 않으면(아직 준비 전 등) 예전처럼 이 창 안에
  const m = drawMenu(items, () => m.remove());
  document.body.appendChild(m);
  m.style.left = Math.max(2, Math.min(x, window.innerWidth - m.offsetWidth - 2)) + "px";
  m.style.top = Math.max(2, Math.min(y, window.innerHeight - m.offsetHeight - 2)) + "px";
  setTimeout(() => document.addEventListener("click", () => m.remove(), { once: true }), 0);
  window.addEventListener("blur", () => m.remove(), { once: true });
}

/** 메뉴를 부르는 창 쪽: 메뉴 창에서 고른 것을 받아 실행 */
async function menuCaller() {
  await listen("wm-menu-shown", (e) => {
    if (openMenu?.token === (e.payload as { token: string }).token) openMenu.shown();
  });
  await listen("wm-menu-pick", async (e) => {
    const p = e.payload as { token: string; line: number; at: number; color?: string };
    if (openMenu?.token !== p.token) return;
    const it = openMenu.items[p.line];
    openMenu = null;
    await win.setFocus().catch(() => {}); // 이름 바꾸기처럼 바로 글자를 쓰는 기능을 위해
    if (it === "-") return;
    if ("color" in it) it.pick(p.color!);
    else (Array.isArray(it) ? it[p.at] : it).run();
  });
  void prepareMenuWindow().catch(() => {});
}

/** 메뉴 창 (미리 숨겨 만들어 두고 부를 때마다 내용만 바꿔 그 자리에 띄움) */
async function menuView() {
  document.body.classList.add("menu-win");
  app.innerHTML = "";
  const putAway = () => invoke("hide_peek").catch(() => {});
  await putAway();
  let shown = false;
  let showing = false;
  // 띄우기와 치우기를 온 순서대로 하나씩 (겹치면 띄운 메뉴가 바로 사라질 수 있음)
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = (fn: () => Promise<void>) => (queue = queue.then(fn, fn));
  const doHide = async () => {
    if (!shown) return;
    shown = false;
    await putAway();
  };
  const hide = () => {
    if (!showing) void inOrder(doHide);
  };
  const show = async (p: MenuShow) => {
    showing = true;
    const pick = (line: number, at: number, color?: string) => void emitTo(p.from, "wm-menu-pick", { token: p.token, line, at, color }).catch(() => {});
    const m = drawMenu(
      p.lines.map((l, i): MenuLine => (l === "-" ? l : Array.isArray(l) ? l.map((o, j) => ({ ...o, run: () => pick(i, j) })) : { color: l.color, pick: (k) => pick(i, 0, k) })),
      hide,
    );
    app.replaceChildren(m);
    const room = p.area.b - p.area.t;
    const w = Math.ceil(m.getBoundingClientRect().width);
    const h = Math.min(room, Math.ceil(m.getBoundingClientRect().height));
    m.style.maxHeight = `${room}px`;
    // 화면 밖으로 나가지 않게: 오른쪽·아래가 모자라면 그만큼 당김
    const x = Math.max(p.area.l, Math.min(p.x, p.area.r - w));
    const y = Math.max(p.area.t, Math.min(p.y, p.area.b - h));
    await win.setPosition(new PhysicalPosition(Math.round(x * p.f), Math.round(y * p.f))).catch(() => {});
    await win.setSize(new LogicalSize(w, h)).catch(() => {});
    await win.show().catch(() => {});
    await win.setFocus().catch(() => {});
    shown = true;
    await emitTo(p.from, "wm-menu-shown", { token: p.token }).catch(() => {});
  };
  await listen("wm-menu-show", (e) => void inOrder(() => show(e.payload as MenuShow).finally(() => (showing = false))));
  await listen("wm-menu-hide", () => void inOrder(doHide));
  // 바탕화면이든 다른 프로그램이든 다른 곳을 누르면 닫힘
  await win.onFocusChanged(({ payload }) => {
    if (!payload) hide();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  document.addEventListener("contextmenu", (e) => e.preventDefault());
}

/** 확인 막대 (창이 작아서 대화상자 대신 위에 띄움) */
function confirmBar(text: string, okLabel: string): Promise<boolean> {
  document.querySelector(".s-confirm")?.remove();
  return new Promise((resolve) => {
    const bar = document.createElement("div");
    bar.className = "s-confirm";
    bar.innerHTML = `<div class="msg">${esc(text)}</div><div class="btns"><button class="ok">${esc(okLabel)}</button><button class="no">취소</button></div>`;
    document.body.appendChild(bar);
    bar.querySelector(".ok")!.addEventListener("click", () => (bar.remove(), resolve(true)));
    bar.querySelector(".no")!.addEventListener("click", () => (bar.remove(), resolve(false)));
  });
}

/** 제목줄 끌기 예비 방법: 크롬 원격 데스크톱·터치 화면처럼 윈도우 기본 끌기(start_dragging)가 안 먹는 경우.
 *  기본 끌기가 되면 창이 마우스를 가져가서 여기로는 움직임이 안 오고, 안 되면 움직임이 계속 오므로 그때 옮김.
 *  마우스는 프로그램(extras.rs drag_follow)이 버튼을 뗄 때까지 커서를 따라 창을 옮김 (화면 이벤트로 옮기면 덜덜 떨림).
 *  터치는 기본 끌기가 아예 시작되지 않으므로 화면 이벤트로 직접 옮김 */
let manualDragging = false;
let manualDragHook: ((x: number, y: number, done: boolean) => void) | null = null;
function dragFallback() {
  let st: { pid: number; sx: number; sy: number; pos: Promise<{ x: number; y: number; f: number }>; moved: boolean } | null = null;
  let raf = 0;
  let want: { x: number; y: number } | null = null;
  const isDragTarget = (t: HTMLElement) =>
    t.hasAttribute?.("data-tauri-drag-region") && !t.closest("button, input, select, textarea, a, [contenteditable='true']");
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || !isDragTarget(e.target as HTMLElement)) return;
      const pos = (async () => {
        const f = await win.scaleFactor();
        const p = (await win.outerPosition()).toLogical(f);
        return { x: p.x, y: p.y, f };
      })();
      st = { pid: e.pointerId, sx: e.screenX, sy: e.screenY, pos, moved: false };
      if (e.pointerType !== "mouse") {
        try {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* 잡지 못해도 문서 전체에서 움직임을 받음 */
        }
      }
    },
    true,
  );
  document.addEventListener(
    "pointermove",
    async (e) => {
      if (!st || e.pointerId !== st.pid) return;
      if (e.pointerType === "mouse" && !(e.buttons & 1)) return finish(e);
      const dx = e.screenX - st.sx;
      const dy = e.screenY - st.sy;
      if (!st.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      // 마우스: 프로그램이 커서를 직접 따라가며 옮김 (부드러움, 진행 보드 넣기는 기존 방식 그대로)
      if (e.pointerType === "mouse") {
        if (!st.moved) void invoke("drag_follow").catch(() => {});
        st.moved = true;
        return;
      }
      st.moved = true;
      manualDragging = true;
      const cur = st;
      const p = await cur.pos;
      if (st !== cur) return;
      want = { x: p.x + dx, y: p.y + dy };
      manualDragHook?.(e.screenX * p.f, e.screenY * p.f, false);
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (want) void win.setPosition(new LogicalPosition(Math.round(want.x), Math.round(want.y))).catch(() => {});
        });
    },
    true,
  );
  const finish = async (e: PointerEvent) => {
    const cur = st;
    if (!cur || e.pointerId !== cur.pid) return;
    st = null;
    if (cur.moved && e.pointerType !== "mouse") {
      const p = await cur.pos;
      manualDragHook?.(e.screenX * p.f, e.screenY * p.f, true);
    }
    manualDragging = false;
  };
  document.addEventListener("pointerup", (e) => void finish(e), true);
  document.addEventListener("pointercancel", (e) => void finish(e), true);
}

/** 스티커 메모 창을 제목줄로 끄는 동안 마우스 위치를 진행 보드에 알려 줌. 손을 떼면 보드가 그 자리의 칸으로 넣고
    "wm-sticky-dropped"로 알려 주면 이 창은 닫힘 (내용은 저장됨. 진행 보드에서 두 번 누르면 다시 열림) */
function dropOnBoard(id: number) {
  let grabbing = false;
  let polling = false;
  document.querySelector(".bar")!.addEventListener("mousedown", (e) => {
    const t = e as MouseEvent;
    grabbing = t.button === 0 && !!(t.target as HTMLElement).closest("[data-tauri-drag-region]");
  });
  const send = (x: number, y: number, done: boolean) => emit("wm-sticky-drag", { id, x, y, done }).catch(() => {}); // 진행 보드·떼어 낸 칸 창 모두에
  // 예비 끌기(원격 데스크톱·터치)로 옮길 때는 그쪽에서 바로 알려 줌
  manualDragHook = (x, y, done) => {
    grabbing = false;
    void send(x, y, done);
  };
  win.onMoved(() => {
    if (!grabbing || polling || manualDragging) return;
    polling = true;
    const tick = async () => {
      const [x, y, down] = await invoke<[number, number, boolean]>("drag_cursor").catch(() => [0, 0, false] as [number, number, boolean]);
      await send(x, y, !down);
      if (down) window.setTimeout(tick, 80);
      else {
        polling = false;
        grabbing = false;
        window.setTimeout(unfade, 300);
      }
    };
    void tick();
  });
  // 그냥 누르기만 하고 끌지 않았으면 끝 (나중에 창이 저절로 옮겨질 때 잘못 넣지 않게)
  document.addEventListener("mouseup", () => {
    if (!polling) grabbing = false;
  });
  // 진행 보드 칸 위에 붙어 있는 동안 반투명(50%)으로: 어느 자리에 들어가는지 보이게 (12-24 숨형)
  const overBy = new Set<string>();
  const fade = () => document.body.classList.toggle("drag-over-board", overBy.size > 0);
  void listen("wm-sticky-over", (e) => {
    const p = e.payload as { id: number; over: boolean; from: string };
    if (p.id !== id) return;
    if (p.over) overBy.add(p.from);
    else overBy.delete(p.from);
    fade();
  });
  const unfade = () => {
    overBy.clear();
    fade();
  };
  document.addEventListener("mouseup", () => window.setTimeout(unfade, 300));
  void listen("wm-sticky-dropped", (e) => {
    const { id: to, title } = e.payload as { id: number; title: string };
    if (to !== id) return;
    toast(`"${title}" 목록에 넣었습니다`);
    window.setTimeout(() => document.querySelector<HTMLButtonElement>("#close")?.click(), 700);
  });
}

/* ======================= 고객 메모 창 ======================= */

/** ready: 내용을 다 넣어 창을 보여도 될 때 부름 (미리 만들어 둔 빈 창) */
async function noteView(id: number, ready?: () => Promise<void>) {
  let note = (await getNote(id)) as Note;
  if (!note) {
    app.innerHTML = `<p class="s-empty">메모를 찾을 수 없습니다.</p>`;
    await ready?.();
    return;
  }
  applyColor(note.color);
  app.innerHTML = `
    <div class="bar" data-tauri-drag-region>
      <button class="ic" id="new" title="새 메모">＋</button>
      <span class="title who" data-tauri-drag-region id="who"></span>
      <span class="date" data-tauri-drag-region id="date"></span>
      <button class="ic" id="folder" title="고객 서류 폴더 열기 (없으면 만들기)">📁</button>
      <button class="ic" id="color" title="메모 색 바꾸기">🎨</button>
      <button class="ic" id="pin" title="항상 위에 두기">📌</button>
      <button class="ic" id="more" title="더 보기">⋯</button>
      <button class="ic" id="close" title="메모 닫기 (내용은 저장됨)">✕</button>
    </div>
    <textarea id="body" spellcheck="false" placeholder="카톡 내용을 붙여넣거나 바로 쓰세요.&#10;첫 줄 예) 견] 홍길동 (소유자) 800101-1 단독소유 (거래처)"></textarea>
    <div class="foot">
      <select id="board" title="이 메모가 들어갈 목록"></select>
      <span id="rec" class="rec"></span>
      <button class="guide" id="review" title="이 메모로 BNK 심사의뢰서 엑셀 만들기 (관리 창에서 확인 창이 열림)" hidden>심사의뢰서</button>
      <div class="foot-btns" id="foot-btns" hidden>
        <span class="fb-lbl">피드백</span>
        ${FEEDBACKS.map((f) => `<button class="guide" data-fb="${f.key}" hidden>${f.label}</button>`).join("")}
      </div>
    </div>`;
  const ta = document.querySelector<HTMLTextAreaElement>("#body")!;
  const rec = document.querySelector<HTMLSpanElement>("#rec")!;
  // 제목줄 두 번 누르기 = 제목줄만 남게 '바'로 줄이기 ↔ 원래 크기 (12-28 숨형)
  const bar = document.querySelector<HTMLElement>(".bar")!;
  const roll = async () => {
    const f = await win.scaleFactor();
    const sz = (await win.innerSize()).toLogical(f);
    if (rolledFrom == null) {
      rolledFrom = { w: Math.round(sz.width), h: Math.round(sz.height) };
      // 바에는 보드 줄처럼 이름(고객이 아니면 첫 줄)만
      bar.dataset.roll = whoEl.textContent?.trim() || firstLine(ta.value) || "(빈 메모)";
      document.body.classList.add("rolled");
      const h = Math.ceil(bar.getBoundingClientRect().height) + 2; // 테두리
      await win.setMinSize(new LogicalSize(ROLL_W, h)).catch(() => {});
      await win.setSize(new LogicalSize(ROLL_W, h)).catch(() => {});
    } else {
      const { w, h } = rolledFrom;
      rolledFrom = null;
      document.body.classList.remove("rolled");
      await win.setSize(new LogicalSize(Math.max(220, w), Math.max(140, h))).catch(() => {});
      await win.setMinSize(new LogicalSize(220, 140)).catch(() => {});
      ta.focus();
    }
  };
  // 끌기 영역은 창이 마우스를 가져가서 dblclick이 안 올 수 있음 → 두 번째 누르기(detail 2)로 알아봄
  bar.addEventListener(
    "mousedown",
    (e) => {
      const t = e.target as HTMLElement;
      if (e.button !== 0 || e.detail !== 2 || !t.hasAttribute("data-tauri-drag-region")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void roll();
    },
    true,
  );
  const dateEl = document.querySelector<HTMLSpanElement>("#date")!;
  const whoEl = document.querySelector<HTMLSpanElement>("#who")!;
  // 제목줄에 고객 이름 (고객 메모가 아니면 비움)
  const showWho = (p: { isCustomer: boolean; name: string }) => {
    whoEl.textContent = p.isCustomer ? p.name : "";
    whoEl.title = whoEl.textContent;
  };
  const boardSel = document.querySelector<HTMLSelectElement>("#board")!;
  ta.value = note.body;

  const showDate = (s: string) => (dateEl.textContent = s.slice(0, 16));
  showDate(note.updated_at);
  let lastRec = ""; // 고객 인식 줄에 마지막으로 보인 글 (본문만 저장한 뒤 다시 보여 줌)

  async function refreshRecognized() {
    const p = parseNote(ta.value);
    const c = note.customer_id ? await getCustomer(note.customer_id) : null;
    showWho(p);
    rec.textContent = recognizedText(p, c);
    rec.title = rec.textContent;
    lastRec = rec.textContent;
    await win.setTitle(firstLine(ta.value).slice(0, 40) || "메모").catch(() => {});
  }

  async function fillBoards() {
    const boards = await listBoards();
    boardSel.innerHTML =
      `<option value="">목록 없음</option>` +
      boards.map((b) => `<option value="${b.id}" ${b.id === note.board_id ? "selected" : ""}>${esc(b.title)}</option>`).join("");
  }
  // 글이 들어가면 바로 보여 주고, 제목줄 이름·목록 고르기는 보이는 동안 채움 (12-28 숨형: 연달아 열 때 느림)
  await Promise.all([ready?.(), fillBoards(), refreshRecognized()]);

  // 메모 색(노랑=직접, 보라=중개)과 메모에 적힌 진행 금융사가 다르면 위에 띄워 물어봄. 색이 우선
  /** 한도 안내 문구: 직접 담당 금융사의 한도가 있을 때만 단추가 보임 */
  // 메모 아래 둘째 줄: 피드백 복사 단추 (12-29 숨형: 신조결과·심사접수·심사결과·기표완료, 문구는 설정에서 바꿈)
  const footBtns = document.querySelector<HTMLElement>("#foot-btns")!;
  const fbBtns = [...footBtns.querySelectorAll<HTMLButtonElement>("[data-fb]")];
  const texts = async () => feedbackTexts(ta.value, note.color, note.created_at, await loadAliases(), await loadFeedbacks());
  const showGuide = async () => {
    const [t, names] = await Promise.all([texts(), loadFeedbackNames()]);
    for (const b of fbBtns) {
      const v = t[b.dataset.fb as FeedbackKey];
      b.textContent = names[b.dataset.fb as FeedbackKey];
      b.hidden = !v;
      b.title = v ? `누르면 복사:\n\n${v}` : ""; // 마우스를 올리면 복사될 문구 (12-29 숨형)
    }
    footBtns.hidden = fbBtns.every((b) => b.hidden);
  };
  for (const b of fbBtns) {
    // 쓰는 중이면 문구가 바뀌었을 수 있어 마우스를 올릴 때 다시 만듦
    b.addEventListener("mouseenter", () => void showGuide());
    b.addEventListener("click", async () => {
      const v = (await texts())[b.dataset.fb as FeedbackKey];
      if (!v) return;
      await copyText(v);
      toast(`${b.textContent} 문구를 복사했습니다`);
    });
  }
  // 심사의뢰서 (12-29 숨형): 스티커 창은 작아서 확인 창은 관리 창의 고객 화면에서 띄움
  const reviewBtn = document.querySelector<HTMLButtonElement>("#review")!;
  const showReview = () => (reviewBtn.hidden = !note.customer_id);
  reviewBtn.addEventListener("click", async () => {
    await save();
    note = ((await getNote(id)) as Note) ?? note;
    if (!note.customer_id) return toast("아직 고객으로 인식되지 않았습니다");
    await emitTo("main", "wm-open-review", { id: note.customer_id });
  });

  async function askColor() {
    void showGuide();
    showReview();
    const old = document.querySelector<HTMLElement>(".s-color-ask");
    const c = note.customer_id ? await getCustomer(note.customer_id) : null;
    const latest = c ? await noteOfCustomer(c.id) : null; // 고객의 가장 새 메모만 기준
    const m = c && latest?.id === id ? await colorMismatch(c, note.color, await loadAliases()) : null;
    if (!m || !c) return old?.remove();
    const text = mismatchText(m);
    if (old?.dataset.text === text) return;
    old?.remove();
    const to = colorForKind(m.autoKind);
    const bar = document.createElement("div");
    bar.className = "s-confirm s-color-ask";
    bar.dataset.text = text;
    bar.innerHTML = `<div class="msg">${esc(text)}\n어느 쪽이 맞나요?</div><div class="btns"><button class="ok">${esc(colorOf(to).name)}(${esc(m.autoKind)})${m.autoKind === "중개" ? "로" : "으로"} 바꾸기</button><button class="no">색 그대로 (${esc(m.colorKind)})</button></div>`;
    document.body.appendChild(bar);
    bar.querySelector(".ok")!.addEventListener("click", async () => {
      bar.remove();
      note.color = to;
      applyColor(to);
      await updateNote(id, { color: to });
      void showGuide();
      notifyChanged("note", id);
    });
    bar.querySelector(".no")!.addEventListener("click", async () => {
      bar.remove();
      await ackColor(c.id, m.color, m.lender);
    });
  }
  askColor();

  // 자동 저장: 글을 멈추고 0.6초 뒤
  let t: number | undefined;
  let dirty = false;
  // 저장을 둘로 나눔 (12-28 숨형: 쓰다 멈출 때마다 버벅임)
  //  - 0.6초 쉬면 본문만 저장(가벼움)
  //  - 고객 정보 다시 읽기·다른 창 알림(무거움)은 2초 넘게 쉬거나, 메모에서 나가거나, Ctrl+S·닫기 때 한 번
  let needSync = false;
  let t2: number | undefined;
  async function quickSave() {
    if (!dirty) return;
    dirty = false;
    needSync = true;
    await updateNote(id, { body: ta.value }, true);
    if (!dirty && lastRec) rec.textContent = lastRec;
  }
  async function save() {
    clearTimeout(t);
    clearTimeout(t2);
    await quickSave();
    if (!needSync) return;
    needSync = false;
    const r = await syncNote(id);
    note = (await getNote(id)) as Note;
    showDate(note.updated_at);
    rec.textContent = recognizedText(r.parsed, r.customer);
    rec.title = rec.textContent;
    lastRec = rec.textContent;
    showWho(r.parsed);
    await win.setTitle(firstLine(ta.value).slice(0, 40) || "메모").catch(() => {});
    notifyChanged("note", id);
    askColor();
  }
  ta.addEventListener("input", () => {
    dirty = true;
    rec.textContent = "저장 중…";
    clearTimeout(t);
    clearTimeout(t2);
    t = window.setTimeout(() => void quickSave(), 600);
    t2 = window.setTimeout(() => void save(), 2000);
  });
  // 일정 줄 글자 고치기 (예: "18(수) 자서 1400 출" → "18일(금) 자서 1400 출", "20 기표" → "20일(일) 기표")
  // 쓰는 도중에는 바꾸지 않고, 메모에서 나가거나 Ctrl+S 할 때만. 이번에 새로 쓰거나 고친 줄만 고침
  let fixedBody = note.body;
  function fixSchedule() {
    const nb = normalizeScheduleText(ta.value, fixedBody);
    if (nb !== ta.value) {
      setTextKeepCaret(ta, nb);
      dirty = true;
    }
    fixedBody = nb;
  }
  // 신용점수 → 등급, 등급·LTV → BNK 금리 (12-31 숨형, 메모에서 나갈 때·Ctrl+S). 고칠 것이 없으면 바로 끝남
  let rateBody = note.body;
  async function fillRate() {
    const before = ta.value;
    const r = await withBnkRate(before, rateBody, note.customer_id).catch((e) => ({ body: null, error: String(e) }));
    if (ta.value !== before) return; // 그 사이 글을 더 썼으면 다음에
    if (r.error) rec.textContent = `등급·금리 못 넣음: ${r.error}`;
    else rateBody = r.body ?? before;
    if (r.body === null) return;
    setTextKeepCaret(ta, r.body);
    fixedBody = normalizeScheduleText(r.body, fixedBody);
    dirty = true;
    await save();
  }
  // 도로명 주소 자동 넣기: 지번 주소만 있으면 찾아서 다음 줄에 (승인키가 있을 때, 메모에서 나갈 때·Ctrl+S)
  async function fillRoad() {
    const before = ta.value;
    const nb = await withRoadAddr(before);
    const err = roadAddrFailed();
    if (err) rec.textContent = `도로명 주소 못 넣음: ${err}`;
    if (!nb || ta.value !== before) return; // 찾는 동안 글을 더 썼으면 다음에
    setTextKeepCaret(ta, nb);
    fixedBody = normalizeScheduleText(nb, fixedBody);
    dirty = true;
    save();
  }
  ta.addEventListener("blur", () => {
    fixSchedule();
    save();
    void fillRate().then(fillRoad);
  });
  window.addEventListener("beforeunload", () => void save());

  // □ ↔ ▣ : 그 줄을 두 번 누르면 바뀜 (Ctrl+Z로 되돌리기 가능)
  ta.addEventListener("dblclick", () => toggleMark(ta, "dblclick"));
  linkClicks(ta, toast);

  // Ctrl+S: 바로 저장, Ctrl+Enter: □ 넣기/체크, Ctrl+B: 줄 앞에 □ 넣기
  ta.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      clearTimeout(t);
      fixSchedule();
      save();
      void fillRate().then(fillRoad);
    } else if (e.ctrlKey && e.key === "Enter") {
      e.preventDefault();
      toggleMark(ta, "ctrl-enter");
    } else if (e.ctrlKey && e.key.toLowerCase() === "b") {
      e.preventDefault();
      addBox(ta);
    }
  });

  boardSel.addEventListener("change", async () => {
    await save();
    const b = boardSel.value ? Number(boardSel.value) : null;
    await moveNote(id, b);
    note = (await getNote(id)) as Note;
    notifyChanged("all");
    toast(b ? `"${boardSel.selectedOptions[0].text}" 목록으로 옮겼습니다` : "목록에서 뺐습니다");
  });

  document.querySelector("#new")!.addEventListener("click", async () => {
    const nid = await createNote({ board_id: note.board_id, color: note.color });
    const f = await win.scaleFactor();
    const p = (await win.outerPosition()).toLogical(f);
    await updateNote(nid, { x: p.x + 30, y: p.y + 30 });
    notifyChanged("all");
    await openNoteWindow(nid);
  });

  document.querySelector("#color")!.addEventListener("click", (e) => {
    e.stopPropagation();
    colorPicker(e.currentTarget as HTMLElement, note.color, async (k) => {
      note.color = k;
      applyColor(k);
      await updateNote(id, { color: k });
      askColor();
    });
  });

  let onTop = false;
  const pinBtn = document.querySelector<HTMLButtonElement>("#pin")!;
  pinBtn.addEventListener("click", async () => {
    onTop = !onTop;
    await win.setAlwaysOnTop(onTop);
    pinBtn.classList.toggle("on", onTop);
    toast(onTop ? "항상 위에 둡니다" : "항상 위 해제");
  });

  document.querySelector("#folder")!.addEventListener("click", async () => {
    await save();
    note = (await getNote(id)) as Note;
    const c = note.customer_id ? await getCustomer(note.customer_id) : null;
    if (!c) {
      toast("첫 줄에 고객 이름을 먼저 써 주세요");
      return;
    }
    try {
      const path = await locateFolder(c);
      if (!path) {
        const lost = canAutoCreate(c) ? "폴더가 없습니다." : "연결된 폴더가 없습니다. 옛 폴더가 있으면 직접 열어 주세요.";
        if (!(await confirmBar(`${lost} 새로 만들까요?\n${folderName(c)}`, "만들기"))) return;
        toast(madeText(await createFolder(c)));
        return;
      }
      await invoke("open_folder", { path });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  });

  const moreItems = (): Parameters<typeof menu>[2] => [
      {
        label: "고객 정보 화면에서 보기",
        run: async () => {
          await save();
          note = (await getNote(id)) as Note;
          if (!note.customer_id) return toast("아직 고객으로 인식되지 않았습니다");
          await emitTo("main", "wm-open-customer", { id: note.customer_id });
        },
      },
      {
        label: "이전 내용 보기…",
        run: async () => {
          await save();
          await openPrev(document.body, id, ta.value, async (body) => {
            setTextKeepCaret(ta, body);
            fixedBody = rateBody = body; // 되살린 옛 날짜 줄은 고치지 않음
            dirty = true;
            await save();
            toast("이전 내용으로 되살렸습니다");
          });
        },
      },
      "-",
      {
        label: "이 메모 삭제",
        danger: true,
        run: async () => {
          if (rolledFrom != null) await roll(); // 줄인 메모에서는 팝업이 안 보이므로 먼저 펼침
          const how = await askDeleteNotes([id]);
          if (!how) return;
          clearTimeout(t);
          dirty = false;
          await deleteNotes([id], how === "both");
          notifyChanged("note-deleted", id);
          notifyChanged("all");
          await win.destroy();
        },
      },
    ];
  document.querySelector("#more")!.addEventListener("click", (e) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu(r.left, r.bottom, moreItems());
  });

  // 제목줄 우클릭: 브라우저 기본 메뉴 대신 메모 기능 메뉴
  const press = (sel: string) => () => document.querySelector<HTMLButtonElement>(sel)!.click();
  document.querySelector(".bar")!.addEventListener("contextmenu", (e) => {
    const me = e as MouseEvent;
    me.preventDefault();
    me.stopPropagation();
    menu(me.clientX, me.clientY, [
      { label: "새 메모", run: press("#new") },
      { label: "고객 서류 폴더 열기", run: press("#folder") },
      { label: "메모 색 바꾸기", run: press("#color") },
      { label: `${onTop ? "● " : ""}항상 위에 두기`, run: press("#pin") },
      "-",
      ...moreItems(),
      "-",
      { label: "메모 닫기", run: press("#close") },
    ]);
  });

  document.querySelector("#close")!.addEventListener("click", async () => {
    clearTimeout(t);
    // 빈 메모는 저장하지 않고 아예 지움 (✕·ESC 모두)
    if (!ta.value.trim()) {
      // 고객의 마지막 메모를 비워서 닫는 것이면 고객도 지울지 물음. 취소하면 창을 그대로 둠
      if ((await deletePlan([id])).last.length) {
        if (rolledFrom != null) await roll();
        const how = await askDeleteNotes([id]);
        if (!how) return;
        await deleteNotes([id], how === "both");
      } else await removeEmptyNote(id);
      dirty = false;
      notifyChanged("note-deleted", id);
      notifyChanged("all");
      await win.destroy();
      return;
    }
    // 점수를 쓰고 바로 닫아도 등급·금리가 들어가게. 조견표를 읽는 데 오래 걸리면 기다리지 않음
    await Promise.race([fillRate(), new Promise((r) => setTimeout(r, 800))]);
    await save();
    await updateNote(id, { is_open: 0 });
    notifyChanged("note", id);
    await win.destroy();
  });

  rememberGeometry((g) => updateNote(id, g));
  dropOnBoard(id);

  await listen(CHANGED, async (e) => {
    const p = e.payload as { kind: string; id: number };
    // 목록 메모에서 이 메모를 지웠으면 창도 닫음
    if (p.kind === "note-deleted" && p.id === id) {
      clearTimeout(t);
      dirty = false;
      await win.destroy();
      return;
    }
    if (p.kind === "board" || p.kind === "all") {
      note = ((await getNote(id)) as Note) ?? note;
      await fillBoards();
    }
    // 관리 창(고객 상세)에서 이 메모를 고쳤으면 내용·색을 다시 불러옴
    if (p.kind === "note" && p.id === id && !dirty && !needSync) {
      const fresh = await getNote(id);
      if (!fresh) return;
      note = fresh;
      applyColor(note.color);
      askColor();
      if (fresh.body !== ta.value) {
        const pos = ta.selectionStart;
        ta.value = fresh.body;
        fixedBody = rateBody = fresh.body;
        ta.setSelectionRange(pos, pos);
        showDate(note.updated_at);
        await refreshRecognized();
      }
    }
  });

  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  if (!ta.value) ta.setSelectionRange(0, 0);
}

/* ======================= 목록 메모 창 ======================= */

async function boardView(id: number) {
  let board = (await getBoard(id)) as Board;
  if (!board) {
    app.innerHTML = `<p class="s-empty">목록을 찾을 수 없습니다.</p>`;
    return;
  }
  applyColor(board.color);
  document.body.classList.add("board");
  app.innerHTML = `
    <div class="bar" data-tauri-drag-region>
      <span class="title" data-tauri-drag-region id="title" title="두 번 눌러 이름 바꾸기"></span>
      <button class="ic" id="add" title="이 목록에 새 고객 메모">＋</button>
      <button class="ic" id="more" title="목록 설정">⋯</button>
      <button class="ic" id="close" title="목록 닫기">✕</button>
    </div>
    <ul id="list" class="list"></ul>`;
  const titleEl = document.querySelector<HTMLSpanElement>("#title")!;
  const list = document.querySelector<HTMLUListElement>("#list")!;
  titleEl.textContent = board.title;

  async function render() {
    board = ((await getBoard(id)) as Board) ?? board;
    titleEl.textContent = board.title;
    applyColor(board.color);
    const notes = await notesOfBoard(id);
    list.innerHTML =
      notes
        .map(
          (n) =>
            `<li draggable="true" data-id="${n.id}" title="${esc(firstLine(n.body))}"><span class="t">${esc(
              firstLine(n.body) || "(빈 메모)",
            )}</span></li>`,
        )
        .join("") + `<li class="drop-end" aria-hidden="true"></li>`;
  }
  await render();

  list.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-id]");
    if (li) openNoteWindow(Number(li.dataset.id));
  });

  list.addEventListener("contextmenu", async (e) => {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-id]");
    if (!li) return;
    e.preventDefault();
    const nid = Number(li.dataset.id);
    const boards = (await listBoards()).filter((b) => b.id !== id);
    menu(e.clientX, e.clientY, [
      { label: "메모 열기", run: () => openNoteWindow(nid) },
      "-",
      ...boards.map((b) => ({
        label: `→ ${b.title}(으)로 옮기기`,
        run: async () => {
          await moveNote(nid, b.id);
          notifyChanged("all");
        },
      })),
      ...(boards.length ? (["-"] as const) : []),
      {
        label: "목록에서 빼기",
        run: async () => {
          await moveNote(nid, null);
          notifyChanged("all");
        },
      },
      "-",
      {
        label: "메모 삭제",
        danger: true,
        run: async () => {
          const how = await askDeleteNotes([nid]);
          if (!how) return;
          await deleteNotes([nid], how === "both");
          notifyChanged("note-deleted", nid);
          notifyChanged("all");
        },
      },
    ]);
  });

  // 끌어서 옮기기 (같은 목록 안 순서 바꾸기, 다른 목록 창으로 옮기기)
  list.addEventListener("dragstart", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-id]");
    if (!li || !e.dataTransfer) return;
    e.dataTransfer.setData("text/plain", `wm-note:${li.dataset.id}`);
    e.dataTransfer.effectAllowed = "move";
    li.classList.add("dragging");
  });
  list.addEventListener("dragend", () => list.querySelector(".dragging")?.classList.remove("dragging"));
  list.addEventListener("dragover", (e) => {
    e.preventDefault();
    list.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
    ((e.target as HTMLElement).closest("li") ?? list.querySelector(".drop-end"))?.classList.add("over");
  });
  list.addEventListener("dragleave", () => list.querySelectorAll(".over").forEach((x) => x.classList.remove("over")));
  list.addEventListener("drop", async (e) => {
    e.preventDefault();
    list.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
    const text = e.dataTransfer?.getData("text/plain") ?? "";
    const before = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-id]");
    const beforeId = before ? Number(before.dataset.id) : null;
    const m = text.match(/^wm-note:(-?\d+)$/);
    if (m) {
      const nid = Number(m[1]);
      if (nid === beforeId) return;
      await moveNote(nid, id, beforeId);
      notifyChanged("all");
    } else if (text.trim()) {
      // 카톡 등에서 글을 끌어다 놓으면 새 고객 메모로
      const nid = await createNote({ board_id: id, body: text.trim() });
      if (beforeId) await moveNote(nid, id, beforeId);
      await syncNote(nid);
      notifyChanged("all");
      await openNoteWindow(nid);
    }
  });

  document.querySelector("#add")!.addEventListener("click", async () => {
    const nid = await createNote({ board_id: id });
    notifyChanged("all");
    await openNoteWindow(nid);
  });

  titleEl.addEventListener("dblclick", () => renameBoard());
  async function renameBoard() {
    titleEl.contentEditable = "true";
    titleEl.focus();
    document.getSelection()?.selectAllChildren(titleEl);
    const done = async () => {
      titleEl.contentEditable = "false";
      const v = (titleEl.textContent ?? "").trim() || board.title;
      if (v !== board.title) {
        await updateBoard(id, { title: v });
        notifyChanged("board", id);
      }
      titleEl.textContent = v;
    };
    titleEl.addEventListener("blur", done, { once: true });
    titleEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        titleEl.blur();
      }
    });
  }

  document.querySelector("#more")!.addEventListener("click", (e) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu(r.left - 120, r.bottom, [
      { label: "이름 바꾸기", run: () => renameBoard() },
      {
        label: "색 바꾸기",
        run: () =>
          colorPicker(document.querySelector("#more")!, board.color, async (k) => {
            await updateBoard(id, { color: k });
            applyColor(k);
            board.color = k;
          }),
      },
      "-",
      {
        label: "목록 삭제 (메모는 남음)",
        danger: true,
        run: async () => {
          if (!(await confirmBar(`"${board.title}" 목록을 지울까요?\n안의 고객 메모는 지워지지 않습니다.`, "삭제"))) return;
          await deleteBoard(id);
          notifyChanged("all");
          await win.destroy();
        },
      },
    ]);
  });

  document.querySelector("#close")!.addEventListener("click", async () => {
    await updateBoard(id, { is_open: 0 });
    notifyChanged("board", id);
    await win.destroy();
  });

  rememberGeometry((g) => updateBoard(id, g));
  await listen(CHANGED, () => render());
}

/* ======================= 진행 보드 창 (목록들을 한 창에 칸으로) ======================= */

/** 진행 보드: 칸·제목줄·메뉴처럼 보이는 곳만 클릭되고, 투명한 곳은 클릭이 뒤(바탕화면)로 지나가게.
 *  보이는 곳의 사각형을 계속 알려 주면 프로그램(extras.rs)이 마우스 위치에 따라 켜고 끔. 끌어 옮기는 중에는 잠시 끔 */
function clickThrough() {
  let dragging = false;
  let raf = 0;
  let last = "";
  /** 보이는 곳의 사각형. 끄는 중(pad)에는 칸마다 자석이 붙는 거리만큼 넓힘(magnet.ts SIDE·BELOW) */
  const rectsOf = (pad: boolean) =>
    [...document.querySelectorAll<HTMLElement>(".bar, .kb-col, .s-empty, body > *:not(#app):not(script)")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => (pad ? [r.left - 40, r.top - 40, r.width + 80, r.height + 40 + 24] : [r.left, r.top, r.width, r.height]).map((v) => Math.round(v)));
  const send = () => {
    raf = 0;
    if (dragging) return;
    const rects = rectsOf(false);
    const key = JSON.stringify(rects);
    if (key === last) return;
    last = key;
    void invoke("set_hit_rects", { rects }).catch(() => {});
  };
  const later = () => {
    if (!raf) raf = requestAnimationFrame(send);
  };
  new ResizeObserver(later).observe(document.body);
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
  document.addEventListener("scroll", later, true);
  window.addEventListener("resize", later);
  // 끄는 동안: 전에는 창 전체가 받게 해서, 떼어 낸 칸 창의 투명한 아래쪽이 그 밑에 있는 다른 칸 창을 가려
  // 위 칸에서 아래 칸으로 옮길 수 없었음 (12-28 숨형). 이제 칸 둘레(자석 거리)만 받고 나머지는 밑의 창으로 지나가게
  document.addEventListener("dragstart", () => {
    dragging = true;
    last = "";
    void invoke("set_hit_rects", { rects: rectsOf(true) }).catch(() => {});
  }, true);
  const end = () => {
    if (!dragging) return;
    dragging = false;
    later();
  };
  document.addEventListener("dragend", end, true);
  document.addEventListener("drop", end, true);
  later();
}

/** 금융사 이름표 글자를 알약 한가운데로. 글꼴마다 글자가 위·아래로 치우친 정도가 달라, 실제 글자 높이와 글줄 위치를 재서 맞춤 */
function centerTags(root: HTMLElement) {
  const ctx = document.createElement("canvas").getContext("2d");
  const tags = [...root.querySelectorAll<HTMLElement>(".kb-tag > span")];
  if (!ctx || !tags.length) return;
  const cs = getComputedStyle(tags[0]);
  ctx.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * 10}px ${cs.fontFamily}`; // 작은 글자는 잰 값이 정수로 뭉개져 10배로 재서 나눔
  /** 글자 가운데가 글줄(밑선)보다 얼마나 위에 있는지 */
  const middle = (sample: string) => {
    const m = ctx.measureText(sample);
    return (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 20;
  };
  const dpr = window.devicePixelRatio || 1;
  const snap = (v: number) => Math.round(v * dpr) / dpr; // 화면 점에 맞춰 그려지는 자리
  // 높이가 0인 표시를 잠깐 넣어 밑선 자리를 잼
  const probes = tags.map((t) => {
    const p = document.createElement("i");
    p.style.cssText = "display:inline-block;width:0;height:0";
    t.append(p);
    return p;
  });
  const moves = tags.map((t, i) => {
    const box = t.parentElement!.getBoundingClientRect();
    const want = (snap(box.top) + snap(box.bottom)) / 2 + middle(t.textContent ?? "");
    return snap(want) - probes[i].getBoundingClientRect().bottom;
  });
  tags.forEach((t, i) => {
    t.textContent = t.textContent; // 표시 빼기
    t.style.transform = `translateY(${moves[i]}px)`; // top은 1px 단위로만 그려져 transform으로 옮김
  });
}

/** 메모를 띄울 높이: 누른 줄 바로 아래 (12-23 숨형). 화면 아래가 모자라면 줄 바로 위, 둘 다 모자라면 넓은 쪽. 줄은 가리지 않음 */
function besideRow(rowTop: number, rowBottom: number, h: number, top: number, bottom: number): { y: number; room: number } {
  const below = bottom - rowBottom;
  const above = rowTop - top;
  if (h <= below || (h > above && below >= above)) return { y: rowBottom, room: below };
  return { y: Math.max(top, rowTop - h), room: above };
}

/** 내용 보기 팝업 너비 */
const PEEK_W = 340;
/** 같은 줄을 이 시간(ms) 안에 다시 누르면 두 번 누르기로 봄 (12-22 숨형: 0.45초는 너무 빨라서 힘듦) */
const DOUBLE_MS = 1000;
/** 숫자 1,234 꼴 (한 번 만들어 계속 씀: toLocaleString은 부를 때마다 느림) */
const KR_NUM = new Intl.NumberFormat("ko-KR");

/** 메모의 구분선(ㅡㅡㅡ…) 바로 아래 첫 줄 = 숨형이 참고로 쓰는 한 줄 → 보드에서 이름 옆에 연하게 (12-31 숨형) */
function lineAfterRule(body: string): string {
  const lines = body.split(/\r?\n/);
  const i = lines.findIndex((l) => /^\s*[ㅡ─━—―\-=_]{3,}\s*$/.test(l));
  if (i < 0) return "";
  const t = lines.slice(i + 1).find((l) => l.trim())?.trim() ?? "";
  // 구분선 아래가 바로 체크리스트(▣ 완료 / □ 할 일)면 숨형이 쓴 메모가 아님 → 띄우지 않음
  return new RegExp(`^[${DONE_MARKS}${TODO_MARKS}]`).test(t) ? "" : t.slice(0, 60);
}

/** 진행 보드. only가 있으면 보드에서 떼어 낸 그 칸 하나만 보여 주는 창 (라벨 col-칸번호). only = -1 이면 떼어 낸 검색 칸 창 (라벨 col-search) */
async function kanbanView(only = 0) {
  document.body.classList.add("kanban");
  const me = win.label;
  applyColor("yellow");
  // 검색 칸 (12-30 숨형 A안): 보드 맨 왼쪽. 떼어 내면 따로 창(only = -1)
  const SX = only === -1;
  const withSx = SX || !only;
  if (SX) document.body.classList.add("sx-only");
  app.innerHTML = `
    <div class="bar" data-tauri-drag-region>
      <span class="title" data-tauri-drag-region id="kb-title">진행 보드</span>
      <button class="ic kb-txt" id="kb-addcol" title="새 칸(목록) 만들기">＋ 칸 추가</button>
      <button class="ic" id="kb-min" title="작게 내리기">—</button>
      <button class="ic" id="close" title="보드 닫기 (관리 창 '스티커 메모'에서 다시 열기)">✕</button>
    </div>
    <div id="cols" class="kb-cols">${
      withSx
        ? `<section class="kb-col kb-sx"${SX ? "" : " hidden"}>
          <header class="kb-head">
            <span class="kb-grip" data-tauri-drag-region draggable="false" title="끌어서 ${SX ? "창" : "보드"} 옮기기">⠿</span><span class="kb-st">검색</span><span class="kb-n" id="sx-n"></span>
            <button class="ic" id="sx-out" title="${SX ? "보드에 다시 붙이기" : "떼어 내기 (따로 두기)"}">${SX ? "⇤" : "⇱"}</button>
          </header>
          <div class="kb-sx-box"><input id="sx-q" placeholder="이름·전화·메모 (Ctrl+F)" spellcheck="false" autocomplete="off"><button class="ic" id="sx-x" title="지우기" hidden>✕</button></div>
          <ul class="kb-list" id="sx-list"></ul>
        </section>`
        : ""
    }<div id="kb-boards" class="kb-boards"></div></div>`;
  const colsEl = document.querySelector<HTMLDivElement>("#cols")!;
  const boardsEl = document.querySelector<HTMLDivElement>("#kb-boards")!;
  const sxEl = document.querySelector<HTMLElement>(".kb-sx");
  const titleEl = document.querySelector<HTMLSpanElement>("#kb-title")!;
  /** 팝업이 방금 닫힌 메모 (같은 줄을 다시 눌러 닫을 때 바로 다시 열리지 않게) */
  let peekClosed = { id: 0, at: 0 };
  /** 지금 팝업이 떠 있는 메모, 그리고 마우스를 누른 순간에 떠 있던 메모 (누르면 팝업이 저절로 닫히므로 미리 적어 둠) */
  let peekShown = 0;
  let peekAtPress = 0;
  await listen("wm-peek-closed", (e) => {
    const p = e.payload as { id: number; to: string };
    if (p.to !== me) return;
    peekClosed = { id: Number(p.id), at: Date.now() };
    if (peekShown === peekClosed.id) peekShown = 0;
  });
  void preparePeekWindow().catch(() => {});
  window.setTimeout(prepareSpare, 1500); // 두 번 누르면 바로 뜨게 빈 스티커 창도 미리

  // 끌거나 이름을 쓰는 중에 보드를 다시 그리면 잡고 있던 줄이 없어져 옮기기가 취소됨 (12-23 숨형: 여러 명을 빠르게 옮기면 되돌아감)
  // → 그동안과 옮긴 것을 저장하는 동안에는 그리지 않고, 끝난 뒤 한 번에 그림
  let pressed = false; // 줄·칸 머리를 누르고 있거나 끄는 중
  let saving = 0; // 아직 저장 중인 옮기기 수
  const busy = () => pressed || saving > 0 || !!colsEl.querySelector('.kb-new, .kb-autoin, .kb-titlein, [contenteditable="true"]');
  /** 보드 줄 하나 그리기 (그리기 전체와, 메모 하나만 바뀌었을 때 비교에 같이 씀) */
  function rowHtml(n: Note & { auto?: boolean; done?: boolean }, b: Board, cu: Customer | undefined, qs: Quote[], aliases: AliasMap, boardName: Map<number, string>): string {
    const p = parseNote(n.body);
    const name = (n.title || "").trim() || (p.isCustomer && p.name) || cu?.name || firstLine(n.body) || "(빈 메모)";
    const kind = cu ? kindWithColor(cu, n.color) : "";
    // 내 담당이 아닌 금융사면 이름표. 자건(빨강)도 다른 금융사로 진행했으면 표시
    const who = kind || "자건";
    const tag = cu && kind !== "직접" && (kind || cu.lender) ? `<span class="kb-tag" title="${who}${cu.lender ? ` · ${esc(cu.lender)}` : ""}"><span>${esc(shortLender(cu.lender) || who)}</span></span>` : "";
    // 칸 이름과 같은 상태 글은 겹치는 정보라 뺌
    const same = cu?.sub_status.replace(/\s/g, "") === b.title.replace(/\s/g, "");
    const sub = cu?.sub_status && !same ? `<span class="kb-sub">${esc(cu.sub_status)}</span>` : "";
    // 이름 오른쪽 빈 자리: 자서·기표 예정 칸은 날짜, 나머지는 진행금액 (12-22 숨형 2안)
    const date = planDate(b.title, n, cu?.funded_at ?? "");
    const amt = cu ? customerAmount(cu, qs, aliases) : 0;
    const amtText = KR_NUM.format(amt);
    const right = date
      ? `<span class="kb-r day${isLate(date, today()) ? " late" : ""}" title="${isLate(date, today()) ? "예정일 지남 · " : ""}${amt ? `진행금액 ${amtText}만원` : ""}">${mdLabel(date)}</span>`
      : amt
        ? `<span class="kb-r">${amtText}</span>`
        : "";
    // 줄 색 = 그 스티커 메모의 제목줄 색 (보드 칸 색과 관계없이)
    // 자동으로 보이는 줄: 끌어 옮기지 않음. 원래 있는 칸 이름을 오른쪽에
    if (n.auto) {
      const home = n.board_id ? boardName.get(n.board_id) ?? "" : "보드 밖";
      return `<li class="kb-auto${n.done ? " done" : ""}" draggable="false" data-id="${n.id}" style="--note:${colorOf(n.color).bar}" title="${n.done ? "▣ 마침 · 우클릭 '끝남'으로 빼기" : "메모에 □ 표시가 있어 자동으로 보입니다"} · 한 번: 내용 보기 · 두 번: 스티커"><div class="kb-row">${n.done ? `<span class="kb-done">▣</span>` : ""}<b class="kb-name">${esc(name)}</b>${tag}${sub}<span class="kb-r kb-home">${esc(home)}</span></div></li>`;
    }
    const memo = lineAfterRule(n.body);
    const memoHtml = memo ? `<span class="kb-memo">${esc(memo)}</span>` : "";
    return `<li draggable="true" data-id="${n.id}" style="--note:${colorOf(n.color).bar}" title="${memo ? `${esc(memo)} · ` : ""}한 번: 내용 보기 · 두 번: 스티커로 펼치기"><div class="kb-row"><b class="kb-name">${esc(name)}</b>${memoHtml}${tag}${sub}${right}</div></li>`;
  }
  // 마지막으로 그린 줄: 메모 id → 그 줄 (메모 하나만 바뀐 알림이면 이것과 비교해 같으면 다시 그리지 않음)
  let shown = new Map<number, { bid: number; html: string; cid: number | null; old: boolean }>();
  // 기표 완료 칸(대시보드 맨 끝 칸)은 이번 달만 보이고 지난달 이전은 한 줄로 접음 (12-29 숨형)
  let doneBid = 0;
  let oldOpen = false;
  const isOld = (n: Note, cu: Customer | undefined, bid: number, dates: Map<number, string>) => {
    if (bid !== doneBid || !cu || !n.customer_id) return false;
    const day = fundedDay(cu, dates);
    return !!day && day < today().slice(0, 7);
  };
  let autoShown = new Set<number>();
  let lastAliases: AliasMap = new Map();
  let lastBoards: Board[] = [];
  /** 메모 하나가 바뀐 알림: 이 창에 보이는 줄이 실제로 달라지는지 (12-28 숨형: 쓰다 멈출 때마다 보드 전체를 다시 그려 버벅임).
   *  돌려주는 값: 다시 그려야 하면 true. 모르면 true (안전하게 다시 그림) */
  async function rowChanged(id: number): Promise<boolean> {
    const before = shown.get(id);
    if (autoShown.has(id)) return true;
    const n = await getNote(id);
    if (!n) return !!before;
    // 자동으로 모으는 칸 글자(□ 용증 등)가 들어 있으면 그 칸 줄이 생기거나 없어질 수 있음
    for (const b of lastBoards) if (b.auto_kw && autoWords(b.auto_kw).some((w) => n.body.includes(w))) return true;
    const mine = lastBoards.find((b) => b.id === n.board_id);
    if (!mine && !before) return false; // 이 창에 없는 메모
    if (!mine || !before || before.bid !== mine.id || before.cid !== n.customer_id) return true;
    const names = new Map(lastBoards.map((b) => [b.id, b.title]));
    if (n.customer_id == null) return rowHtml(n, mine, undefined, [], lastAliases, names) !== before.html;
    // 기표일이 바뀌어 이번 달 ↔ 지난달 이전으로 넘어가면 다시 그림
    if (mine.id === doneBid) {
      const cu = await getCustomer(n.customer_id);
      if (isOld(n, cu ?? undefined, mine.id, fundedDates(cu ? [cu] : [], await fundedRows())) !== before.old) return true;
      if (before.old && !oldOpen) return false; // 접혀서 안 보이는 줄
    }
    // 고객 정보(금액·이름표)가 바뀌면 같은 고객의 다른 줄도 달라지므로 그 줄들도 같이 비교
    const [cu, qs] = await Promise.all([getCustomer(n.customer_id), listQuotes(n.customer_id)]);
    for (const [nid, r] of shown) {
      if (r.cid !== n.customer_id || (r.old && !oldOpen)) continue;
      const m = nid === id ? n : await getNote(nid);
      const mb = m && lastBoards.find((b) => b.id === m.board_id);
      if (!m || !mb || mb.id !== r.bid || rowHtml(m, mb, cu ?? undefined, qs, lastAliases, names) !== r.html) return true;
    }
    return false;
  }
  /* ---------- 검색 칸 ---------- */
  const sxQ = document.querySelector<HTMLInputElement>("#sx-q");
  let sxTurn = 0;
  /** 검색 결과 그리기. 동명이인은 전화 뒷자리로, 그래도 같으면 접수자까지 붙여 구분 */
  async function runSearch() {
    if (!sxEl || !sxQ) return;
    const my = ++sxTurn;
    const q = sxQ.value.trim();
    document.querySelector<HTMLElement>("#sx-x")!.hidden = !q;
    const listEl = document.querySelector<HTMLUListElement>("#sx-list")!;
    const nEl = document.querySelector<HTMLElement>("#sx-n")!;
    if (!q) {
      listEl.innerHTML = "";
      nEl.textContent = "";
      return;
    }
    const [notes, custs, boards] = await Promise.all([allNotesCached(), allCustomers(), listBoards()]);
    if (my !== sxTurn) return;
    const cmap = new Map(custs.map((c) => [c.id, c]));
    const bname = new Map(boards.map((b) => [b.id, b]));
    const hits = notes.filter((n) => noteMatches(`${n.title || ""}\n${n.body}`, q));
    const rows = hits.slice(0, 100).map((n) => {
      const cu = n.customer_id ? cmap.get(n.customer_id) : undefined;
      const p = parseNote(n.body);
      const name = (n.title || "").trim() || (p.isCustomer && p.name) || cu?.name || firstLine(n.body) || "(빈 메모)";
      const tel = (cu?.phone || p.phone || "").replace(/\D/g, "");
      return { n, cu, name, tail: tel.length >= 4 ? tel.slice(-4) : "", who: cu ? cu.partner || cu.referrer || "" : "" };
    });
    const sameName = new Map<string, number>();
    for (const r of rows) sameName.set(r.name, (sameName.get(r.name) ?? 0) + 1);
    const sameTail = new Map<string, number>();
    for (const r of rows) sameTail.set(`${r.name}|${r.tail}`, (sameTail.get(`${r.name}|${r.tail}`) ?? 0) + 1);
    nEl.textContent = hits.length > 100 ? `100+` : String(hits.length);
    listEl.innerHTML =
      rows
        .map(({ n, name, tail, who }) => {
          const b = n.board_id ? bname.get(n.board_id) : undefined;
          const c = b ? colorOf(b.color) : null;
          const twin = (sameName.get(name) ?? 0) > 1;
          // 전화 뒷자리는 늘 보임(이름이 같아도 바로 구분). 이름·뒷자리까지 같으면 접수자도
          const extra = [tail && `‥${tail}`, twin && ((sameTail.get(`${name}|${tail}`) ?? 0) > 1 || !tail) && who].filter(Boolean).join(" · ");
          return `<li draggable="true" data-id="${n.id}" style="--note:${colorOf(n.color).bar}" title="${esc(firstLine(n.body))} · 한 번: 내용 보기 · 두 번: 스티커"><div class="kb-row"><b class="kb-name">${esc(name)}</b>${extra ? `<span class="kb-sub${twin ? " twin" : ""}">${esc(extra)}</span>` : ""}<span class="kb-where"${c ? ` style="--where:${c.bar}"` : ""}>${esc(b ? b.title : "보드 밖")}</span></div></li>`;
        })
        .join("") || `<li class="kb-sx-none">찾는 메모가 없습니다</li>`;
  }
  if (sxQ) {
    let t: number | undefined;
    sxQ.addEventListener("input", () => {
      clearTimeout(t);
      t = window.setTimeout(() => void runSearch(), 120);
    });
    sxQ.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && sxQ.value) {
        e.stopPropagation();
        e.preventDefault();
        sxQ.value = "";
        void runSearch();
      }
    });
    document.querySelector("#sx-x")!.addEventListener("click", () => {
      sxQ.value = "";
      void runSearch();
      sxQ.focus();
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f" && sxEl && !sxEl.hidden) {
        e.preventDefault();
        sxQ.focus();
        sxQ.select();
      }
    });
    document.querySelector("#sx-out")!.addEventListener("click", async () => {
      if (SX) {
        // 보드에 다시 붙이기
        await setSetting("kb_search_out", "0");
        notifyChanged("all");
        return void win.destroy();
      }
      const at = await rowScreen(sxEl!);
      const r = sxEl!.getBoundingClientRect();
      await setSetting("kb_search_geo", JSON.stringify({ x: at.x, y: at.y, w: Math.max(200, Math.round(r.width) + 8), h: 520 }));
      await setSetting("kb_search_out", "1");
      sxEl!.hidden = true;
      await openSearchWindow();
      notifyChanged("all");
    });
  }

  let drawing = 0;
  async function render() {
    if (SX) {
      // 떼어 낸 검색 창: 보드에 다시 붙였으면 닫고, 아니면 결과만 새로
      if ((await getSetting("kb_search_out")) !== "1") return void win.destroy();
      return void runSearch();
    }
    const my = ++drawing;
    if (sxEl) {
      sxEl.hidden = (await getSetting("kb_search_out")) === "1";
      if (sxQ?.value.trim()) void runSearch();
    }
    const all = await listBoards();
    // 떼어 낸 칸은 보드에서 빼고 자기 창에만
    const boards = only ? all.filter((b) => b.id === only) : all.filter((b) => !b.detached);
    if (only && !boards.length) return void win.destroy(); // 칸이 지워졌으면 창도 닫음
    if (only && !boards[0].detached) return void win.destroy(); // 다른 곳에서 다시 붙였으면 닫음
    const custs = new Map((await allCustomers()).map((c) => [c.id, c]));
    const aliases = await loadAliases();
    const quotes = new Map<number, Awaited<ReturnType<typeof allQuotes>>>();
    for (const q of await allQuotes()) quotes.set(q.customer_id, [...(quotes.get(q.customer_id) ?? []), q]);
    // 자동으로 모으는 칸(용도증빙 등): 그 칸 메모 + 다른 칸에 있으면서 "□ 용증" 줄이 있는 메모(옮기지 않고 함께 보임)
    const lists: (Note & { auto?: boolean; done?: boolean })[][] = await Promise.all(boards.map((b) => (b.auto_kw ? notesOfAutoBoard(b) : notesOfBoard(b.id))));
    const boardName = new Map(all.map((b) => [b.id, b.title]));
    const dash = await dashBoards();
    const doneId = dash[dash.length - 1]?.id ?? 0;
    const dates = boards.some((b) => b.id === doneId) ? fundedDates([...custs.values()], await fundedRows()) : new Map<number, string>();
    if (my !== drawing) return; // 더 나중에 시작한 그리기가 있으면 옛 내용으로 덮지 않음
    if (busy()) return rerender();
    shown = new Map();
    autoShown = new Set();
    lastAliases = aliases;
    lastBoards = boards;
    doneBid = doneId;
    const olds = new Set(lists.flatMap((l, i) => l.filter((n) => !n.auto && isOld(n, n.customer_id ? custs.get(n.customer_id) : undefined, boards[i].id, dates)).map((n) => n.id)));
    const total = lists.reduce((n, l) => n + l.filter((x) => !x.auto && !olds.has(x.id)).length, 0);
    titleEl.textContent = `진행 보드 · ${total}명`;
    const keepScroll = new Map([...colsEl.querySelectorAll<HTMLElement>(".kb-col[data-bid]")].map((c) => [c.dataset.bid, c.querySelector(".kb-list")!.scrollTop]));
    const sx = colsEl.scrollLeft;
    boardsEl.innerHTML = boards
      .map((b, i) => {
        const c = colorOf(b.color);
        const now = lists[i].filter((n) => n.auto || !olds.has(n.id));
        const old = lists[i].filter((n) => !n.auto && olds.has(n.id));
        const draw = (l: typeof now) => l
          .map((n) => {
            const html = rowHtml(n, b, n.customer_id ? custs.get(n.customer_id) : undefined, n.customer_id ? (quotes.get(n.customer_id) ?? []) : [], aliases, boardName);
            if (!n.auto) shown.set(n.id, { bid: b.id, html, cid: n.customer_id, old: olds.has(n.id) });
            else autoShown.add(n.id);
            return html;
          })
          .join("");
        const rows = draw(now);
        // 접혀 있으면 줄을 만들지 않음 (수백 명이라 느려지지 않게)
        const oldRows = oldOpen ? draw(old) : "";
        if (!oldOpen) for (const n of old) shown.set(n.id, { bid: b.id, html: "", cid: n.customer_id, old: true });
        const fold = old.length ? `<li class="kb-fold"><button data-oldfold aria-expanded="${oldOpen}">지난달 이전 ${old.length}명 <span aria-hidden="true">${oldOpen ? "▴" : "▾"}</span></button></li>${oldRows}` : "";
        return `<section class="kb-col" data-bid="${b.id}"${b.auto_kw ? ` data-auto="1"` : ""} style="--bar:${c.bar};--body:${c.body};--row:${c.row}">
          <header class="kb-head" draggable="true" title="끌어서 칸 순서 바꾸기 · 이름 두 번 눌러 바꾸기">
            <span class="kb-grip" data-tauri-drag-region draggable="false" title="끌어서 보드 옮기기">⠿</span><span class="kb-t">${esc(b.title)}</span>${b.auto_kw ? `<span class="kb-autoic" title="자동으로 모음: 메모에 □ ${esc(autoWords(b.auto_kw).join(" / □ "))} 줄">자동</span>` : ""}<span class="kb-n">${now.length}</span>
            <button class="ic" data-add="${b.id}" title="이 칸에 새 고객 메모">＋</button>
            <button class="ic" data-more="${b.id}" title="칸 설정">⋯</button>
          </header>
          <ul class="kb-list">${rows}<li class="drop-end" aria-hidden="true"></li>${fold}</ul>
        </section>`;
      })
      .join("") || `<p class="s-empty">칸이 없습니다. <button class="ic kb-txt" data-addcol>＋ 칸 추가</button></p>`;
    colsEl.querySelectorAll<HTMLElement>(".kb-col[data-bid]").forEach((c) => {
      const st = keepScroll.get(c.dataset.bid);
      if (st) c.querySelector(".kb-list")!.scrollTop = st;
    });
    colsEl.scrollLeft = sx;
    centerTags(colsEl);
  }
  let rt: number | undefined;
  function rerender() {
    clearTimeout(rt);
    rt = window.setTimeout(() => (busy() ? rerender() : void render()), 80);
  }
  await render();
  clickThrough();
  // 옮기기 저장은 놓은 순서대로 하나씩. 다 끝나면 다른 창에 한 번만 알림
  let saves: Promise<boolean> = Promise.resolve(true);
  /** 돌려주는 값: 저장됐는지 */
  function saveInOrder(fn: () => Promise<unknown>): Promise<boolean> {
    saving++;
    saves = saves
      .then(fn)
      .then(() => true)
      .catch((err) => {
        toast(`옮기지 못했습니다: ${String(err)}`);
        return false;
      })
      .finally(() => {
        if (--saving) return;
        notifyChanged("all");
        rerender();
      });
    return saves;
  }
  colsEl.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement;
    pressed = e.button === 0 && !t.closest(".kb-grip, button") && !!t.closest("li[data-id], .kb-head");
  });
  document.addEventListener("pointerup", () => (pressed = false), true);
  // 창 밖에서 손을 떼어 알림을 못 받은 경우
  document.addEventListener("pointermove", (e) => {
    if (!(e.buttons & 1)) pressed = false;
  }, true);

  /** 내용 보기 팝업을 띄울 화면 좌표: 줄의 오른쪽 끝에 맞춰 왼쪽으로 펼침 (12-22 숨형). 화면 왼쪽을 넘으면 화면 끝에 맞춤 */
  async function rowScreen(li: HTMLElement) {
    const f = await win.scaleFactor();
    const p = (await win.innerPosition()).toLogical(f);
    const r = li.getBoundingClientRect();
    const s = window.screen as Screen & { availLeft?: number; availTop?: number };
    const top = s.availTop ?? 0;
    return { x: Math.round(Math.max(s.availLeft ?? 0, p.x + r.right - PEEK_W)), y: Math.round(p.y + r.top), f, top, bottom: top + s.availHeight, row: { x: p.x + r.left, y: p.y + r.top, w: r.width, h: r.height } };
  }

  /** 두 번 누른 줄 바로 아래(화면 좌표)에 스티커를 줄 오른쪽 끝에 맞춰 왼쪽으로 펼침. 화면 밖으로 나가지 않게 맞춤 */
  async function openAtRow(li: HTMLElement) {
    const nid = Number(li.dataset.id);
    const [n, f, pos] = await Promise.all([getNote(nid), win.scaleFactor(), win.innerPosition()]);
    if (!n) return;
    const p = pos.toLogical(f);
    const r = li.getBoundingClientRect();
    const s = window.screen as Screen & { availLeft?: number; availTop?: number };
    const L = s.availLeft ?? 0;
    const T = s.availTop ?? 0;
    const x = Math.round(Math.max(L, Math.min(p.x + r.right - n.w, L + s.availWidth - n.w)));
    const y = Math.round(besideRow(p.y + r.top, p.y + r.bottom, n.h, T, T + s.availHeight).y);
    await openNoteWindow(nid, { x, y, f });
  }

  // 한 번 누르면 줄 바로 아래에 내용 보기 팝업(고칠 수 있음, 다시 누르면 접기), 두 번 누르면 스티커로 열기.
  // 팝업이 줄을 가리지 않으므로 두 번째 누름도 여기로 옴
  let lastClick = { id: 0, at: 0 };
  let peekTurn = 0; // 두 번 누르면 아직 안 뜬 팝업은 취소
  const dropPeek = () => {
    peekTurn++;
    peekShown = 0;
    void emitTo("peek", "wm-peek-hide", {}).catch(() => {});
  };
  colsEl.addEventListener("pointerdown", () => (peekAtPress = peekShown), true);
  colsEl.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-addcol]")) return void document.querySelector<HTMLButtonElement>("#kb-addcol")!.click();
    if (t.closest("[data-oldfold]")) {
      oldOpen = !oldOpen;
      return void render();
    }
    const add = t.closest<HTMLElement>("[data-add]");
    if (add) return void newNoteIn(Number(add.dataset.add));
    const more = t.closest<HTMLElement>("[data-more]");
    if (more) return void colMenu(Number(more.dataset.more), more);
    const li = t.closest<HTMLLIElement>("li[data-id]");
    if (!li || e.detail > 1) return;
    const slow = lastClick.id === Number(li.dataset.id) && Date.now() - lastClick.at < DOUBLE_MS;
    lastClick = { id: Number(li.dataset.id), at: slow ? 0 : Date.now() };
    // 천천히 두 번 누른 것
    if (slow) {
      dropPeek();
      return void openAtRow(li);
    }
    const nid = Number(li.dataset.id);
    // 열린 팝업이 있는 줄을 다시 누르면 닫기만 함
    if (peekAtPress === nid || (peekClosed.id === nid && Date.now() - peekClosed.at < 500)) return dropPeek();
    const turn = ++peekTurn;
    void (async () => {
      const at = await rowScreen(li);
      const open = (await getNote(nid))?.is_open;
      if (turn !== peekTurn) return;
      // 이미 스티커 창으로 열려 있는 메모는 그 창을 줄 아래로 (두 곳에서 고치다 내용이 엇갈리지 않게 팝업은 안 띄움)
      if (open) return void openAtRow(li);
      peekShown = nid;
      await emitTo("peek", "wm-peek-show", { id: nid, ...at, from: me }).catch(() => {});
    })();
  });
  colsEl.addEventListener("dblclick", (e) => {
    const t = e.target as HTMLElement;
    const li = t.closest<HTMLLIElement>("li[data-id]");
    if (li) {
      dropPeek();
      openAtRow(li);
      return;
    }
    const head = t.closest<HTMLElement>(".kb-t");
    if (head) renameCol(head);
  });

  async function newNoteIn(bid: number) {
    const nid = await createNote({ board_id: bid });
    await render();
    const li = colsEl.querySelector<HTMLElement>(`li[data-id="${nid}"]`);
    if (li) await openAtRow(li);
    else await openNoteWindow(nid);
    notifyChanged("all");
  }

  function renameCol(el: HTMLElement) {
    const bid = Number(el.closest<HTMLElement>(".kb-col")!.dataset.bid);
    const old = el.textContent ?? "";
    el.contentEditable = "true";
    el.focus();
    document.getSelection()?.selectAllChildren(el);
    el.addEventListener(
      "blur",
      async () => {
        el.contentEditable = "false";
        const v = (el.textContent ?? "").trim() || old;
        el.textContent = v;
        if (v !== old) {
          await updateBoard(bid, { title: v });
          notifyChanged("board", bid);
        }
      },
      { once: true },
    );
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        el.blur();
      }
    });
  }

  /** 자동으로 보이는 줄의 우클릭: 색, "□ 용증 → ▣ 끝남" (그러면 이 칸에서 빠짐) */
  async function autoRowMenu(li: HTMLElement, nid: number, bid: number, x: number, y: number) {
    const n = await getNote(nid);
    const b = await getBoard(bid);
    if (!n || !b) return;
    const words = autoWords(b.auto_kw);
    menu(x, y, [
      {
        color: n.color,
        pick: async (k) => {
          li.style.setProperty("--note", colorOf(k).bar);
          await updateNote(nid, { color: k });
          notifyChanged("note", nid);
        },
      },
      {
        label: `${words[0] ?? ""} 끝남 (이 칸에서 빼기)`,
        run: async () => {
          // □가 남아 있으면 ▣로 바꾸고 칸에서 뺌
          const fresh = await getNote(nid);
          const body = fresh && autoDone(fresh.body, words);
          if (body) {
            await updateNote(nid, { body }, true);
            await syncNote(nid);
            notifyChanged("note", nid);
          }
          await hideFromAuto(b, [nid]);
          notifyChanged("all");
          toast(`${li.querySelector(".kb-name")?.textContent ?? ""}: ${words[0] ?? ""} 끝남으로 뺐습니다`);
        },
      },
    ]);
  }

  /** 보드 줄 제목 정하기 (12-28 숨형): 줄 자리에 입력 칸. Enter·다른 곳 누르기 = 저장, ESC = 그대로, 비우면 자동(고객 이름·첫 줄) */
  async function editRowTitle(li: HTMLElement, nid: number) {
    const row = li.querySelector<HTMLElement>(".kb-row");
    if (!row || li.querySelector(".kb-titlein")) return;
    const cur = (await getNote(nid))?.title ?? "";
    const inp = document.createElement("input");
    inp.className = "kb-titlein";
    inp.value = cur || (li.querySelector(".kb-name")?.textContent ?? "");
    inp.placeholder = "보드에 보일 제목 · 비우면 자동(고객 이름·첫 줄)";
    li.appendChild(inp);
    inp.focus();
    inp.select();
    let done = false;
    const save = async (ok: boolean) => {
      if (done) return;
      done = true;
      const auto = !cur && inp.value.trim() === (li.querySelector(".kb-name")?.textContent ?? "").trim();
      const v = auto ? "" : inp.value.trim();
      inp.remove();
      if (!ok || v === cur) return rerender();
      await updateNote(nid, { title: v });
      notifyChanged("all");
      toast(v ? "제목을 정했습니다" : "제목을 자동으로 되돌렸습니다");
    };
    inp.addEventListener("mousedown", (e) => e.stopPropagation());
    inp.addEventListener("click", (e) => e.stopPropagation());
    inp.addEventListener("dblclick", (e) => e.stopPropagation());
    inp.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      e.stopPropagation();
      if (e.key === "Enter") void save(true);
      if (e.key === "Escape") void save(false);
    });
    inp.addEventListener("blur", () => void save(true));
  }

  /** 자동 모으기 글자 정하기: 칸 제목 자리에 입력 칸. 비우면 끔 */
  function editAutoKw(col: HTMLElement, cur: string) {
    const bid = Number(col.dataset.bid);
    const head = col.querySelector<HTMLElement>(".kb-head")!;
    if (head.querySelector(".kb-autoin")) return;
    const inp = document.createElement("input");
    inp.className = "kb-autoin";
    inp.value = cur;
    inp.placeholder = "□ 뒤 글자 (예: 용증, 용도증빙) · 비우면 끔";
    inp.title = "메모에 '□ 글자' 줄이 있으면 옮기지 않고 이 칸에 함께 보입니다. 쉼표로 여러 개";
    head.appendChild(inp);
    inp.focus();
    inp.select();
    let done = false;
    const save = async (ok: boolean) => {
      if (done) return;
      done = true;
      const v = autoWords(inp.value).join(",");
      inp.remove();
      if (!ok || v === cur) return rerender();
      await updateBoard(bid, { auto_kw: v });
      notifyChanged("all");
      toast(v ? `메모에 □ ${autoWords(v).join(" / □ ")} 줄이 있으면 이 칸에 함께 보입니다` : "자동 모으기를 껐습니다");
    };
    inp.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") void save(true);
      if (e.key === "Escape") void save(false);
    });
    inp.addEventListener("blur", () => void save(true));
  }

  /** 칸 ⋯ 메뉴. at이 있으면 그 자리(칸 제목 오른쪽 클릭한 곳)에 띄움 */
  async function colMenu(bid: number, anchor: HTMLElement, at?: { x: number; y: number }) {
    const b = await getBoard(bid);
    if (!b) return;
    await loadStatuses(); // 설정에서 진행 상태를 바꿨을 수 있음
    const r = anchor.getBoundingClientRect();
    const top = only
      ? [
          { label: "보드에 다시 붙이기", run: () => void attachCol(bid) },
          { label: "칸 작게 내리기", run: () => void win.minimize() },
        ]
      : [
          { label: "이 칸 떼어 내기 (따로 두기)", run: () => void detachCol(bid, anchor.closest<HTMLElement>(".kb-col")!) },
          { label: "＋ 새 칸 추가", run: () => document.querySelector<HTMLButtonElement>("#kb-addcol")!.click() },
          { label: "보드 작게 내리기", run: () => void win.minimize() },
          { label: "보드 닫기", run: () => document.querySelector<HTMLButtonElement>("#close")!.click() },
        ];
    menu(at ? at.x : r.left - 120, at ? at.y : r.bottom, [
      {
        color: b.color,
        pick: async (k) => {
          await updateBoard(bid, { color: k });
          notifyChanged("board", bid);
        },
      },
      ...top,
      "-",
      { label: "이름 바꾸기", run: () => renameCol(anchor.closest(".kb-col")!.querySelector<HTMLElement>(".kb-t")!) },
      {
        label: b.auto_kw ? `자동 모으기: □ ${autoWords(b.auto_kw).join(", ")} (바꾸기·끄기)` : "□ 줄로 자동 모으기…",
        run: () => editAutoKw(anchor.closest<HTMLElement>(".kb-col")!, b.auto_kw),
      },
      ...(b.auto_kw
        ? [
            {
              label: `▣ ${autoWords(b.auto_kw)[0]} 마친 메모 모두 빼기`,
              run: async () => {
                const col = anchor.closest<HTMLElement>(".kb-col")!;
                const ids = [...col.querySelectorAll<HTMLElement>("li.kb-auto.done")].map((x) => Number(x.dataset.id));
                if (!ids.length) return toast("▣ 로 마친 메모가 없습니다");
                if (!(await confirmBar(`▣ 로 마친 메모 ${ids.length}개를 이 칸에서 뺄까요?\n(메모는 지워지지 않고 원래 칸에 그대로 있습니다)`, "모두 빼기"))) return;
                await hideFromAuto(b, ids);
                notifyChanged("all");
                toast(`${ids.length}개를 뺐습니다`);
              },
            },
          ]
        : []),
      {
        label: b.on_dash !== 0 ? "진행 상태와 관계없는 목록으로" : "진행 상태로 바꾸기",
        run: async () => {
          const why = await whyKeepStatus(bid);
          if (why) return toast(why);
          await updateBoard(bid, { on_dash: b.on_dash !== 0 ? 0 : 1 });
          notifyChanged("all");
          toast(b.on_dash !== 0 ? "진행 상태와 관계없는 목록으로 바꿨습니다" : "진행 상태로 바꿨습니다");
        },
      },
      "-",
      {
        label: "칸 삭제 (메모는 남음)",
        danger: true,
        run: async () => {
          const why = await whyKeepStatus(bid);
          if (why) return toast(why);
          if (!(await confirmBar(`"${b.title}" 칸을 지울까요?\n안의 고객 메모는 지워지지 않습니다.`, "삭제"))) return;
          await deleteBoard(bid);
          notifyChanged("all");
        },
      },
    ]);
  }

  /** 칸 떼어 내기: 지금 자리 그대로 따로 창으로 */
  async function detachCol(bid: number, colEl: HTMLElement) {
    const at = await rowScreen(colEl);
    const r = colEl.getBoundingClientRect();
    await updateBoard(bid, { detached: 1, x: at.x, y: at.y, w: Math.max(200, Math.round(r.width) + 8), h: 520 });
    await openColWindow(bid);
    notifyChanged("all");
  }
  /** 떼어 낸 칸을 보드에 다시 붙임 (보드 순서 자리로) */
  async function attachCol(bid: number) {
    await updateBoard(bid, { detached: 0 });
    notifyChanged("all");
    await win.destroy();
  }

  // 오른쪽 클릭: 메모 열기·다른 칸으로·빼기·삭제
  colsEl.addEventListener("contextmenu", async (e) => {
    // 칸 제목 오른쪽 클릭 = ⋯ 버튼과 같은 메뉴
    const head = (e.target as HTMLElement).closest<HTMLElement>(".kb-col[data-bid] .kb-head");
    if (head) {
      e.preventDefault();
      const more = head.querySelector<HTMLElement>("[data-more]")!;
      return void colMenu(Number(more.dataset.more), more, { x: e.clientX, y: e.clientY });
    }
    const li = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-id]");
    if (!li) return;
    e.preventDefault();
    const nid = Number(li.dataset.id);
    const bid = Number(li.closest<HTMLElement>(".kb-col")!.dataset.bid);
    if (li.classList.contains("kb-auto")) return void autoRowMenu(li, nid, bid, e.clientX, e.clientY);
    const boards = (await listBoards()).filter((b) => b.id !== bid);
    const color = (await getNote(nid))?.color ?? "";
    // 색 고르기 줄 → '빼기·삭제' 한 줄(옛 '스티커로 펼치기' 자리, 12-24 숨형) → 다른 칸으로 옮기기
    menu(e.clientX, e.clientY, [
      {
        color,
        pick: async (k) => {
          li.style.setProperty("--note", colorOf(k).bar);
          await updateNote(nid, { color: k });
          notifyChanged("note", nid);
        },
      },
      [
        {
          label: "보드에서 빼기",
          run: async () => {
            await moveNote(nid, null);
            notifyChanged("all");
          },
        },
        {
          label: "메모 삭제",
          danger: true,
          run: async () => {
            const how = await askDeleteNotes([nid]);
            if (!how) return;
            await deleteNotes([nid], how === "both");
            notifyChanged("note-deleted", nid);
            notifyChanged("all");
          },
        },
      ],
      { label: "제목 정하기…", run: () => editRowTitle(li, nid) },
      ...(boards.length ? (["-"] as const) : []),
      ...boards.map((b) => ({
        label: `→ ${b.title}(으)로 옮기기`,
        run: async () => {
          await moveNote(nid, b.id);
          notifyChanged("all");
        },
      })),
    ]);
  });

  // 끌어서 옮기기: 고객 줄(칸 안 순서·다른 칸으로), 칸 머리(칸 순서), 카톡 글(새 메모)
  const clearOver = () => colsEl.querySelectorAll(".over, .over-col").forEach((x) => x.classList.remove("over", "over-col"));
  const mag = magnet(colsEl);
  // 칸을 옮겨 서류 폴더도 따라 옮겨졌을 때 안내 (옮기는 일은 관리 창이 함)
  if (!only) await listen("wm-folder-moved", (e) => toast(String(e.payload)));
  // 스티커 메모 창을 보드 위로 끌어 와서 놓으면 그 칸의 붙은 자리로 넣음. 끄는 동안 칸 테두리로 표시
  let overSticky = 0; // 지금 이 보드 칸 위에 붙어 있는 스티커 창
  await listen("wm-sticky-drag", async (e) => {
    const p = e.payload as { id: number; x: number; y: number; done: boolean };
    if (!(await win.isVisible().catch(() => false)) || (await win.isMinimized().catch(() => false))) return;
    const f = await win.scaleFactor();
    const ip = await win.innerPosition();
    const cx = (p.x - ip.x) / f;
    const cy = (p.y - ip.y) / f;
    clearOver();
    // 스티커 창에 "이 보드 칸 위에 붙음"을 알려 반투명하게 (바뀔 때만)
    const tell = (over: boolean) => {
      if ((overSticky === p.id) === over) return;
      overSticky = over ? p.id : 0;
      void emit("wm-sticky-over", { id: p.id, over, from: me }).catch(() => {});
    };
    if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) {
      tell(false);
      return mag.clear();
    }
    const spot = mag.pull(cx, cy, p.id);
    tell(!!spot && !p.done);
    if (!spot) return;
    if (!p.done) return spot.col.classList.add("over-col");
    const title = spot.col.querySelector(".kb-t")?.textContent ?? "";
    mag.land();
    if (!(await saveInOrder(() => moveNote(p.id, spot.boardId, spot.beforeId)))) return;
    await emit("wm-sticky-dropped", { id: p.id, title }).catch(() => {});
  });
  let dragKind: "note" | "col" | "" = "";
  let dragNote: number | null = null;
  // ⠿(보드 옮기기)를 잡고 끌 때는 칸 순서 바꾸기가 시작되지 않게
  let gripDown = false;
  colsEl.addEventListener("mousedown", (e) => (gripDown = !!(e.target as HTMLElement).closest(".kb-grip")), true);
  colsEl.addEventListener("dragstart", (e) => {
    const t = e.target as HTMLElement;
    if (gripDown) return void e.preventDefault();
    if (!e.dataTransfer) return;
    const head = t.closest<HTMLElement>(".kb-head");
    if (head) {
      const col = head.closest<HTMLElement>(".kb-col")!;
      e.dataTransfer.setData("text/plain", `wm-board:${col.dataset.bid}`);
      e.dataTransfer.effectAllowed = "move";
      col.classList.add("dragging");
      dragKind = "col";
      return;
    }
    const li = t.closest<HTMLLIElement>("li[data-id]");
    if (!li) return;
    if (li.classList.contains("kb-auto")) return void e.preventDefault();
    e.dataTransfer.setData("text/plain", `wm-note:${li.dataset.id}`);
    e.dataTransfer.effectAllowed = "move";
    dragNote = Number(li.dataset.id);
    dragKind = "note";
  });
  colsEl.addEventListener("dragend", () => {
    colsEl.querySelectorAll(".dragging").forEach((x) => x.classList.remove("dragging"));
    clearOver();
    mag.clear();
    pressed = false;
    dragKind = "";
    dragNote = null;
  });
  // 붙은 줄이 끼어들어 마우스 밑의 것이 바뀐 순간에 놓아도 받음 (안 받으면 빈 칸 제목 바로 아래에 놓을 때 되돌아감)
  colsEl.addEventListener("dragenter", (e) => {
    if (dragKind !== "col" && mag.pull(e.clientX, e.clientY, dragNote)) e.preventDefault();
  });
  colsEl.addEventListener("dragover", (e) => {
    if (dragKind !== "col") {
      if (mag.pull(e.clientX, e.clientY, dragNote)) e.preventDefault();
      return;
    }
    const col = (e.target as HTMLElement).closest<HTMLElement>(".kb-col[data-bid]");
    if (!col) return;
    e.preventDefault();
    clearOver();
    col.classList.add("over-col");
  });
  // 보드 밖으로 나가면 떼어 냄
  colsEl.addEventListener("dragleave", (e) => {
    if (!colsEl.contains(e.relatedTarget as Node | null)) mag.clear();
  });
  colsEl.addEventListener("drop", async (e) => {
    const text = e.dataTransfer?.getData("text/plain") ?? "";
    const mb = text.match(/^wm-board:(\d+)$/);
    if (mb) {
      const col = (e.target as HTMLElement).closest<HTMLElement>(".kb-col[data-bid]");
      if (!col) return;
      e.preventDefault();
      clearOver();
      const bid = Number(col.dataset.bid);
      const from = Number(mb[1]);
      if (from === bid) return;
      const ids = (await listBoards()).map((b) => b.id).filter((x) => x !== from);
      const r = col.getBoundingClientRect();
      const at = ids.indexOf(bid) + (e.clientX > r.left + r.width / 2 ? 1 : 0);
      ids.splice(at, 0, from);
      for (let i = 0; i < ids.length; i++) await updateBoard(ids[i], { sort: i + 1 });
      notifyChanged("all");
      return;
    }
    const m = text.match(/^wm-note:(-?\d+)$/);
    const nid = m ? Number(m[1]) : null;
    const spot = mag.pull(e.clientX, e.clientY, nid);
    if (!spot) return;
    e.preventDefault();
    mag.land();
    colsEl.querySelectorAll<HTMLElement>(".kb-col[data-bid]").forEach((c) => (c.querySelector(".kb-n")!.textContent = String(c.querySelectorAll("li[data-id]:not(.kb-fold ~ li)").length)));
    if (nid !== null) void saveInOrder(() => moveNote(nid, spot.boardId, spot.beforeId));
    else if (text.trim())
      void saveInOrder(async () => {
        const made = await createNote({ board_id: spot.boardId, body: text.trim() });
        if (spot.beforeId) await moveNote(made, spot.boardId, spot.beforeId);
        else await syncNote(made);
      });
    else rerender(); // 글이 아닌 것을 놓음 → 붙은 줄만 치움
  });

  // 칸 추가: 맨 끝에 이름 쓰는 칸
  document.querySelector("#kb-addcol")!.addEventListener("click", () => {
    if (colsEl.querySelector(".kb-new")) return;
    colsEl.querySelector(".s-empty")?.remove();
    const box = document.createElement("section");
    box.className = "kb-col kb-new";
    box.innerHTML = `<header class="kb-head"><input placeholder="칸 이름 (예: 자서 예정)" /></header>`;
    colsEl.appendChild(box);
    colsEl.scrollLeft = colsEl.scrollWidth;
    const inp = box.querySelector("input")!;
    inp.focus();
    let done = false;
    const finish = async (ok: boolean) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      box.remove();
      if (ok && v) {
        await createBoard(v);
        notifyChanged("all");
      }
      render();
    };
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") finish(true);
      else if (e.key === "Escape") {
        e.stopPropagation();
        finish(false);
      }
    });
    inp.addEventListener("blur", () => finish(true));
  });

  document.querySelector("#kb-min")!.addEventListener("click", () => win.minimize());
  document.querySelector("#close")!.addEventListener("click", async () => {
    await saves; // 옮긴 것을 다 저장한 뒤 닫음
    // 떼어 낸 칸 창은 닫기만 (다음에 진행 보드를 열 때 같은 자리에 다시 열림)
    if (!only) await setSetting("kanban_open", "0");
    await win.destroy();
  });

  rememberGeometry((g) => (SX ? setSetting("kb_search_geo", JSON.stringify(g)) : only ? updateBoard(only, g) : setSetting("kanban_geo", JSON.stringify(g))));
  await listen(CHANGED, async (e) => {
    const p = e.payload as { kind: string; id?: number };
    if (p.kind === "font") return;
    // 메모 하나의 글만 바뀌었으면, 보드에 보이는 줄이 달라질 때만 다시 그림
    if (p.kind === "note" && p.id != null && !(await rowChanged(p.id).catch(() => true))) return;
    rerender();
  });
}

/* ======================= 내용 보기 팝업 (진행 보드에서 한 번 클릭) ======================= */

/** 진행 보드를 열 때 숨긴 채 미리 만들어 두고, 줄을 누르면("wm-peek-show") 내용을 넣어 바로 보여 줌.
    내용을 바로 고칠 수 있음(0.6초 뒤 자동 저장). 다른 곳을 누르거나 ESC면 저장하고 숨김 */
async function peekView() {
  document.body.classList.add("peek");
  applyColor("yellow");
  app.innerHTML = `<textarea class="pk" spellcheck="false"></textarea>`;
  const ta = document.querySelector<HTMLTextAreaElement>(".pk")!;
  // 숨긴 채 만들어도 윈도우에서 보이는 경우가 있어, 줄을 누르기 전까지는 확실히 치움 (숨기고 화면 밖으로)
  const putAway = () => invoke("hide_peek").catch(() => {});
  await putAway();
  let id = 0;
  let from = "kanban";
  let shown = false;
  let showing = false; // 띄우는 중 (이때는 숨기지 않음)
  let t: number | undefined;
  let dirty = false;
  // 스티커와 같이: 0.6초 쉬면 본문만, 2초 쉬거나 닫을 때 고객 정보·알림 (12-28)
  let needSync = false;
  let t2: number | undefined;
  const quickSave = async () => {
    if (!dirty || !id) return;
    dirty = false;
    needSync = true;
    await updateNote(id, { body: ta.value }, true);
  };
  const save = async () => {
    clearTimeout(t);
    clearTimeout(t2);
    await quickSave();
    if (!needSync || !id) return;
    needSync = false;
    await syncNote(id);
    notifyChanged("note", id);
  };
  linkClicks(ta, toast);
  ta.addEventListener("input", () => {
    dirty = true;
    clearTimeout(t);
    clearTimeout(t2);
    t = window.setTimeout(() => void quickSave(), 600);
    t2 = window.setTimeout(() => void save(), 2000);
  });
  // 띄우기와 치우기가 겹치면 띄운 창이 화면 밖으로 갈 수 있어 온 순서대로 하나씩 함
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = (fn: () => Promise<void>) => (queue = queue.then(fn, fn));
  const hide = async () => {
    if (!showing) await inOrder(doHide);
  };
  const doHide = async () => {
    if (!shown) return void (await putAway()); // 아무 줄도 누르지 않았는데 창이 보이면(빈 창) 그냥 치움
    shown = false;
    await save();
    await putAway();
    await emitTo(from, "wm-peek-closed", { id, to: from }).catch(() => {});
  };
  const show = async (p: { id: number; x: number; y: number; f: number; top: number; bottom: number; row: { x: number; y: number; w: number; h: number }; from?: string }) => {
    if (shown) await save();
    from = p.from || "kanban";
    const n = await getNote(p.id);
    if (!n) return;
    showing = true;
    id = p.id;
    applyColor(n.color);
    ta.value = n.body;
    ta.scrollTop = 0;
    // 내용 길이에 맞춰 높이, 자리가 모자라면 그만큼 줄이고 스크롤. 이 창은 화면 밖에 있으므로 화면 크기·배율은 보드가 알려 준 값을 씀
    ta.style.height = "auto";
    const want = Math.max(60, Math.min(640, ta.scrollHeight + 4));
    ta.style.height = "";
    const at = besideRow(p.row.y, p.row.y + p.row.h, want, p.top, p.bottom);
    const h = Math.min(want, at.room);
    const y = at.y;
    await win.setPosition(new PhysicalPosition(Math.round(p.x * p.f), Math.round(y * p.f))).catch(() => {});
    await win.setSize(new LogicalSize(PEEK_W, h)).catch(() => {});
    await win.show().catch(() => {});
    await win.setFocus().catch(() => {});
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.scrollTop = 0;
    shown = true;
    showing = false;
  };
  await listen("wm-peek-show", (e) => void inOrder(() => show(e.payload as Parameters<typeof show>[0]).finally(() => (showing = false))));
  await win.onFocusChanged(({ payload }) => {
    if (!payload) void hide();
  });
  await listen("wm-peek-hide", () => void inOrder(doHide)); // 띄우는 중이어도 다 띄운 뒤 치움
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void hide();
    }
  }, true);
}

/** ESC: 열린 확인 막대·메뉴·색 고르기·이름 바꾸기가 있으면 그것만 닫고, 없으면 이 스티커 창을 닫음(✕와 같음).
 *  메모 목록(진행 보드·떼어 낸 칸·목록 창)은 ESC로 닫지 않음 (12-24 숨형) */
function escToClose(closeWin: boolean) {
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    const cancel = document.querySelector<HTMLButtonElement>(".s-confirm .no");
    if (cancel) return cancel.click();
    const pop = document.querySelector(".s-menu, .s-pop, .s-prev");
    if (pop) return pop.remove();
    const editing = document.querySelector<HTMLElement>('[contenteditable="true"]');
    if (editing) return editing.blur();
    if (closeWin) document.querySelector<HTMLButtonElement>("#close")?.click();
  });
}

/** 미리 숨겨 둔 빈 스티커 창: 메모 번호를 받으면 그 메모 창이 되어 보임 (lib.rs use_spare) */
async function spareView() {
  let used = false;
  await listen("wm-spare-use", async (e) => {
    const p = e.payload as { label: string; id: number };
    if (used || p.label !== win.label) return;
    used = true;
    const show = async () => {
      await win.show().catch(() => {});
      await win.setFocus().catch(() => {});
    };
    try {
      await loadStatuses(); // 기다리는 사이 설정에서 바뀌었을 수 있음
      await noteView(p.id, show);
      escToClose(true);
    } catch (err) {
      app.innerHTML = `<p class="s-empty">열지 못했습니다: ${esc(err)}</p>`;
      await show();
    }
  });
  await invoke("spare_ready");
}

export async function startSticky(params: URLSearchParams) {
  try {
    await openDb(true);
    await applyFont();
    dragFallback();
    await listen(CHANGED, (e) => {
      if ((e.payload as { kind: string }).kind === "font") applyFont();
    });
    if (params.get("menu")) return void (await menuView());
    if (params.get("peek")) return void (await peekView());
    await menuCaller();
    if (params.get("spare")) return void (await spareView());
    if (params.get("note")) await noteView(Number(params.get("note")));
    else if (params.get("board")) await boardView(Number(params.get("board")));
    else if (params.get("kanban")) await kanbanView(Number(params.get("only")) || 0);
    escToClose(!!params.get("note"));
  } catch (e) {
    app.innerHTML = `<p class="s-empty">열지 못했습니다: ${esc(e)}</p>`;
  }
}
