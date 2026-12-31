import { withRoadAddr, testRoadAddr, roadAddrFailed } from "./roadaddr";
import { RATE_FILE, checkNewMonth, currentMonth, readTable, withBnkRate } from "./bnkrate";
import { toggleMark, addBox, setTextKeepCaret } from "./marks";
import {
  openDb,
  clearFakeOnce,
  allCustomers,
  listCustomers,
  getCustomer,
  updateCustomer,
  deleteCustomer,
  setSetting,
  getSetting,
  listRules,
  saveRule,
  deleteRule,
  listQuotes,
  listHistory,
  addHistoryOnce,
  markCalled,
  removeHistory,
  cachedSelect,
  markChanged,
  markContacted,
  getDb,
} from "./db";
import type { Rule } from "./db";
import type { DealKind } from "./lender";
import { reportStatus, boardReport, autoReport, planDate, isLate, isReportTarget, groupByPartner, headName, kakaoText, brokerText, summaryText, stageSummaryText } from "./report";
import {
  statuses,
  statusOptions,
  statusColor,
  isDone,
  customerNo,
  today,
  shortDate,
  dateDow,
  birthdayOf,
  BIRTHDAY_MSGS,
  daysSince,
  manualKeys,
} from "./types";
import type { Customer } from "./types";
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { backupDir, backupIfNeeded, deleteBackup, KEEP, lastBackup, listBackups, runBackup, setBackupDir } from "./backup";
import { deletePeriod, aliasKey, normLender,
  COLOR_KINDS, colorForKind, colorKind, setColorKind, resetColorKinds, shortLender, autoShort, customShort, setShort, deleteLender, amountNum, customerAmount, deleteAlias, directNow, getDirectPeriods, listAliases, loadAliases, renameLender, saveAlias, setDirect, setPeriodDate, addPeriod } from "./lender";
import { resetManual, refreshLenders, refreshProofNames, refreshIntroPairs, refreshQuotes } from "./notes-db";
import { copyText } from "./clip";
import { askDeleteCustomer, askDeleteNotes } from "./del-ask";
import { linkClicks } from "./links";
import { FEEDBACKS, FEEDBACK_TAGS, feedbackTexts, loadFeedbackNames, loadFeedbacks, saveFeedbackNames, saveFeedbacks } from "./guide";
import type { FeedbackKey } from "./guide";
import { appVersion, checkUpdate, getUpdateToken, setUpdateToken, showUpdateBar } from "./update";
import {
  listBoards,
  customerBoards,
  updateBoard,
  createBoard,
  memosByStatus,
  openNotes,
  createNote,
  deleteNotes,
  moveNote,
  noteOfCustomer,
  notesOfCustomer,
  getNote,
  updateNote,
  syncNote,
  recognizedText,
  COLORS,
  seedNotesOnce,
  sampleBody,
  firstLine,
  colorOf,
  customerColors,
  kindWithColor,
  colorMismatch,
  colorAcks,
  ackColor,
  mismatchText,
  colorLabel,
  isOwn,
  dashSorted,
  deleteBoard,
  whyKeepStatus,
  moveCustomer,
  moveNoteTo,
  mergeCustomers,
  searchNotes,
  noteMatches,
  placeNote,
  type Board,
  syncStatuses,
} from "./notes-db";
import type { ColorMismatch } from "./notes-db";
import { parseNote, providerInfo } from "./parse";
import { normalizeScheduleText, parseSchedule, baseOf, dayLabel, mdLabel, addDays, addMonths, upcomingHoliday, AFTER_MSGS } from "./schedule";
import type { SchedEvent } from "./schedule";
import { docSettings, setDocAuto, setDocDir, scanDownloads, docLists, undoDoc, moveDocManual, ignoreDoc, NO_FOLDER } from "./docs";
import { STOP, PLACE_LABEL, canAutoCreate, createFolder, folderDirs, folderMovesToday, folderProblems, folderRetryDue, locateFolder, madeText, setFolderDir, syncFolders, undoFolderMove } from "./folders";
import type { Place } from "./folders";
import { listTrash, restore, deleteForever, purgeTrash, TRASH_DAYS } from "./trash";
import { openPrev } from "./note-prev";
import { fundedDates, fundedDay, fundedRows, fundedShown } from "./funded";
import { importSmemo, importedCount as smemoImported, scanSmemo, smemoDir, undoSmemo } from "./smemo";
import type { Plan as SmemoPlan } from "./smemo";
import { importText, scanText, textImported, undoText } from "./notepad";
import type { Overlap, TextPlan } from "./notepad";
import { applySort, lastSortCount, planSort, sortImported, undoSort } from "./autostatus";
import type { SortPlan } from "./autostatus";
import { autostartGet, autostartSet, backupLabel, comboOf, HK_DEFAULT, hotkeys, restoreFrom, saveHotkeys, startExtras, LK_DEFAULT, localKeys, saveLocalKeys, localComboOf, RESERVED_KEYS } from "./extras";
import type { LocalKeys } from "./extras";
import { loadUiFont, saveUiFont, uiFontSettings, UI_SCALES } from "./uifont";
import { openNoteWindow, openKanbanWindow, openColWindow, showAllStickies, notifyChanged, CHANGED } from "./windows";

type View = { kind: "dash" } | { kind: "list" } | { kind: "memos" } | { kind: "detail"; id: number } | { kind: "settings" };

const state = {
  view: { kind: "dash" } as View,
  query: "",
  filter: "전체",
  deal: "전체" as "전체" | "직접" | "중개" | "자건",
  /** 고객 목록 정렬: 머리글을 눌러 고름. null = 기본 순서 */
  sort: null as { k: string; desc: boolean } | null,
  /** 스티커 메모 화면에서 고른 진행 상태 (보드 칸 id 또는 none·etc, 빈 값 = 맨 앞) */
  memoSel: "",
  /** 스티커 메모 화면의 메모 검색어 (12-24 숨형) */
  memoQ: "",
};

/** [직접]/[중개] 꼬리표 */
const dealTag = (kind: string, lender = "", show = "") =>
  kind ? `<span class="deal ${kind === "직접" ? "d" : kind === "자건" ? "z" : "j"}" title="${esc(lender || (kind === "자건" ? "자건·반자건" : ""))}">${kind}${show ? ` ${esc(show)}` : ""}</span>` : "";

/** 고객마다 가장 새 메모의 색 (대시보드·목록을 그릴 때 새로 읽음). 노랑=직접, 보라=중개, 빨강=자건·반자건 */
let noteColors = new Map<number, string>();
const kindOfC = (c: Customer, aliases?: Parameters<typeof kindWithColor>[2]) => kindWithColor(c, noteColors.get(c.id), aliases);
/** 자건·반자건 표시 (메모가 빨강) */
const ownTag = (c: Customer, color = noteColors.get(c.id)) => (isOwn(color) ? dealTag("자건") : "");

const app = document.querySelector<HTMLDivElement>("#app")!;
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [
  ...root.querySelectorAll<T>(sel),
];

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toast(msg: string, isError = false) {
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), isError ? 5000 : 2400);
}

function chip(status: string) {
  return `<span class="chip" style="${statusColor(status)}">${esc(status)}</span>`;
}

function dots(n: number) {
  return `<span class="dots">${"●".repeat(n)}${"○".repeat(5 - n)}</span>`;
}

/** 접수자 칸: 접수자 이름만. 이름이 없으면 자건 같은 관계만 보이고, "거래처"는 표시 안 함 (12-22 숨형) */
function partnerText(c: Customer) {
  return c.partner || (c.relation === "거래처" ? "" : c.relation) || "-";
}

/* ================= 바깥 틀: 왼쪽 메뉴 + 위 검색줄 ================= */

function shell(): void {
  app.innerHTML = `
    <nav class="side" aria-label="주 메뉴">
      <div class="brand"><span class="brand-mark" aria-hidden="true"></span>업무기록 메모</div>
      <button class="nav" data-nav="dash">영업 대시보드</button>
      <button class="nav" data-nav="list">고객 목록</button>
      <button class="nav" data-nav="memos">스티커 메모</button>
      <div class="side-line"></div>
      <button class="nav-new" id="new-btn" title="Ctrl + N">+ 새 고객 메모</button>
      <div class="grow"></div>
      <button class="nav" data-nav="settings">설정</button>
      <div class="side-foot">이 PC에만 저장</div>
    </nav>
    <main class="main">
      <div class="top" id="top">
        <div class="top-slot" id="top-slot"></div>
        <input id="search" type="search" aria-label="빠른 검색" placeholder="이름, 전화 뒷자리, 주소, 거래처, 메모 내용  (Ctrl+K)" autocomplete="off" />
        <div class="grow top-gap"></div>
        <div class="top-extra" id="top-extra"></div>
      </div>
      <div id="content" class="content"></div>
    </main>`;

  const search = $<HTMLInputElement>("#search");
  let t: number | undefined;
  search.addEventListener("input", () => {
    clearTimeout(t);
    t = window.setTimeout(() => {
      state.query = search.value;
      go({ kind: "list" });
    }, 150);
  });
  $("#new-btn").addEventListener("click", newStickyNote);
  $$<HTMLButtonElement>("[data-nav]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.dataset.nav === "list") {
        state.query = "";
        search.value = "";
      }
      go({ kind: b.dataset.nav as "dash" | "list" | "memos" | "settings" });
    }),
  );
}

/** 아침 보고에서 카톡 문구를 펼쳐 둔 접수자 */
const reportOpenCard = new Set<string>();
/** 생일 문구: 고객별로 지금 고른 문구 번호 */
const birthdayPick = new Map<number, number>();
/** 사후관리 문구 고르기 (키: "고객id:6개월" 또는 "hol") */
const afterPick = new Map<string, number>();
let holListOpen = false;
/** 생일·사후관리 (12-28 숨형 시안): 이름 줄을 눌러 연 고객별 문구 칸, 고객별로 고친 문구, 사후관리 골라 보기, 명절 문구 펼침 */
let careOpen: string | null = null;
const careEdit = new Map<string, string>();
let afterFilter: "" | "6개월" | "1년" = "";
let holMsgOpen = false;
/** 지우기처럼 되돌리기 어려운 버튼: 첫 번째 누름은 글자만 바꾸고(3초), 한 번 더 누르면 true */
function armTwice(btn: HTMLButtonElement, armedText: string): boolean {
  if (btn.dataset.armed === "1") return true;
  const orig = btn.textContent;
  btn.dataset.armed = "1";
  btn.textContent = armedText;
  setTimeout(() => {
    btn.dataset.armed = "";
    btn.textContent = orig;
  }, 3000);
  return false;
}

/** 월 정산 카드에서 보고 있는 달 (YYYY-MM, 비면 이번 달) */
let settleMonth = "";
/** 월 정산 명단(표·날짜별 그래프) 펼침. 평소에는 요약만 (12-29 숨형: 카드가 너무 큼) */
let settleListOpen = false;
/** 월 정산 목록 정렬: 제목을 누르면 오름차순 → 내림차순 → 원래대로(기표일순) */
type SettleKey = "date" | "name" | "kind" | "lender" | "partner" | "intro" | "amt";
let settleSort: { k: SettleKey; desc: boolean } | null = null;
let flushCurrent: (() => Promise<void>) | null = null;
/** 고객 상세에 보이는 메모를 다른 창에서 고쳤을 때 다시 불러오기 */
let detailNoteChanged: ((kind: string, id: number) => void) | null = null;

/** 위 줄(40px): 화면 제목 + 개수. 고객 상세는 html로 통째로 채움 */
function setTop(title: string, count = "", html = "", extra = "") {
  $("#top").classList.toggle("detail-mode", !!html);
  $("#top-extra").innerHTML = extra || "";
  $("#top-slot").innerHTML = html || `<h1>${esc(title)}</h1>${count ? `<span class="cnt">${esc(count)}</span>` : ""}`;
}

/** 고객 화면에서 되돌아갈 곳 = 고객 화면을 열기 전에 보던 화면 */
let backView: View = { kind: "list" };
let backSpot: (() => void) | null = null;
const VIEW_NAMES: Record<View["kind"], string> = { dash: "대시보드", list: "목록", memos: "스티커 메모", detail: "목록", settings: "설정" };

async function go(v: View) {
  // 고객 화면을 떠나기 전에 아직 안 저장된 내용을 먼저 저장
  if (flushCurrent) {
    const f = flushCurrent;
    flushCurrent = null;
    await f();
  }
  // 고객 화면에서 들어오기 전 화면으로 돌아가면 보던 자리(스크롤·펼침)를 되살림
  const restore = state.view.kind === "detail" && v.kind === backView.kind && v.kind !== "detail" ? backSpot : null;
  if (v.kind === "detail" && state.view.kind !== "detail") {
    backView = state.view;
    backSpot = viewSpot();
    history.pushState(null, ""); // 뒤로 가기 신호(popstate)를 받을 수 있게
  }
  state.view = v;
  detailNoteChanged = null;
  $$<HTMLButtonElement>("[data-nav]").forEach((b) =>
    b.classList.toggle("on", b.dataset.nav === (v.kind === "detail" ? "list" : v.kind)),
  );
  $("#content").scrollTop = 0;
  if (v.kind === "dash") await renderDash();
  else if (v.kind === "list") await renderList();
  else if (v.kind === "memos") await renderMemos();
  else if (v.kind === "detail") await renderDetail(v.id);
  else await renderSettings();
  if (restore && state.view === v) restore();
}

/** 누르고 있거나 끄는 중 (이때 다시 그리면 잡은 줄이 없어짐) */
let holding = false;
document.addEventListener("pointerdown", (e) => (holding = e.button === 0), true);
for (const k of ["pointerup", "dragend"]) document.addEventListener(k, () => (holding = false), true);
document.addEventListener("pointermove", (e) => {
  if (!(e.buttons & 1)) holding = false;
}, true);

/** 지금 화면을 다시 그리면 하던 일이 끊기는지: 끄는 중, 칸에 글을 쓰는 중, 자동 정리 미리보기를 보는 중 */
function midWork(): boolean {
  if (holding || stageSaving || document.querySelector("#m-sort-box:not([hidden]), #m-del-box:not([hidden]), #m-add-form:not([hidden])")) return true;
  const el = document.activeElement;
  if (!el || !$("#content").contains(el)) return false;
  if (el.matches("[contenteditable='true']")) return true;
  if (!(el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== "checkbox")) || el.readOnly) return false;
  return document.hasFocus() || el.value !== el.defaultValue;
}

/** 지금 화면의 보던 자리(스크롤 위치·펼쳐 둔 칸)를 기억 → 돌려받은 함수를 다시 그린 뒤 부르면 그 자리로 */
function viewSpot(): () => void {
  const box = $("#content");
  const parts = () => [box, ...$$<HTMLElement>(".memo-scroll, .stage-body, .box-scroll, .settle-scroll", box)];
  const was = parts().map((el) => [el.scrollTop, el.scrollLeft]);
  const opened = $$<HTMLDetailsElement>("details", box).map((d) => d.open);
  const help = document.querySelector<HTMLElement>("#m-help-text")?.hidden === false;
  return () => {
    $$<HTMLDetailsElement>("details", box).forEach((d, i) => (d.open = opened[i] ?? d.open));
    if (help) $("#m-help").click();
    parts().forEach((el, i) => {
      if (was[i]) [el.scrollTop, el.scrollLeft] = was[i];
    });
  };
}
/** 다른 창에서 메모가 바뀌었을 때: 보던 자리(스크롤)와 펼쳐 둔 설명을 그대로 두고 내용만 새로 그림 */
async function refreshView() {
  const kind = state.view.kind;
  const draw = kind === "dash" ? renderDash : kind === "list" ? renderList : kind === "memos" ? renderMemos : null;
  if (!draw) return;
  const spot = viewSpot();
  await draw();
  if (state.view.kind !== kind) return;
  spot();
}

/* ================= 영업 대시보드 ================= */

/** 대시보드에서 옮긴 고객을 아직 저장 중인 수. 여러 명을 빠르게 옮겨도 놓은 순서대로 하나씩 저장하고, 다 끝난 뒤 한 번만 다시 그림 */
let stageSaving = 0;
let stageSaves: Promise<unknown> = Promise.resolve();
function saveStage(cid: number, boardId: number): void {
  stageSaving++;
  stageSaves = stageSaves
    .then(() => moveCustomer(cid, boardId))
    .catch((err) => toast(`옮기지 못했습니다: ${err instanceof Error ? err.message : String(err)}`, true))
    .finally(() => {
      if (!--stageSaving) notifyChanged("all"); // 진행 보드와 이 화면 모두 새로 그림
    });
}

/** 진행 중 고객 줄을 끌어 다른 진행 상태로 (12-24 숨형). 관리 창은 브라우저 기본 끌기가 막혀 있어 마우스 움직임으로 직접 처리.
 *  끄는 동안 화면이 다시 그려져도 되게, 놓을 때 그 자리의 칸을 새로 찾음 */
function dragStages(root: HTMLElement): void {
  root.addEventListener("pointerdown", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".sit-row");
    if (!row || e.button !== 0 || e.pointerType === "touch") return;
    const cid = Number(row.dataset.open);
    const from = row.closest<HTMLElement>("[data-stage]")!.dataset.stage!;
    let ghost: HTMLElement | null = null;
    const over = (ev: PointerEvent) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-stage]") ?? null;
    const mark = (el: HTMLElement | null) => $$<HTMLElement>("[data-stage].drop-on").concat(el ?? []).forEach((s) => s.classList.toggle("drop-on", s === el));
    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return; // 그냥 누른 것
        ghost = document.createElement("div");
        ghost.className = "stage-ghost";
        ghost.textContent = row.querySelector("b")!.textContent;
        document.body.append(ghost);
        document.body.classList.add("row-dragging");
        row.classList.add("lifted");
      }
      ghost.style.transform = `translate(${ev.clientX + 10}px, ${ev.clientY + 8}px)`;
      const to = over(ev);
      mark(to && to.dataset.stage !== from ? to : null);
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", stop);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("blur", stop);
      if (!ghost) return;
      ghost.remove();
      document.body.classList.remove("row-dragging");
      $$<HTMLElement>(".sit-row.lifted").forEach((r) => r.classList.remove("lifted"));
      mark(null);
      // 끌고 난 뒤의 누름으로 고객 화면이 열리지 않게
      const eat = (ev: Event) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener("click", eat, { capture: true, once: true });
      window.addEventListener("pointerdown", () => window.removeEventListener("click", eat, true), { capture: true, once: true });
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !ghost) return;
      ev.preventDefault();
      ev.stopPropagation();
      stop();
    };
    const up = (ev: PointerEvent) => {
      const to = ghost ? over(ev) : null;
      stop();
      if (!to || to.dataset.stage === from) return;
      // 저장을 기다리지 않고 바로 옮겨 보임 (순서·합계는 저장 뒤 다시 그릴 때 맞춤)
      const now = $$<HTMLElement>(".sit-row").find((r) => Number(r.dataset.open) === cid);
      const old = now?.closest<HTMLElement>("[data-stage]");
      if (now && old && old !== to) {
        $(".stage-body .empty", to)?.remove();
        $(".stage-body", to).prepend(now);
        for (const s of [old, to]) $(".stage-n", s).textContent = String($$(".sit-row", s).length);
      }
      saveStage(cid, Number(to.dataset.stage));
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", stop);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("blur", stop);
  });
}

/** 숫자 1,234 꼴 (한 번 만들어 계속 씀) */
const KR_NUM = new Intl.NumberFormat("ko-KR");

async function renderDash() {
  // 자료는 한꺼번에 읽음. 하나씩 기다리면 읽는 횟수만큼 화면이 늦게 뜸 (12-28 숨형)
  const [
    all, rules, foldRaw, colRaw, boards, custBoard, orderRaw, colorsNow, sortRaw, stageHRaw, aliases,
    noteRows, histRows, doneRows, pyoRows, qRows, acks, sentRaw, ds, docs, fMoves,
  ] = await Promise.all([
    allCustomers(),
    listRules(),
    getSetting("dash_fold"),
    getSetting("stage_cols"),
    listBoards(),
    customerBoards(),
    getSetting("dash_order"),
    customerColors(),
    getSetting("dash_sort"),
    getSetting("dash_stage_h"),
    loadAliases(),
    cachedSelect<{ customer_id: number; body: string; updated_at: string }>(
      "SELECT customer_id, body, updated_at FROM notes WHERE customer_id IS NOT NULL ORDER BY board_id IS NULL, id DESC",
    ),
    cachedSelect<{ customer_id: number; d: string }>(
      "SELECT customer_id, MAX(date) AS d FROM history WHERE date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*' AND text NOT LIKE '사후관리%' AND text NOT LIKE '아침 보고 (%' AND text NOT LIKE '중개 보고 (%' AND text <> '생일 연락' GROUP BY customer_id",
    ),
    getDb().select<{ customer_id: number; text: string; date: string }[]>("SELECT customer_id, text, date FROM history WHERE text LIKE '사후관리%' OR (text = '생일 연락' AND date = $1)", [today()]),
    fundedRows(),
    cachedSelect<{ customer_id: number; lender: string; limit_amt: string }>("SELECT customer_id, lender, limit_amt FROM quotes ORDER BY id"),
    colorAcks(),
    getSetting("report_sent"),
    docSettings(),
    docLists(),
    folderMovesToday(),
  ]);
  if (state.view.kind !== "dash") return; // 읽는 사이 다른 탭으로 넘어갔으면 그 화면을 덮지 않음
  const dashAsc = sortRaw === "asc";
  const stageH = Number(stageHRaw) || 0;
  noteColors = colorsNow;
  // 진행 칸 = 진행 보드의 칸(목록) 순서 그대로. 고객은 메모가 들어 있는 칸에 (보드에서 옮기면 여기도 바뀜)
  // 숨형이 '대시보드에 보이기'로 고른 칸만 (스티커 메모 화면 표 / 보드 칸 메뉴에서)
  // 순서는 숨형이 스티커 메모 화면 표에서 ▲▼로 정함(dash_order)
  const SD = dashSorted(boards, orderRaw).filter((b) => b.on_dash !== 0).map((b) => ({ name: b.title, id: b.id }));
  const LAST = SD.length - 1; // 맨 끝 칸 = 기표 완료 칸
  const boardIdx = new Map(SD.map((d, i) => [d.id, i]));
  const stageOf = (c: Customer) => boardIdx.get(custBoard.get(c.id) ?? -1) ?? -1;
  const ones = SD.map(() => 1);
  // 진행 단계 칸 너비 (숨형이 경계를 끌어서 조정, 설정에 저장). 칸 비율
  let stageCols: number[] = [];
  try {
    stageCols = JSON.parse(colRaw || "[]");
  } catch {
    /* 깨졌으면 같은 너비 */
  }
  if (stageCols.length !== SD.length || stageCols.some((n) => !(n > 0))) stageCols = ones;
  const colTpl = (w: number[]) => w.map((n) => `minmax(90px, ${n}fr)`).join(" ");
  // 접어 둔 카드 목록 (설정에 저장). 카드 이름: stages(진행 중 고객·일정), bday, after, docs, report
  let folded: string[] = [];
  try {
    folded = JSON.parse(foldRaw || "[]");
  } catch {
    /* 깨졌으면 모두 펼침 */
  }
  const isOpen = (k: string) => !folded.includes(k);
  const foldBtn = (k: string, title: string) =>
    `<button class="fold" data-fold="${k}" aria-expanded="${isOpen(k)}"><span class="chev${isOpen(k) ? " on" : ""}" aria-hidden="true"></span>${title}</button>`;
  const repOpen = isOpen("report");
  const now = today();

  const month = now.slice(0, 7);
  // 기표일: 접수 이력 '기표' 줄 → 내 메모 상태의 "18(금) 기표" → 기표로 바뀐 날
  const gpDate = fundedDates(all, pyoRows);
  const gpOf = (c: Customer) => fundedDay(c, gpDate);
  // 진행 중 = 맨 끝 칸 앞까지. 기표 완료(맨 끝 칸)는 이번 달 것만 보여 줌.
  // 이번 달인지는 월 정산과 똑같이 기표일로 (칸을 옮긴 날이 아님, 12-28 숨형)
  const staged = all
    .map((c) => ({ c, st: stageOf(c) }))
    .filter((x) => x.st >= 0 && (x.st < LAST || gpOf(x.c).startsWith(month)));
  const active = staged.filter((x) => x.st < LAST).length;
  const monthDone = all.filter((c) => isDone(c.status) && gpOf(c).startsWith(month)).length;

  // 아침 보고
  // 정렬: 대출 절차 역순(기표 예정 → 접수·신용조회). 같은 단계는 이름순
  const rank = (c: Customer) => stageOf(c);
  // 접수자별로 묶음. 고객도 접수자 카드도 가장 앞선 단계가 먼저
  const groupReports = (list: Customer[]) =>
    groupByPartner([...list].sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name, "ko"))).sort(
      (a, b) => Math.max(...b[1].map(rank)) - Math.max(...a[1].map(rank)) || a[0].localeCompare(b[0], "ko"),
    );
  // 메모가 있으면 대시보드 진행 칸에 있는 고객만. "보류 및 취소" 같은 목록으로 옮긴 고객은 진행 상태가 옛 값으로 남아 있어 상태만 보면 안 됨 (12-29 숨형).
  // 칸에 없는 고객은 옛 메모를 읽어 상태만 정리한 건(autostatus.ts)이라 역시 보고하지 않음
  const targets = all.filter((c) => isReportTarget(c, kindOfC(c, aliases)) && (stageOf(c) >= 0 || !noteColors.has(c.id)));
  const groups = groupReports(targets);
  const changedN = targets.filter((c) => c.changed_at === now).length;

  const birthdays = all.filter((c) => {
    const b = birthdayOf(c.rrn);
    const t = new Date();
    return b && b.m === t.getMonth() + 1 && b.d === t.getDate();
  });
  // 칸 안 정렬 = 최종 날짜순 (12-24 숨형): 기표 완료 칸은 기표일, 그 외는 메모 접수 이력의 마지막 날짜(없으면 상태 바뀐 날).
  // ↑↓는 카드 머리에서 바꿈(settings dash_sort: desc 최근 먼저 / asc 오래된 먼저)
  const stagesOf = (finalOf: (c: Customer, last: boolean) => string) => SD.map((d, i) => ({
    label: d.name,
    list: staged
      .filter((x) => x.st === i)
      .map((x) => x.c)
      .sort((a, b) => {
        const fa = finalOf(a, i === LAST) || (dashAsc ? "9999" : "0000");
        const fb = finalOf(b, i === LAST) || (dashAsc ? "9999" : "0000");
        return (dashAsc ? fa.localeCompare(fb) : fb.localeCompare(fa)) || a.name.localeCompare(b.name, "ko");
      }),
  }));
  const ruleText =
    statuses()
      .filter((s) => boardReport(s, rules) !== s)
      .map((s) => `${s} → ${boardReport(s, rules)}`)
      .join(", ") || "칸 이름 그대로";

  // 아침 보고·중개 보고 카드: 접수자마다 한 장. 왼쪽→오른쪽으로 차례로 놓고, 각 줄은 위에서 아래로 빈틈없이
  // 자서·기표 예정일이 지났는데 아직 그 칸에 있는 고객: 날짜를 빨갛게 (12-28 숨형). 복사하는 글은 그대로
  const lateC = (c: Customer) => !c.report_text.trim() && isLate(planDates.get(c.id) ?? "", now);
  const repText = (kind: DealKind, cs: Customer[]) => (kind === "직접" ? kakaoText(cs, rules, planDates) : brokerText(cs, rules, planDates));
  // 오늘 카톡 복사한 접수자와 시각 (12-29 숨형). 하루가 지나면 비움
  let sent: Record<string, string> = {};
  // 보낸 문구: 카드 → 고객 id → 그때 상태. 지금과 다르면 "바뀜"으로 표시 (12-30 숨형)
  let sentText: Record<string, Record<string, string>> = {};
  try {
    const s = JSON.parse(sentRaw || "{}") as { date?: string; at?: typeof sent; text?: typeof sentText };
    if (s.date === now) {
      sent = s.at ?? {};
      sentText = s.text ?? {};
    }
  } catch {
    /* 깨졌으면 아직 안 보낸 것으로 */
  }
  const movedSince = (key: string, c: Customer) => !!sent[key] && !!sentText[key] && sentText[key][c.id] !== reportStatus(c, rules, planDates);
  const sentTag = (key: string, cs: Customer[]) => {
    if (!sent[key]) return "";
    const n = cs.filter((c) => movedSince(key, c)).length;
    return `<span class="muted thin rg-sent" title="오늘 ${sent[key]}에 카톡 복사함${n ? ` · 그 뒤 ${n}명 바뀜` : ""}">보냄 ${sent[key]}${n ? ` <b>바뀜 ${n}</b>` : ""}</span>`;
  };
  const repGrid = (kind: DealKind, gs: [string, Customer[]][]) => {
    const card = ([w, cs]: [string, Customer[]]) => {
      const key = `${kind}|${w}`;
      const open = reportOpenCard.has(key);
      return `<div class="rg ${open ? "open" : ""}">
              <div class="rg-h"><b title="${esc(w)}">${esc(w)}</b>${sentTag(key, cs)}<span class="muted thin">${cs.length}</span>${cs.some(lateC) ? `<span class="late-tag">날짜 지남 ${cs.filter(lateC).length}</span>` : ""}
                <button class="b xs" data-rtoggle="${esc(key)}" title="보낼 카톡 문구 보기" aria-expanded="${open}"><span class="chev sm${open ? " on" : ""}" aria-hidden="true"></span></button>
                <button class="b xs p" data-rcopy="${esc(key)}">카톡 복사</button></div>
              ${cs
                .map(
                  (c) => `<div class="rg-row"><a href="#" data-open="${c.id}">${esc(c.name)}</a>
                <span class="memo-edit" contenteditable="plaintext-only" spellcheck="false" data-memo="${c.id}" title="눌러서 이 고객의 보고 문구만 고치기 (지우면 자동 문구로)">${lateC(c) ? esc(reportStatus(c, rules, planDates)).replace(/\S+$/, `<b class="late">$&</b>`) : esc(reportStatus(c, rules, planDates))}</span>${lateC(c) ? `<span class="late-tag">지남</span>` : ""}${
                    kind === "중개" && c.lender ? `<span class="muted tiny">${esc(headName(c.lender))}</span>` : ""
                  }${(sentText[key] ? movedSince(key, c) : c.changed_at === now) ? `<span class="dot-new" title="${sentText[key] ? "보낸 뒤 바뀜" : "오늘 바뀜"}">●</span>` : ""}</div>`,
                )
                .join("")}
              ${open ? `<div class="kk">${esc(repText(kind, cs))}</div>` : ""}</div>`;
    };
    if (!gs.length) return `<div class="rep-grid"><div class="empty small" style="padding:8px">보고할 고객이 없습니다</div></div>`;
    return `<div class="rep-grid">${[0, 1, 2, 3, 4].map((col) => `<div class="rep-col">${gs.filter((_, i) => i % 5 === col).map(card).join("")}</div>`).join("")}</div>`;
  };

  // 기표·자서 일정: 고객 메모에서 읽음 (오늘부터 7일 뒤까지)
  const byId = new Map(all.map((c) => [c.id, c]));
  // 보고에 붙일 자서·기표 예정일: 진행 보드에 있는 메모(없으면 가장 새 메모)에서, 보드에 보이는 날짜와 같은 규칙
  const planDates = new Map<number, string>();
  for (const n of noteRows) {
    const c = byId.get(n.customer_id);
    if (c && !planDates.has(c.id)) planDates.set(c.id, planDate(c.status, n, c.funded_at));
  }
  const weekEnd = addDays(now, 7);
  const evSeen = new Set<string>();
  const events: (SchedEvent & { c: Customer })[] = [];
  for (const n of noteRows) {
    const c = byId.get(n.customer_id);
    if (!c) continue;
    for (const e of parseSchedule(n.body, baseOf(n.updated_at))) {
      const k = `${c.id}|${e.kind}|${e.date}|${e.time}`;
      if (e.date < now || e.date > weekEnd || evSeen.has(k)) continue;
      // 이미 기표한 고객의 메모에 남은 옛 일정 줄은 새 일정이 아님 (12-30 숨형)
      if (isDone(c.status) && gpOf(c) < now) continue;
      evSeen.add(k);
      events.push({ ...e, c });
    }
  }
  events.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.c.name.localeCompare(b.c.name, "ko"));
  const tomorrow = addDays(now, 1);
  const todayGp = events.filter((e) => e.date === now && e.kind === "기표").length;
  const todayJs = events.filter((e) => e.date === now && e.kind === "자서").length;
  // 일정은 진행 중 고객 칸의 그 고객 줄에 붙여 보여 줌 (따로 칸 없음)
  const evOf = new Map<number, (SchedEvent & { c: Customer })[]>();
  for (const e of events) evOf.set(e.c.id, [...(evOf.get(e.c.id) ?? []), e]);
  const whenText = (e: SchedEvent) =>
    [e.date === now ? "오늘" : e.date === tomorrow ? "내일" : dayLabel(e.date).replace("일(", "("), e.time.replace(":", ""), e.trip ? "출" : ""].filter(Boolean).join(" ");
  const evTag = (e: SchedEvent) =>
    `<span class="evt ${e.kind === "기표" ? "gp" : "js"}${e.date === now ? " now" : ""}" title="${esc(e.raw)}">${e.kind} ${esc(whenText(e))}</span>`;
  // 자서·기표 예정 칸에서 날짜가 지난 고객: 보드·아침 보고와 같은 기준 (12-29 숨형)
  const lateTag = (c: Customer) => {
    const d = planDates.get(c.id) ?? "";
    return isLate(d, now) ? `<span class="evt past" title="예정일 지남">${/자서/.test(c.status) ? "자서" : "기표"} ${mdLabel(d)}</span>` : "";
  };
  const stagedIds = new Set(staged.map((x) => x.c.id));
  // 진행 중 칸에 없는 고객의 일정(상담·보류 등)은 아래 한 줄로
  const otherEv = events.filter((e) => !stagedIds.has(e.c.id));
  const lastHist = new Map(histRows.map((r) => [r.customer_id, r.d.slice(0, 10)]));
  const finalOf = (c: Customer, last: boolean) => (last ? gpOf(c) : lastHist.get(c.id) || (c.changed_at || c.updated_at || "").slice(0, 10));

  // 사후관리: 기표한 날(메모 접수 이력의 "기표" 줄 → 없으면 기표로 바뀐 날)에서 6개월·1년
  const contacted = new Set(doneRows.map((r) => `${r.customer_id}|${r.text}`));
  // 오늘 연락함으로 표시한 것은 오늘 하루 흐리게 남겨 둠 (잘못 누르면 취소)
  const doneToday = new Set(doneRows.filter((r) => r.date.slice(0, 10) === now).map((r) => `${r.customer_id}|${r.text}`));
  const executed = all.filter((c) => isDone(c.status));
  const afters: { c: Customer; label: string; gp: string; ann: string; done: boolean }[] = [];
  for (const c of executed) {
    const gp = gpDate.get(c.id) || (c.changed_at || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(gp)) continue;
    for (const [label, m] of [["6개월", 6], ["1년", 12]] as const) {
      const ann = addMonths(gp, m);
      const k = `${c.id}|사후관리 ${label} 연락`;
      if (ann >= addDays(now, -14) && ann <= addDays(now, 3) && (!contacted.has(k) || doneToday.has(k))) afters.push({ c, label, gp, ann, done: doneToday.has(k) });
    }
  }
  afters.sort((a, b) => Number(a.done) - Number(b.done) || a.ann.localeCompare(b.ann)); // 급한 순, 연락한 것은 아래
  const hol = upcomingHoliday(now, 14);
  const holLeft = hol ? (daysSince(hol.date) ?? 0) * -1 : 0;
  const afterN = afters.length + (hol && executed.length ? 1 : 0);
  const afterTodo = afters.filter((a) => !a.done);
  const afterShown = afters.filter((a) => !afterFilter || a.label === afterFilter);
  const bdayDone = (c: Customer) => doneToday.has(`${c.id}|생일 연락`);
  const pickMsg = (key: string, list: string[], seed: number) => list[(afterPick.get(key) ?? seed) % list.length];
  const annTag = (ann: string) => {
    const dd = daysSince(ann) ?? 0;
    return dd === 0 ? "오늘" : dd === -1 ? "내일" : dd < 0 ? `${-dd}일 뒤` : `${dd}일 지남`;
  };
  // 생일·사후관리: 문구는 카드 위에 한 번만, 고객 줄은 한 줄 (12-28 숨형 시안)
  const bdayTpl = BIRTHDAY_MSGS[(birthdayPick.get(-1) ?? 0) % BIRTHDAY_MSGS.length];
  const tplHtml = (t: string) => esc(t).replace(/\{이름\}/g, `<i>{이름}</i>`);
  /** 고객 한 사람에게 보낼 문구: 따로 고친 것이 있으면 그것, 없으면 카드 문구에 이름 */
  const careText = (key: string, c: Customer) => {
    if (careEdit.has(key)) return careEdit.get(key)!;
    const tpl = key.startsWith("b:") ? bdayTpl : pickMsg(`tpl:${key.split(":")[2]}`, AFTER_MSGS[key.split(":")[2]], 0);
    return tpl.replace(/\{이름\}/g, c.name);
  };
  const careRow = (key: string, c: Customer, tags: string, info: string, done: boolean, phoneBtn: boolean) =>
    `<tr class="care-r${done ? " done" : ""}${careOpen === key ? " open" : ""}" data-ckey="${key}"><td class="n"><a href="#" data-open="${c.id}"><b>${esc(c.name)}</b></a>${tags}</td><td class="muted info">${info}</td><td class="act">${
      done
        ? `<span class="chk">✓ 오늘 연락함</span><button class="b xs" data-cundo="${key}">취소</button>`
        : `${phoneBtn && c.phone ? `<button class="b xs" data-cphone="${esc(c.phone)}">번호</button>` : ""}<button class="b xs p" data-ccopy="${key}" data-cid="${c.id}">복사</button><button class="b xs" data-cdone="${key}">오늘 연락함</button>`
    }</td></tr>${
      careOpen === key && !done
        ? `<tr class="care-edit"><td colspan="3"><textarea data-cedit="${key}" spellcheck="false" aria-label="${esc(c.name)} 문자">${esc(careText(key, c))}</textarea></td></tr>`
        : ""
    }`;

  // 금액 (만원): 진행 금융사의 한도 금액 = 진행금액 (없으면 메모에서 가장 먼저 나온 한도 금액). 기표 고객은 이 금액을 기표금액으로 봄
  const qBy = new Map<number, { lender: string; limit_amt: string }[]>();
  for (const q of qRows) {
    if (!qBy.has(q.customer_id)) qBy.set(q.customer_id, []);
    qBy.get(q.customer_id)!.push(q);
  }
  const amtMap = new Map<number, number>();
  for (const c of all) {
    const n = customerAmount(c, qBy.get(c.id) ?? [], aliases);
    if (n) amtMap.set(c.id, n);
  }
  const amtOf = (c: Customer) => amtMap.get(c.id) ?? 0;
  const kindOf = (c: Customer) => kindOfC(c, aliases);
  // 메모 색과 메모 글(진행 금융사)이 어긋나는 고객 → 위에 '색 확인' 카드로 물어봄
  const mismatches: { c: Customer; m: ColorMismatch }[] = [];
  for (const c of all) {
    const m = await colorMismatch(c, noteColors.get(c.id), aliases, acks);
    if (m) mismatches.push({ c, m });
  }
  // 중개 보고: 진행 중(대시보드 진행 칸에 있는) 중개 건을 접수자별로 (12-23 숨형)
  const brokerGroups = groupReports(staged.filter((x) => x.st < LAST).map((x) => x.c).filter((c) => kindOf(c) === "중개"));
  const won = (n: number) => KR_NUM.format(n); // toLocaleString은 부를 때마다 느림
  // 만원 → "1억 4,000만" / "2억" / "9,800만" (딱 떨어지는 억은 "만"을 붙이지 않음)
  const eok = (n: number) => (n >= 10000 ? `${Math.floor(n / 10000)}억${n % 10000 ? ` ${won(n % 10000)}만` : ""}` : `${won(n)}만`);
  // 월 정산: 기표일(접수 이력 '기표' 줄 → 없으면 기표로 바뀐 날)로 달을 나눔
  const sm = settleMonth || month;
  const stages = stagesOf(finalOf);
  const months: string[] = [];
  for (let k = 3; k >= 0; k--) months.push(addMonths(sm + "-01", -k).slice(0, 7));
  const byMonth = months.map((m) => {
    const list = executed.filter((c) => gpOf(c).startsWith(m));
    const cum: number[] = Array(32).fill(0); // 그 달 n일까지 쌓인 금액
    for (const c of list) for (let d = Number(gpOf(c).slice(8, 10)); d <= 31; d++) cum[d] += amtOf(c);
    return { m, n: list.length, sum: cum[31], cum };
  });
  const smList = executed.filter((c) => gpOf(c).startsWith(sm)).sort((a, b) => gpOf(a).localeCompare(gpOf(b)));
  const smSum = smList.reduce((t, c) => t + amtOf(c), 0);
  // 기표 예정(이번 달·다음 달): 아직 기표 안 된 진행 중 고객 중 메모 속 기표일이 보고 있는 달인 고객 (기표일이 여러 개면 가장 늦은 날)
  const future = sm > month; // 다음 달을 미리 보는 중 (12-28 숨형)
  const planned: { c: Customer; date: string }[] = [];
  if (sm >= month) {
    const planIds = new Set(staged.filter((x) => x.st < LAST && !isDone(x.c.status)).map((x) => x.c.id));
    const lastGp = new Map<number, string>();
    for (const n of noteRows) {
      if (!planIds.has(n.customer_id)) continue;
      for (const e of parseSchedule(n.body, baseOf(n.updated_at)))
        if (e.kind === "기표" && (lastGp.get(n.customer_id) ?? "") < e.date) lastGp.set(n.customer_id, e.date);
    }
    for (const id of planIds) {
      const date = byId.get(id)!.funded_at || lastGp.get(id) || ""; // 기표일을 직접 적은 고객은 그 날짜로
      if (date.startsWith(sm)) planned.push({ c: byId.get(id)!, date });
    }
    planned.sort((a, b) => a.date.localeCompare(b.date) || a.c.name.localeCompare(b.c.name, "ko"));
  }
  // 이 달 기표(다음 달이면 기표 예정): 직접 / 중개 따로, 금융사별 건수·금액
  const smShown = future ? planned.map((x) => x.c) : smList;
  const smPart = (k: string) => {
    const l = smShown.filter((c) => kindOf(c) === k);
    return { n: l.length, sum: l.reduce((t, c) => t + amtOf(c), 0) };
  };
  const smDirect = smPart("직접");
  const smBroker = smPart("중개");
  // 자건·반자건(빨강): 중개에는 안 들어감. 직접 담당 건만 직접과 겹침
  const smOwnL = smShown.filter((c) => isOwn(noteColors.get(c.id)));
  const smOwnBnk = smOwnL.filter((c) => kindOf(c) === "직접").length;
  const smOwn = { n: smOwnL.length, sum: smOwnL.reduce((t, c) => t + amtOf(c), 0) };
  const smOwnOnly = smOwnL.filter((c) => kindOf(c) !== "직접").reduce((t, c) => t + amtOf(c), 0);
  const kindItem = (k: string, v: { n: number; sum: number }, tip = "") =>
    `<span${tip ? ` title="${tip}"` : ""}>${dealTag(k)}<b>${v.sum ? eok(v.sum) : "0"}</b> ${v.n}건</span>`;
  const byLender = new Map<string, { n: number; sum: number }>();
  for (const c of smShown) {
    const k = normLender(c.lender, aliases) || "금융사 없음";
    const v = byLender.get(k) ?? { n: 0, sum: 0 };
    v.n++;
    v.sum += amtOf(c);
    byLender.set(k, v);
  }
  const lenderRows = [...byLender.entries()].sort((a, b) => b[1].sum - a[1].sum || b[1].n - a[1].n);
  const activeSum = staged.filter((x) => x.st < LAST).reduce((t, x) => t + amtOf(x.c), 0);
  // 정렬: 빈 칸은 늘 맨 아래, 같은 값끼리는 기표일순 유지. 완료·예정은 섞지 않고 각각 정렬
  const settleVal = (c: Customer, date: string): string | number => {
    switch (settleSort?.k) {
      case "name": return c.name;
      case "kind": return [kindOf(c), isOwn(noteColors.get(c.id)) ? "자건" : ""].filter(Boolean).map((k) => ["직접", "중개", "자건"].indexOf(k) + 1).join("");
      case "lender": return c.lender;
      case "partner": return c.partner;
      case "intro": return c.wrapper || c.referrer;
      case "amt": return amtOf(c);
      default: return date;
    }
  };
  const settleCmp = (a: { c: Customer; date: string }, b: { c: Customer; date: string }) => {
    const x = settleVal(a.c, a.date);
    const y = settleVal(b.c, b.date);
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
    const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko");
    return settleSort?.desc ? -r : r;
  };
  if (settleSort) {
    const rows = smList.map((c) => ({ c, date: gpOf(c) })).sort(settleCmp);
    smList.splice(0, smList.length, ...rows.map((r) => r.c));
    planned.sort(settleCmp);
  }
  const settleTh = (k: SettleKey, label: string, cls = "") => {
    const on = settleSort?.k === k;
    return `<th${cls ? ` class="${cls}"` : ""}${on ? ` aria-sort="${settleSort!.desc ? "descending" : "ascending"}"` : ""}><button data-ssort="${k}" title="누르면 정렬 (오름차순 → 내림차순 → 원래대로)">${label}<i aria-hidden="true">${on ? (settleSort!.desc ? "▼" : "▲") : "↕"}</i></button></th>`;
  };
  const planSum = planned.reduce((t, x) => t + amtOf(x.c), 0);
  const planNoAmt = planned.filter((x) => !amtOf(x.c)).length;
  const planOf = (m: string) => (m === sm ? planSum : 0);
  // 월별 가로 막대는 최근 3개월 (맨 앞 달은 '전달보다' 계산에만 씀)
  const maxM = Math.max(1, ...byMonth.slice(1).map((b) => b.sum + planOf(b.m)));

  // 속도 비교: 이번 달과 지난달의 날짜별 누적 금액. 이번 달은 오늘까지만 그림
  const [paceP, paceC] = byMonth.slice(-2);
  const daysIn = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
  const paceDay = sm === month ? Number(now.slice(8, 10)) : daysIn(sm);
  const paceMax = Math.max(1, paceP.sum, paceC.cum[paceDay]);
  const px = (d: number) => ((d / 31) * 100).toFixed(2);
  const py = (v: number) => (100 - (v / paceMax) * 100).toFixed(2);
  const pacePath = (cum: number[], end: number) => `M0 100${Array.from({ length: end }, (_, i) => `H${px(i + 1)}V${py(cum[i + 1])}`).join("")}`;
  const mon = (m: string) => `${Number(m.slice(5))}월`;
  const eokShort = (n: number) => (n >= 100000 ? `${Math.round(n / 10000)}억` : eok(n));
  // 두 선의 끝 이름이 겹치면 위아래로 벌림
  const paceY = [Number(py(paceP.sum)), Number(py(paceC.cum[paceDay]))];
  if (paceDay > 20 && Math.abs(paceY[0] - paceY[1]) < 18) {
    const mid = Math.min(91, Math.max(9, (paceY[0] + paceY[1]) / 2));
    const up = paceY[0] <= paceY[1] ? 0 : 1;
    paceY[up] = mid - 9;
    paceY[1 - up] = mid + 9;
  }
  const signed = (n: number) => (n === 0 ? "같음" : `${n > 0 ? "+" : "−"}${eokShort(Math.abs(n))}`);

  // 받은 서류 자동 정리
  const custOpt = (c: Customer) => `<option value="${c.id}">${esc(c.name)} · ${esc(c.phone.slice(-4) || customerNo(c.id))}</option>`;
  const fBad = folderProblems();
  const docReason = (r: string) =>
    r.startsWith(NO_FOLDER) ? "기존 고객 · 연결된 폴더 없음" :
    r === "nomatch" ? "파일 이름에서 고객을 못 찾음" : r.startsWith("dup:") ? `${esc(r.slice(4))} 고객이 여러 명` : r === "undone" ? "되돌린 서류" : esc(r);
  const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;

  const d = new Date();
  setTop(
    "영업 대시보드",
    `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${"일월화수목금토"[d.getDay()]})`,
    "",
    `${todayGp ? `<span class="stat-in">오늘 기표 <b>${todayGp}</b>건</span><span class="muted">·</span>` : ""}<span class="stat-in">진행 중 <b>${active}</b>명</span><span class="muted">·</span>
    <span class="stat-in">이번 달 기표 <b>${monthDone}</b>명</span>`,
  );
  $("#content").innerHTML = `
    <div class="dash">
      ${
        mismatches.length
          ? `<section class="box color-check"><div class="bh"><b>색 확인</b> <span class="muted thin">메모 색과 메모에 적힌 진행 금융사가 다릅니다 ${mismatches.length}건 · 색이 우선입니다</span>${
              mismatches.length > 1 ? `<button class="b" id="cc-all" title="아래 고객 모두 메모 글에 맞는 색으로 바꿈">모두 글에 맞게 색 바꾸기</button>` : ""
            }</div>
            <div class="cc-list">${mismatches
              .slice(0, 30)
              .map(
                ({ c, m }) =>
                  `<div class="cc-row"><a href="#" data-open="${c.id}"><b>${esc(c.name)}</b></a> <span class="muted">${esc(mismatchText(m))}</span>
                    <button class="b" data-cc-fix="${c.id}">${esc(colorOf(colorForKind(m.autoKind)).name)}(${esc(m.autoKind)})${m.autoKind === "중개" ? "로" : "으로"} 바꾸기</button>
                    <button class="b" data-cc-keep="${c.id}">색 그대로 (${esc(m.colorKind)})</button></div>`,
              )
              .join("")}${mismatches.length > 30 ? `<div class="muted">… 외 ${mismatches.length - 30}건</div>` : ""}</div></section>`
          : ""
      }
      <section class="box stages-box"><div class="bh">${foldBtn("stages", "진행 중 고객 · 일정")} <span class="muted thin">${
            SD.length
              ? [`${active}명${activeSum ? ` ${eok(activeSum)}` : ""}`, todayGp || todayJs ? `<b class="ink">오늘 ${[todayGp ? `기표 ${todayGp}` : "", todayJs ? `자서 ${todayJs}` : ""].filter(Boolean).join(" · ")}</b>` : "", `7일 안 일정 ${events.length}건`].filter(Boolean).join(" · ")
              : "진행 보드에 칸(목록)이 없습니다"
          }</span>
          <button class="b dash-sort" id="dash-sort" title="칸 안 순서: 최종 날짜(기표 완료는 기표일, 그 외는 메모 이력의 마지막 날짜)">${dashAsc ? "날짜 ↑ 오래된 순" : "날짜 ↓ 최근 순"}</button></div>
          ${isOpen("stages") ? `<div class="stages" style="grid-template-columns:${colTpl(stageCols)}${stageH ? `;--stage-h:${stageH}px` : ""}">${stages
            .map(
              (g, i) => `<div class="stage" data-stage="${SD[i].id}">${i < LAST ? `<span class="stage-rz" data-rz="${i}" title="끌어서 칸 너비 조절 · 두 번 누르면 같은 너비로"></span>` : ""}<div class="stage-h"${i === LAST ? ` title="기표일이 이번 달인 고객만"` : ""}><b>${g.label}</b><span class="stage-n">${g.list.length}</span><span class="stage-sum">${((n) => (n ? eok(n) : ""))(g.list.reduce((t, c) => t + amtOf(c), 0))}</span></div>
              <div class="stage-body">${
                g.list.length
                  ? g.list
                      .map((c) => {
                        // 상태 글이 칸 이름과 같으면 뺌(겹치는 정보). 기표 완료 칸은 늘 뺌
                        const same = c.sub_status.replace(/\s/g, "") === g.label.replace(/\s/g, "");
                        const sub = [c.partner || c.wrapper || c.referrer, i === LAST || same ? "" : c.sub_status].filter(Boolean).join(" · ");
                        const ev = evOf.get(c.id) ?? [];
                        // 모든 칸이 같은 두 줄 (12-29 숨형): 이름 [중개/자건] 금액 / 날짜 접수자. 직접은 너무 많아 표시 안 함. 날짜 = 정렬 기준(기표 완료 칸은 기표일)
                        const fd = finalOf(c, i === LAST);
                        const kind = kindOf(c);
                        const own = isOwn(noteColors.get(c.id));
                        const lender = shortLender(normLender(c.lender, aliases));
                        // 일정 꼬리표는 아랫줄 오른쪽 → 일정이 있어도 두 줄 그대로
                        const l2 = [fd ? `<span class="fd">${Number(fd.slice(5, 7))}.${Number(fd.slice(8, 10))}</span>` : "", `<span class="who">${esc(sub)}</span>`, i < LAST ? lateTag(c) : "", ...ev.map(evTag)].join("");
                        return `<a href="#" draggable="false" class="sit-row${ev.some((e) => e.date === now) ? " today" : ""}" data-open="${c.id}" title="${esc(sub)}"><span class="l1"><span class="nm"><b>${esc(c.name)}</b>${own ? dealTag("자건", c.lender, kind === "직접" ? "" : lender) : kind === "중개" ? dealTag("중개", c.lender, lender) : ""}</span>${amtOf(c) ? `<span class="amt">${won(amtOf(c))}</span>` : ""}</span><span class="l2 muted">${l2}</span></a>`;
                      })
                      .join("")
                  : `<div class="empty small">없음</div>`
              }</div></div>`,
            )
            .join("")}</div><div class="stages-hrz" id="stages-hrz" title="끌어서 카드 높이 조절 · 두 번 누르면 처음 높이"></div>${
            otherEv.length
              ? `<div class="ev-other"><span class="muted">그 외 일정</span>${otherEv
                  .map((e) => `<a href="#" class="ev-o" data-open="${e.c.id}"><b>${esc(e.c.name)}</b>${evTag(e)}</a>`)
                  .join("")}</div>`
              : ""
          }` : ""}</section>
      <section class="box"><div class="bh">${foldBtn("settle", "월 정산")} 
        <span class="settle-nav">${isOpen("settle") ? `<button class="b xs" id="settle-list" aria-expanded="${settleListOpen}">${settleListOpen ? "명단 접기" : `명단 ${smShown.length + (future ? 0 : planned.length)}건`}</button>` : ""}<button class="b" data-sm="-1" aria-label="이전 달">‹</button><b>${Number(sm.slice(0, 4))}년 ${Number(sm.slice(5))}월</b><button class="b" data-sm="1" aria-label="다음 달"${future ? " disabled" : ""}>›</button></span></div>
        ${
          isOpen("settle")
            ? `<div class="settle">
          <div class="st-total">
            <div class="st-sum"><b>${eok(future ? planSum : smSum)}</b><span>${smShown.length}건${future ? " 예정" : ""}${future && planNoAmt ? ` (금액 없음 ${planNoAmt})` : ""}</span></div>
            <div class="st-split" aria-hidden="true">${[["d", smDirect.sum], ["j", smBroker.sum], ["z", smOwnOnly]].map(([k, v]) => (v ? `<i class="${k}" style="flex:${v}"></i>` : "")).join("")}</div>
            <div class="st-kinds">${kindItem("직접", smDirect)}${kindItem("중개", smBroker)}${
              smOwn.n ? kindItem("자건", smOwn, `자건·반자건은 중개에 넣지 않습니다${smOwnBnk ? `. ${smOwnBnk}건은 직접에도 들어 있습니다` : ""}`) : ""
            }</div>
            ${
              planned.length && !future
                ? `<div class="st-plan">예정 ${planned.length}건 ${planSum ? eok(planSum) : "0"}${planNoAmt ? ` (금액 없음 ${planNoAmt})` : ""} <span aria-hidden="true">→</span> 마감 예상 <b>${eok(smSum + planSum)}</b> ${smList.length + planned.length}건</div>`
                : ""
            }
          </div>
          <table class="st-rows"><tbody>${byMonth
            .slice(1)
            .map((b, i) => {
              const plan = b.m > month; // 다음 달 미리 보기는 예정 금액만
              const live = b.m === month; // 아직 안 끝난 달은 지난달 같은 날까지와 비교
              const prev = live ? byMonth[i].cum[Number(now.slice(8, 10))] : byMonth[i].sum;
              const bar = (n: number, cls: string, tip = "") => (n ? `<i${cls ? ` class="${cls}"` : ""}${tip ? ` title="${tip}"` : ""} style="width:${((n / maxM) * 100).toFixed(1)}%"></i>` : "");
              return `<tr${b.m === sm ? ` class="on"` : ""}><td>${mon(b.m)}</td><td class="bar"><div>${plan ? "" : bar(b.sum, "")}${bar(planOf(b.m), "mplan", `기표 예정 ${eok(planSum)}`)}</div></td><td class="r amt">${eok(plan ? planSum : b.sum)}</td><td class="r">${plan ? planned.length : b.n}건</td><td class="r muted">${plan ? "예정" : `<span title="${live ? "지난달 같은 날까지와 비교" : "전달과 비교"}">${signed(b.sum - prev)}</span>`}</td></tr>`;
            })
            .join("")}</tbody></table>
          <div class="st-lenders"><table class="st-rows"><tbody>${lenderRows
            .map(
              ([l, v]) =>
                `<tr><td>${esc(shortLender(l))}</td><td class="bar"><div>${v.sum ? `<i style="width:${Math.max(1, Math.round((v.sum / lenderRows[0][1].sum) * 100))}%"></i>` : ""}</div></td><td class="r amt">${v.sum ? eok(v.sum) : "—"}</td><td class="r">${v.n}건</td></tr>`,
            )
            .join("")}</tbody></table></div>
        </div>${
          settleListOpen
            ? `<div class="settle-more${future ? " one" : ""}">${
              future
                ? ""
                : `<div class="pace" role="img" aria-label="${paceDay}일까지 쌓인 기표 금액. ${mon(paceP.m)} ${eok(paceP.cum[paceDay])}, ${mon(sm)} ${eok(paceC.cum[paceDay])}">
              <div class="pace-h">${paceDay}일까지 <span>${mon(paceP.m)} <b>${eokShort(paceP.cum[paceDay])}</b></span> <span class="now">${mon(sm)} <b>${eokShort(paceC.cum[paceDay])}</b></span></div>
              <div class="pace-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path class="fill" d="${pacePath(paceC.cum, paceDay)}V100Z"/><path class="prev" d="${pacePath(paceP.cum, daysIn(paceP.m))}"/><path class="cur" d="${pacePath(paceC.cum, paceDay)}"/></svg>
                <i class="dot prev" style="left:${px(paceDay)}%;top:${py(paceP.cum[paceDay])}%"></i><i class="dot cur" style="left:${px(paceDay)}%;top:${py(paceC.cum[paceDay])}%"></i>
                <span class="pl" style="left:${px(daysIn(paceP.m))}%;top:${paceY[0]}%">${mon(paceP.m)} ${eokShort(paceP.sum)}</span><span class="pl cur" style="left:${px(paceDay)}%;top:${paceY[1]}%">${mon(sm)} ${eokShort(paceC.cum[paceDay])}</span>
                <div class="pace-hit">${Array.from({ length: 31 }, (_, i) => i + 1)
                  .map((d) => `<span title="${d}일까지\n${mon(paceP.m)} ${eok(paceP.cum[d])}${d <= paceDay ? `\n${mon(sm)} ${eok(paceC.cum[d])}` : ""}"></span>`)
                  .join("")}</div></div>
              <div class="pace-x">${[1, 10, 20, 30].map((d) => `<span style="left:${px(d)}%">${d}일</span>`).join("")}</div>
            </div>`
            }
          <div class="settle-scroll">
            <table class="settle-t"><colgroup><col style="width:128px"><col style="width:13%"><col style="width:94px"><col style="width:20%"><col><col><col style="width:96px"></colgroup><thead><tr>${settleTh("date", "기표일")}${settleTh("name", "고객")}${settleTh("kind", "구분")}${settleTh("lender", "금융사")}${settleTh("partner", "접수자")}${settleTh("intro", "소개자")}${settleTh("amt", "기표 금액", "r")}</tr></thead><tbody>${
              smList.length
                ? smList
                    .map(
                      (c) => `<tr><td>${esc(mdLabel(gpOf(c)))}</td><td><a href="#" data-open="${c.id}">${esc(c.name)}</a>${sm === month && stageOf(c) !== LAST ? ` <span class="out-col" title="진행 보드 기표 완료 칸에 이 고객 메모가 없어, 위 진행 칸의 기표 완료 합계에는 빠져 있습니다">칸 밖</span>` : ""}</td><td>${dealTag(kindOf(c), c.lender)}${ownTag(c)}</td><td>${esc(c.lender)}</td><td>${esc(c.partner)}</td><td>${esc(c.wrapper || c.referrer)}</td><td class="r">${amtOf(c) ? won(amtOf(c)) : `<span class="muted">금액 없음</span>`}</td></tr>`,
                    )
                    .join("")
                : future && planned.length
                  ? ""
                  : `<tr><td colspan="7" class="muted">이 달 기표 ${future ? "예정 " : ""}고객이 없습니다</td></tr>`
            }</tbody>${smList.length ? `<tbody class="sum"><tr><td colspan="6">${planned.length ? "완료 합계" : "합계"} ${smList.length}건</td><td class="r">${won(smSum)}</td></tr></tbody>` : ""}${
              planned.length
                ? `<tbody class="plan">${planned
                    .map(
                      (x) => `<tr><td>${esc(mdLabel(x.date))} ${x.date < now ? `<span class="muted">지남</span>` : "예정"}</td><td><a href="#" data-open="${x.c.id}">${esc(x.c.name)}</a></td><td>${dealTag(kindOf(x.c), x.c.lender)}${ownTag(x.c)}</td><td>${esc(x.c.lender)}</td><td>${esc(x.c.partner)}</td><td>${esc(x.c.wrapper || x.c.referrer)}</td><td class="r">${amtOf(x.c) ? won(amtOf(x.c)) : `<span class="muted">금액 없음</span>`}</td></tr>`,
                    )
                    .join("")}</tbody><tbody class="sum plan"><tr><td colspan="6">${future ? `예정 합계 ${planned.length}건` : `마감 예상 ${smList.length + planned.length}건 <span class="muted thin">예정 ${planned.length}건 ${won(planSum)} 포함</span>`}</td><td class="r">${won(smSum + planSum)}</td></tr></tbody>`
                : ""
            }</table>
          </div></div>`
            : ""
        }`
            : ""
        }</section>
      <div class="care-row">
      <section class="box care"><div class="bh">${foldBtn("bday", "오늘 생일")} <span class="muted thin">${birthdays.length}명</span>${
        birthdays.length ? `<span class="prog">${birthdays.filter(bdayDone).length}/${birthdays.length} 연락함</span>` : ""
      }${isOpen("bday") && birthdays.length ? `<span class="grow"></span><button class="b xs" data-tplnext="bday">다른 문구</button>` : ""}</div>
        ${
          !isOpen("bday")
            ? ""
            : birthdays.length
            ? `<div class="tpl"><span class="lab">문구</span><div class="txt">${tplHtml(bdayTpl)}</div></div><table class="care-t">${[...birthdays]
                .sort((a, b) => Number(bdayDone(a)) - Number(bdayDone(b)))
                .map((c) => careRow(`b:${c.id}`, c, `<span class="tag">${esc([kindOf(c) === "중개" ? "중개" : "", c.lender].filter(Boolean).join(" · ") || "고객")}</span>`, esc(c.phone), bdayDone(c), true))
                .join("")}</table>`
            : ""
        }
      </section>
      <section class="box care after"><div class="bh">${foldBtn("after", "사후관리")} <span class="muted thin">${afterN}건</span>${
        afters.length ? `<span class="prog">${afters.length - afterTodo.length}/${afters.length} 연락함</span>` : ""
      }${
        isOpen("after") && afters.length
          ? `<span class="grow"></span><div class="seg">${(["", "6개월", "1년"] as const).map((f) => `<button data-afilter="${f}"${afterFilter === f ? ` class="on"` : ""}>${f || "전체"}</button>`).join("")}</div>${
              afterTodo.length ? `<button class="b xs" id="after-all" title="보이는 6개월·1년 고객을 모두 오늘 연락함으로 표시">모두 연락함</button>` : ""
            }`
          : ""
      }</div>
        ${
          !isOpen("after")
            ? ""
            : afterN
            ? `${
                hol && executed.length
                  ? `<div class="hol"><b>${hol.kind} 인사</b><span class="tag warm">${mdLabel(hol.date)}${holLeft ? ` · ${holLeft}일 남음` : " · 오늘"}</span><span class="muted">기표 고객 ${executed.length}명</span><span class="grow"></span>
                    <button class="b xs" id="hol-msg" aria-expanded="${holMsgOpen}">문구 ${holMsgOpen ? "접기" : "보기"}</button><button class="b xs" id="hol-list" aria-expanded="${holListOpen}">명단</button><button class="b xs" id="hol-phones">전화번호 복사</button></div>
                  ${
                    holMsgOpen
                      ? `<div class="hol-msg"><textarea data-atext="hol" spellcheck="false" aria-label="${hol.kind} 인사 문자">${esc(pickMsg("hol", AFTER_MSGS[hol.kind], 0))}</textarea><div class="bday-btn"><button class="b xs" data-amsg="hol" data-akind="${hol.kind}">다른 문구</button><button class="b xs p" data-acopy="hol">복사</button></div></div>`
                      : ""
                  }${
                    holListOpen
                      ? `<div class="hol-list">${executed
                          .map((c) => `<a href="#" data-open="${c.id}"><b>${esc(c.name)}</b> <span class="muted">${esc(c.phone)}</span></a>`)
                          .join("")}</div>`
                      : ""
                  }`
                  : ""
              }${(["6개월", "1년"] as const)
                .filter((l) => afterShown.some((a) => a.label === l && !a.done))
                .map((l) => `<div class="tpl"><span class="lab">${l}</span><div class="txt">${tplHtml(pickMsg(`tpl:${l}`, AFTER_MSGS[l], 0))}</div><button class="b xs" data-amsg="tpl:${l}" data-akind="${l}">다른 문구</button></div>`)
                .join("")}${
                afterShown.length
                  ? `<table class="care-t">${afterShown
                      .map((a) =>
                        careRow(
                          `a:${a.c.id}:${a.label}`,
                          a.c,
                          `<span class="tag">${a.label}</span>${a.done ? "" : `<span class="tag ${(daysSince(a.ann) ?? 0) > 0 ? "red" : (daysSince(a.ann) ?? 0) === 0 ? "warm" : ""}">${annTag(a.ann)}</span>`}`,
                          esc([dateDow(a.gp) + " 기표", a.c.lender].filter(Boolean).join(" · ")),
                          a.done,
                          false,
                        ),
                      )
                      .join("")}</table>`
                  : ""
              }`
            : ""
        }
      </section>
      </div>
      <div class="dash-2">
        <section class="box">
        <div class="bh">${foldBtn("report", "아침 보고 · 접수자별")}
          <span class="chip dark">${esc(directNow().map(headName).join("·"))} 직접 진행</span>
          <span class="muted thin">접수자 ${groups.length}명 · 고객 ${targets.length}명${changedN ? ` · 오늘 바뀜 ${changedN}명` : ""}</span>
          <span class="grow"></span><a href="#" id="to-settings" class="tiny" title="${esc(ruleText)}">보고 문구 설정</a><span class="muted thin">전체 요약 복사</span><button class="b xs" id="copy-all" ${groups.length ? "" : "disabled"}>접수자별</button><button class="b xs p" id="copy-stages" ${groups.length ? "" : "disabled"} title="접수부터 기표예정까지 대출 절차 순서로 복사">절차순</button></div>
        ${
          repOpen
            ? `${repGrid("직접", groups)}
          <div class="broker"><div class="broker-h"><b>중개 보고 · 접수자별</b>
            <span class="muted thin">접수자 ${brokerGroups.length}명 · 고객 ${brokerGroups.reduce((n, [, cs]) => n + cs.length, 0)}명</span></div>
          ${repGrid("중개", brokerGroups)}</div>
`
            : ""
        }
      </section>
      </div>
      <section class="box"><div class="bh">${foldBtn("docs", "받은 서류 자동 정리")}
          <span class="muted thin">${ds.on ? `오늘 옮긴 서류 ${docs.moved.length}개 · 확인 필요 ${docs.pending.length}개` : "꺼짐"}${fMoves.length ? ` · 옮긴 폴더 ${fMoves.length}개` : ""}${fBad.length ? ` · <b class="bad">못 옮긴 폴더 ${fBad.length}개</b>` : ""}</span><span class="grow"></span>
          ${ds.on ? `<button class="b xs" id="doc-open">다운로드 폴더 열기</button>` : `<button class="b xs p" id="doc-on">켜기</button>`}</div>
        ${
          isOpen("docs") && (docs.moved.length || docs.pending.length || fMoves.length || fBad.length)
            ? `<div class="files"><div><div class="sub-h">오늘 옮긴 서류</div>${
                docs.moved.length
                  ? docs.moved
                      .map(
                        (r) => `<div class="f-row"><div class="fn">${esc(r.name)}<div class="to" title="${esc(r.dest_path)}">→ ${esc(r.dest_path)} · ${esc(r.at.slice(11, 16))}</div></div>
                  <button class="b xs" data-dundo="${r.id}">되돌리기</button></div>`,
                      )
                      .join("")
                  : `<div class="empty small" style="padding:8px">없음</div>`
              }</div>
              <div><div class="sub-h">확인이 필요한 서류</div>${
                docs.pending.length
                  ? docs.pending
                      .map((r) => {
                        const noDir = r.reason.startsWith(NO_FOLDER) ? Number(r.reason.slice(NO_FOLDER.length)) : 0;
                        const same = r.reason.startsWith("dup:") ? all.filter((c) => c.name === r.reason.slice(4)) : all.filter((c) => c.id === noDir);
                        return `<div class="f-row"><div class="fn">${esc(fileName(r.src_path))}<div class="to">${docReason(r.reason)}</div></div>
                    <span class="f-act"><select data-dsel="${r.id}" aria-label="옮길 고객">${noDir ? "" : `<option value="">고객 고르기</option>`}${same.map(custOpt).join("")}</select><button class="b xs p" data-dmove="${r.id}" data-nodir="${noDir}">${noDir ? "번호 붙은 새 폴더 만들기" : "옮기기"}</button><button class="b xs" data-dignore="${r.id}">무시</button></span></div>`;
                      })
                      .join("")
                  : `<div class="empty small" style="padding:8px">없음</div>`
              }</div>${
                fMoves.length || fBad.length
                  ? `<div class="wide"><div class="sub-h">오늘 옮긴 고객 폴더</div>${fBad
                      .map((p) => `<div class="f-row"><div class="fn">${esc(p.name)}<div class="to bad">못 옮김 · ${esc(p.why)}</div></div></div>`)
                      .join("")}${fMoves
                      .map(
                        (m) => `<div class="f-row"><div class="fn">${esc(m.name)}<div class="to" title="${esc(m.to_path)}">→ ${esc(m.to_path)} · ${esc(m.at.slice(11, 16))}</div></div>
                  <button class="b xs" data-fundo="${m.id}">되돌리기</button></div>`,
                      )
                      .join("")}</div>`
                  : ""
              }</div>`
            : ""
        }
      </section>
    </div>`;

  const content = $("#content");
  // 진행 단계 칸 너비: 경계를 끌면 양옆 두 칸만 바뀜, 놓으면 저장. 두 번 누르면 모두 같은 너비
  const stagesEl = $(".stages", content) as HTMLElement | null;
  // 칸 안 순서 ↑↓
  $("#dash-sort", content)?.addEventListener("click", async () => {
    await setSetting("dash_sort", dashAsc ? "desc" : "asc");
    renderDash();
  });
  // 카드 높이: 아래 손잡이를 끌어서 (칸 목록 최대 높이, settings dash_stage_h)
  const hrz = $("#stages-hrz", content) as HTMLElement | null;
  if (hrz && stagesEl) {
    const bodyH = () => (stagesEl.querySelector<HTMLElement>(".stage-body")?.getBoundingClientRect().height ?? 300);
    hrz.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      hrz.setPointerCapture(e.pointerId);
      const y0 = e.clientY;
      const max0 = Math.max(stageH || 300, Math.round(bodyH()));
      let h = max0;
      document.body.classList.add("row-resizing");
      const move = (ev: PointerEvent) => {
        h = Math.max(120, Math.min(1600, Math.round(max0 + ev.clientY - y0)));
        stagesEl.style.setProperty("--stage-h", `${h}px`);
      };
      const up = async () => {
        hrz.removeEventListener("pointermove", move);
        document.body.classList.remove("row-resizing");
        await setSetting("dash_stage_h", String(h));
      };
      hrz.addEventListener("pointermove", move);
      hrz.addEventListener("pointerup", () => void up(), { once: true });
    });
    hrz.addEventListener("dblclick", async () => {
      stagesEl.style.removeProperty("--stage-h");
      await setSetting("dash_stage_h", "");
    });
  }
  if (stagesEl) dragStages(stagesEl);
  $$<HTMLElement>("[data-rz]", content).forEach((h) => {
    h.addEventListener("dblclick", async () => {
      await setSetting("stage_cols", JSON.stringify(ones));
      if (stagesEl) stagesEl.style.gridTemplateColumns = colTpl(ones);
    });
    h.addEventListener("mousedown", (e) => {
      if (!stagesEl) return;
      e.preventDefault();
      const i = Number(h.dataset.rz);
      const px = [...stagesEl.children].map((c) => (c as HTMLElement).getBoundingClientRect().width);
      const x0 = e.clientX;
      const pair = px[i] + px[i + 1];
      document.body.classList.add("col-resizing");
      const move = (ev: MouseEvent) => {
        const a = Math.min(pair - 90, Math.max(90, px[i] + ev.clientX - x0));
        const w = [...px];
        w[i] = a;
        w[i + 1] = pair - a;
        stageCols = w.map((n) => Math.round(n));
        stagesEl.style.gridTemplateColumns = colTpl(stageCols);
      };
      const up = async () => {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", up);
        document.body.classList.remove("col-resizing");
        await setSetting("stage_cols", JSON.stringify(stageCols));
      };
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    });
  });
  $$<HTMLButtonElement>("[data-ssort]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      const k = b.dataset.ssort as SettleKey;
      // 기표일은 원래 순서가 이미 오름차순이라 첫 클릭에 바로 내림차순
      settleSort = settleSort?.k !== k ? { k, desc: k === "date" } : settleSort.desc ? null : { k, desc: true };
      await renderDash();
      $<HTMLButtonElement>(`[data-ssort="${k}"]`, content)?.focus({ preventScroll: true });
    }),
  );
  $<HTMLButtonElement>("#settle-list", content)?.addEventListener("click", () => {
    settleListOpen = !settleListOpen;
    renderDash();
  });
  $$<HTMLButtonElement>("[data-sm]", content).forEach((b) =>
    b.addEventListener("click", () => {
      settleMonth = addMonths((settleMonth || today().slice(0, 7)) + "-01", Number(b.dataset.sm)).slice(0, 7);
      if (settleMonth === today().slice(0, 7)) settleMonth = "";
      renderDash();
    }),
  );
  $$<HTMLButtonElement>("[data-fold]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      const k = b.dataset.fold!;
      await setSetting("dash_fold", JSON.stringify(isOpen(k) ? [...folded, k] : folded.filter((x) => x !== k)));
      renderDash();
    }),
  );
  $$<HTMLElement>("[data-open]", content).forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      go({ kind: "detail", id: Number(a.dataset.open) });
    }),
  );
  $$<HTMLElement>("[data-open]", content).forEach((a) =>
    a.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      void customerMenu(e, Number(a.dataset.open));
    }),
  );
  // 색 확인: 글에 맞는 색으로 바꾸기 / 색 그대로 두기 (같은 조합은 다시 묻지 않음)
  const fixColor = async (x: { c: Customer; m: ColorMismatch }) => {
    const n = await noteOfCustomer(x.c.id);
    const to = colorForKind(x.m.autoKind);
    if (!n || !to) return;
    await updateNote(n.id, { color: to });
    notifyChanged("note", n.id);
  };
  $$<HTMLButtonElement>("[data-cc-fix]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      const x = mismatches.find((y) => y.c.id === Number(b.dataset.ccFix));
      if (x) await fixColor(x);
      renderDash();
    }),
  );
  $$<HTMLButtonElement>("[data-cc-keep]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      const x = mismatches.find((y) => y.c.id === Number(b.dataset.ccKeep));
      if (x) await ackColor(x.c.id, x.m.color, x.m.lender);
      renderDash();
    }),
  );
  // 모두 바꾸기: 실수 방지로 두 번 눌러야 함
  $<HTMLButtonElement>("#cc-all")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    if (!btn.dataset.sure) {
      btn.dataset.sure = "1";
      btn.textContent = `${mismatches.length}명 색 바꾸기 — 한 번 더 누르세요`;
      return;
    }
    btn.disabled = true;
    for (const x of mismatches) await fixColor(x);
    renderDash();
  });
  // ▾ : 그 접수자 카드 안에 카톡 문구 펼치기/접기
  $$<HTMLButtonElement>("[data-rtoggle]", content).forEach((b) =>
    b.addEventListener("click", () => {
      const w = b.dataset.rtoggle!;
      if (reportOpenCard.has(w)) reportOpenCard.delete(w);
      else reportOpenCard.add(w);
      renderDash();
    }),
  );
  // 카톡 복사: 그 접수자에게 보낼 문구를 바로 복사 (접수 이력에도 기록)
  $$<HTMLButtonElement>("[data-rcopy]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      const [kind, ...rest] = b.dataset.rcopy!.split("|") as [DealKind, ...string[]];
      const g = (kind === "직접" ? groups : brokerGroups).find(([w]) => w === rest.join("|"));
      if (!g) return;
      await copyText(repText(kind, g[1]));
      for (const c of g[1])
        await addHistoryOnce(c.id, now, kind === "직접" ? `아침 보고 (${g[0]}): ${reportStatus(c, rules, planDates)}` : `중개 보고 (${g[0]}): ${reportStatus(c, rules, planDates)}${c.lender ? ` (${headName(c.lender)})` : ""}`);
      // 다시 그리지 않고 이 카드에만 "보냄 09:10"을 붙임
      const key = b.dataset.rcopy!;
      const t = new Date();
      sent[key] = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
      sentText[key] = Object.fromEntries(g[1].map((c) => [c.id, reportStatus(c, rules, planDates)]));
      await setSetting("report_sent", JSON.stringify({ date: now, at: sent, text: sentText }));
      b.closest(".rg")!.querySelectorAll(".dot-new").forEach((x) => x.remove());
      const head = b.closest(".rg-h")!;
      head.querySelector(".rg-sent")?.remove();
      head.querySelector("b")!.insertAdjacentHTML("afterend", sentTag(key, g[1]));
      b.textContent = "복사됨";
      setTimeout(() => (b.textContent = "카톡 복사"), 1500);
    }),
  );
  // 사후관리·생일 (12-28 숨형 시안): 카드 문구 바꾸기 / 고객 줄 복사·번호·오늘 연락함·취소 / 줄 눌러 그 고객 문구 고치기
  $$<HTMLButtonElement>("[data-amsg]", content).forEach((b) =>
    b.addEventListener("click", () => {
      const k = b.dataset.amsg!;
      afterPick.set(k, (afterPick.get(k) ?? 0) + 1);
      renderDash();
    }),
  );
  $$<HTMLButtonElement>("[data-tplnext]", content).forEach((b) =>
    b.addEventListener("click", () => {
      birthdayPick.set(-1, (birthdayPick.get(-1) ?? 0) + 1);
      renderDash();
    }),
  );
  $$<HTMLButtonElement>("[data-acopy]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      await copyText($<HTMLTextAreaElement>(`[data-atext="${b.dataset.acopy}"]`, content).value);
      b.textContent = "복사됨";
      setTimeout(() => (b.textContent = "복사"), 1500);
    }),
  );
  const custOf = (id: number) => all.find((c) => c.id === id)!;
  $$<HTMLButtonElement>("[data-ccopy]", content).forEach((b) =>
    b.addEventListener("click", async (e) => {
      e.stopPropagation();
      const key = b.dataset.ccopy!;
      const ta = $<HTMLTextAreaElement>(`[data-cedit="${key}"]`, content);
      await copyText(ta ? ta.value : careText(key, custOf(Number(b.dataset.cid))));
      b.textContent = "복사됨";
      setTimeout(() => (b.textContent = "복사"), 1500);
    }),
  );
  $$<HTMLButtonElement>("[data-cphone]", content).forEach((b) =>
    b.addEventListener("click", async (e) => {
      e.stopPropagation();
      await copyText(b.dataset.cphone!);
      b.textContent = "복사됨";
      setTimeout(() => (b.textContent = "번호"), 1500);
    }),
  );
  const careHist = (key: string) => {
    const [kind, id, label] = key.split(":");
    return { id: Number(id), text: kind === "b" ? "생일 연락" : `사후관리 ${label} 연락` };
  };
  $$<HTMLButtonElement>("[data-cdone]", content).forEach((b) =>
    b.addEventListener("click", async (e) => {
      e.stopPropagation();
      const { id, text } = careHist(b.dataset.cdone!);
      b.disabled = true; // 저장하고 다시 그리기 전에 먼저 눌린 것을 보여 줌
      b.textContent = "✓ 오늘 연락함";
      try {
        await addHistoryOnce(id, now, text);
        await updateCustomer(id, { last_contact: now });
      } catch (err) {
        toast("저장하지 못했습니다: " + err, true);
        return renderDash();
      }
      if (careOpen === b.dataset.cdone) careOpen = null;
      renderDash();
    }),
  );
  $$<HTMLButtonElement>("[data-cundo]", content).forEach((b) =>
    b.addEventListener("click", async (e) => {
      e.stopPropagation();
      const { id, text } = careHist(b.dataset.cundo!);
      await removeHistory(id, now, text);
      renderDash();
    }),
  );
  $$<HTMLElement>("tr.care-r", content).forEach((tr) =>
    tr.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a, button") || tr.classList.contains("done")) return;
      careOpen = careOpen === tr.dataset.ckey ? null : tr.dataset.ckey!;
      renderDash();
      $<HTMLTextAreaElement>(`[data-cedit="${careOpen}"]`, content)?.focus();
    }),
  );
  $$<HTMLTextAreaElement>("[data-cedit]", content).forEach((ta) => ta.addEventListener("input", () => careEdit.set(ta.dataset.cedit!, ta.value)));
  $$<HTMLButtonElement>("[data-afilter]", content).forEach((b) =>
    b.addEventListener("click", () => {
      afterFilter = b.dataset.afilter as typeof afterFilter;
      renderDash();
    }),
  );
  // 모두 연락함: 보이는 6개월·1년 고객 (한 번 더 눌러야 표시). 명절 인사에는 두지 않음 (12-22 숨형)
  $<HTMLButtonElement>("#after-all")?.addEventListener("click", async (e) => {
    const todo = afterShown.filter((a) => !a.done);
    if (!armTwice(e.currentTarget as HTMLButtonElement, `${todo.length}건 모두 — 한 번 더 누르세요`)) return;
    for (const label of ["6개월", "1년"]) await markContacted(todo.filter((a) => a.label === label).map((a) => a.c.id), now, `사후관리 ${label} 연락`);
    toast(`${todo.length}건을 연락함으로 표시했습니다`);
    renderDash();
  });
  $<HTMLButtonElement>("#hol-msg")?.addEventListener("click", () => {
    holMsgOpen = !holMsgOpen;
    renderDash();
  });
  $<HTMLButtonElement>("#hol-list")?.addEventListener("click", () => {
    holListOpen = !holListOpen;
    renderDash();
  });
  $<HTMLButtonElement>("#hol-phones")?.addEventListener("click", async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    // 같은 번호는 한 번만 (12-29 숨형). 적은 모양이 달라도 숫자가 같으면 같은 번호
    const phones = new Map<string, string>();
    for (const c of executed) {
      const k = c.phone.replace(/\D/g, "");
      if (k && !phones.has(k)) phones.set(k, c.phone);
    }
    await copyText([...phones.values()].join("\n"));
    b.textContent = `${phones.size}개 복사됨`;
  });
  // 받은 서류
  $<HTMLButtonElement>("#doc-on")?.addEventListener("click", async () => {
    await setDocAuto(true);
    renderDash();
  });
  $<HTMLButtonElement>("#doc-open")?.addEventListener("click", () => invoke("open_folder", { path: ds.dir }).catch((e) => toast(String(e), true)));
  // 고객 고르기: 전체 고객은 마우스를 올리거나 고를 때 채움. 미리 넣으면 서류 수 × 고객 수만큼 그려서 화면이 늦게 뜸 (12-28 숨형)
  let allOpts = "";
  $$<HTMLSelectElement>("[data-dsel]", content).forEach((sel) => {
    const fill = () => {
      if (sel.dataset.full) return;
      sel.dataset.full = "1";
      allOpts ||= [...all].sort((a, b) => a.name.localeCompare(b.name, "ko") || a.id - b.id).map(custOpt).join("");
      const line = [...sel.options].some((o) => o.value) ? `<option disabled>──────</option>` : "";
      sel.insertAdjacentHTML("beforeend", line + allOpts);
    };
    for (const k of ["pointerenter", "pointerdown", "focus"]) sel.addEventListener(k, fill);
  });
  const docAct = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      toast(String(e), true);
    }
    renderDash();
  };
  $$<HTMLButtonElement>("[data-dundo]", content).forEach((b) => b.addEventListener("click", () => docAct(() => undoDoc(Number(b.dataset.dundo)))));
  $$<HTMLButtonElement>("[data-fundo]", content).forEach((b) => b.addEventListener("click", () => docAct(() => undoFolderMove(Number(b.dataset.fundo)))));
  $$<HTMLButtonElement>("[data-dignore]", content).forEach((b) => b.addEventListener("click", () => docAct(() => ignoreDoc(Number(b.dataset.dignore)))));
  $$<HTMLButtonElement>("[data-dmove]", content).forEach((b) =>
    b.addEventListener("click", () => {
      const cid = Number($<HTMLSelectElement>(`[data-dsel="${b.dataset.dmove}"]`, content).value);
      if (!cid) return toast("옮길 고객을 고르세요", true);
      docAct(async () => {
        if (!(await moveDocManual(Number(b.dataset.dmove), cid, cid === Number(b.dataset.nodir))))
          toast("이 고객은 연결된 폴더가 없습니다. [번호 붙은 새 폴더 만들기]를 누르면 만들어 옮깁니다", true);
      });
    }),
  );
  $<HTMLAnchorElement>("#to-settings")?.addEventListener("click", (e) => {
    e.preventDefault();
    go({ kind: "settings" });
  });

  // 이 고객의 보고 문구만 고침(Enter 또는 칸 밖을 누르면 저장). 지우거나 칸 이름의 문구와 같게 쓰면 자동으로 돌아감
  $$<HTMLElement>("[data-memo]", content).forEach((el) => {
    el.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") {
        e.preventDefault();
        el.blur();
      }
    });
    el.addEventListener("blur", async () => {
      const c = all.find((x) => x.id === Number(el.dataset.memo))!;
      const v = (el.textContent ?? "").trim();
      if (v === reportStatus(c, rules, planDates)) return;
      const own = v === autoReport(c.status, rules, planDates.get(c.id)) ? "" : v;
      if (own === c.report_text.trim()) return renderDash();
      const patch: Partial<Customer> = { report_text: own, changed_at: now };
      Object.assign(c, patch);
      await updateCustomer(c.id, patch);
      renderDash();
    });
  });
  // 전체 요약: 접수자별 / 대출 절차 순 (12-29 숨형). 절차 순서 = 진행 칸 순서
  const copyBtn = (sel: string, label: string, text: () => string) =>
    $<HTMLButtonElement>(sel, content)?.addEventListener("click", async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      await copyText(text());
      b.textContent = "복사됨";
      setTimeout(() => (b.textContent = label), 1500);
    });
  copyBtn("#copy-all", "접수자별", () => summaryText(groups, rules, planDates));
  copyBtn("#copy-stages", "절차순", () => stageSummaryText(targets, statuses(), rules, planDates));
}



/* ================= 고객 목록 ================= */

/** "2027-01" → "27년 1월 조견" */
const monthLabel = (m: string) => (m ? `${m.slice(2, 4)}년 ${Number(m.slice(5))}월 조견` : "");

/** 고객 목록을 그릴 때 채우는 고객별 기표일 */
let listFunded = new Map<number, string>();
/** 보류·취소 칸에 있는 고객 id → 그 칸 이름. 고객의 진행 상태는 옛 값으로 남아 있어 목록에는 칸 이름을 보임 (12-30 숨형) */
let listStopped = new Map<number, string>();
const listStatus = (c: Customer): string => listStopped.get(c.id) ?? c.status;

/** 고객 목록 열: 제목을 끌어서 순서를 바꾸고, 순서는 설정에 저장 */
const LIST_COLS: Record<string, { label: string; cell: (c: Customer) => string }> = {
  name: {
    label: "차주(담제)",
    cell: (c) =>
      `<b>${esc(c.name) || "(이름 없음)"}</b>${
        c.provider && c.provider !== c.name ? ` <span class="muted">(${esc(c.provider)})</span>` : ""
      }`,
  },
  phone: { label: "연락처", cell: (c) => esc(c.phone) },
  partner: { label: "접수자", cell: (c) => esc(partnerText(c)) },
  status: { label: "진행 상태", cell: (c) => chip(listStatus(c)) },
  sub: { label: "내 메모 상태", cell: (c) => esc(c.sub_status) },
  reaction: { label: "반응도", cell: (c) => dots(c.reaction) },
  last: {
    label: "마지막 연락",
    cell: (c) => {
      const d = daysSince(c.last_contact);
      return `<span class="${d !== null && d > 30 ? "late" : ""}">${esc(shortDate(c.last_contact))}</span>`;
    },
  },
  wrapper: { label: "소개자", cell: (c) => esc(c.wrapper || c.referrer) },
  deal: { label: "직접/중개", cell: (c) => `${dealTag(kindOfC(c), c.lender)}${ownTag(c)} <span class="muted">${esc(c.lender)}</span>` },
  addr: { label: "담보물", cell: (c) => esc(c.addr_jibun || c.addr_road) },
  nice: { label: "NICE", cell: (c) => esc(c.nice) },
  kcb: { label: "KCB", cell: (c) => esc(c.kcb) },
  received: { label: "접수일", cell: (c) => esc(shortDate(c.received_at)) },
  funded: {
    label: "기표일",
    cell: (c) => {
      const d = fundedShown(c, listFunded);
      // 아직 안 지난 날은 예정이라고 표시
      return d > today() ? `${esc(shortDate(d))} <span class="muted">예정</span>` : esc(shortDate(d));
    },
  },
};

/** 정렬에 쓰는 값. 비어 있으면("" 또는 0) 어느 방향이든 맨 아래로 */
const SORT_VAL: Record<string, (c: Customer, kind: string) => string | number> = {
  name: (c) => c.name,
  phone: (c) => c.phone,
  partner: (c) => (partnerText(c) === "-" ? "" : partnerText(c)),
  // 글자순이 아니라 진행 순서대로. 진행 칸에 없는 상태(부결·보류 등)는 그 뒤에 이름끼리 모음
  status: (c) => (listStatus(c) ? `${statuses().indexOf(listStatus(c)) + 1 || 999} ${listStatus(c)}` : ""),
  sub: (c) => c.sub_status,
  reaction: (c) => Number(c.reaction) || 0,
  last: (c) => c.last_contact,
  wrapper: (c) => c.wrapper || c.referrer,
  deal: (c, kind) => {
    const n = ["직접", "중개"].indexOf(kind) + 1 || (isOwn(noteColors.get(c.id)) ? 3 : 0);
    return n || c.lender ? `${n || 9}${c.lender}` : "";
  },
  addr: (c) => c.addr_jibun || c.addr_road,
  nice: (c) => Number(c.nice) || 0,
  kcb: (c) => Number(c.kcb) || 0,
  received: (c) => c.received_at,
  funded: (c) => fundedShown(c, listFunded),
};
/** 처음 누를 때 큰 것(최근 것)부터 보는 칸 */
const DESC_FIRST = ["reaction", "last", "nice", "kcb", "received", "funded"];
const collator = new Intl.Collator("ko", { numeric: true });

async function listColOrder(): Promise<string[]> {
  const keys = Object.keys(LIST_COLS);
  let saved: string[] = [];
  try {
    saved = JSON.parse((await getSetting("list_cols")) || "[]");
  } catch {
    /* 저장값이 깨졌으면 기본 순서 */
  }
  const order = saved.filter((k) => keys.includes(k));
  const all = [...order, ...keys.filter((k) => !order.includes(k))];
  // 전에 칸 순서를 저장해 둔 PC에서도 새로 생긴 연락처는 맨 끝이 아니라 이름 옆에
  if (!order.includes("phone")) {
    all.splice(all.indexOf("phone"), 1);
    all.splice(all.indexOf("name") + 1, 0, "phone");
  }
  return all;
}

/** 숨긴 칸. 이름은 누구 줄인지 알아야 하므로 숨길 수 없음 */
async function listHidden(): Promise<Set<string>> {
  try {
    const v = JSON.parse((await getSetting("list_hidden")) || "[]");
    return new Set<string>(Array.isArray(v) ? v.filter((k) => k !== "name") : []);
  } catch {
    return new Set(); // 저장값이 깨졌으면 모두 띄움
  }
}

/** 우클릭 메뉴를 그 자리에 띄우고, 바깥을 누르거나 ESC면 닫음 */
function closeOutside(m: HTMLElement): void {
  const types = ["pointerdown", "keydown", "wheel"];
  const drop = () => {
    m.remove();
    types.forEach((t) => window.removeEventListener(t, close, true));
    window.removeEventListener("blur", drop);
  };
  const close = (e: Event) => {
    if (!m.isConnected) return drop();
    if (e instanceof KeyboardEvent ? e.key !== "Escape" : m.contains(e.target as Node)) return;
    drop();
    if (!(e instanceof PointerEvent) || e.button !== 0) return;
    // 메뉴를 닫으려고 누른 것이므로 그 자리의 단추·줄은 하지 않음
    e.stopPropagation();
    const eat = (ev: Event) => ev.stopPropagation();
    window.addEventListener("click", eat, { capture: true, once: true });
    window.addEventListener("pointerup", () => setTimeout(() => window.removeEventListener("click", eat, true)), { once: true });
  };
  types.forEach((t) => window.addEventListener(t, close, true));
  window.addEventListener("blur", drop); // 바탕화면·다른 프로그램을 눌렀을 때
}

type RowMenuItem = "-" | { label: string; run: () => unknown; danger?: boolean };
/** 관리 창의 촘촘한 우클릭 메뉴. color가 있으면 맨 위에 색 한 줄 */
function rowMenu(e: MouseEvent, items: RowMenuItem[], color?: { now: string; pick: (k: string) => unknown }): void {
  document.querySelector(".col-menu")?.remove();
  const m = document.createElement("div");
  m.className = "col-menu row-menu";
  m.innerHTML =
    (color
      ? `<div class="colors">${Object.entries(COLORS)
          .map(([k, c]) => `<button class="swatch${k === color.now ? " on" : ""}" data-color="${k}" title="${esc(colorLabel(k))}" aria-label="${esc(colorLabel(k))}" style="background:${c.bar}"></button>`)
          .join("")}</div>`
      : "") + items.map((it, i) => (it === "-" ? "<hr>" : `<button data-i="${i}"${it.danger ? ` class="danger"` : ""}>${esc(it.label)}</button>`)).join("");
  document.body.appendChild(m);
  m.style.left = Math.max(2, Math.min(e.clientX, window.innerWidth - m.offsetWidth - 2)) + "px";
  m.style.top = Math.max(2, Math.min(e.clientY, window.innerHeight - m.offsetHeight - 2)) + "px";
  m.addEventListener("contextmenu", (ev) => ev.preventDefault());
  closeOutside(m);
  m.addEventListener("click", async (ev) => {
    const t = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!t) return;
    const it = t.dataset.i ? items[Number(t.dataset.i)] : null;
    m.remove();
    try {
      if (t.dataset.color) await color!.pick(t.dataset.color);
      else if (it && it !== "-") await it.run();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), true);
    }
  });
}

/** 대시보드 고객 우클릭 메뉴 (12-24 숨형): 진행 보드의 고객 메뉴와 같은 기능 + 고객 정보·서류 폴더 */
async function customerMenu(e: MouseEvent, cid: number): Promise<void> {
  const [c, note, newest, raw, order] = await Promise.all([getCustomer(cid), placeNote(cid), noteOfCustomer(cid), listBoards(), getSetting("dash_order")]);
  if (!c) return;
  // 진행 상태 먼저, 그다음 목록
  const boards = dashSorted(raw, order).sort((a, b) => (b.on_dash !== 0 ? 1 : 0) - (a.on_dash !== 0 ? 1 : 0));
  const items: RowMenuItem[] = [
    { label: "고객 정보 열기", run: () => go({ kind: "detail", id: cid }) },
    ...(note ? [{ label: "스티커로 띄우기", run: () => openNoteWindow(note.id) }] : []),
    {
      label: "서류 폴더 열기",
      run: async () => {
        const path = await locateFolder(c);
        if (!path && canAutoCreate(c)) return toast(madeText(await createFolder(c)));
        if (!path) return toast("연결된 폴더가 없습니다. 고객 정보의 '서류 폴더'에서 새로 만들 수 있습니다", true);
        await invoke("open_folder", { path });
      },
    },
  ];
  if (note) {
    items.push("-", ...boards.filter((b) => b.id !== note.board_id).map((b) => ({ label: `→ ${b.title}(으)로 옮기기`, run: () => saveStage(cid, b.id) })), "-");
    if (note.board_id != null)
      items.push({
        label: "보드에서 빼기",
        run: async () => {
          await moveNote(note.id, null);
          notifyChanged("all");
        },
      });
    items.push({
      label: "메모 삭제",
      danger: true,
      run: async () => {
        const how = await askDeleteNotes([note.id]);
        if (!how) return;
        const gone = await deleteNotes([note.id], how === "both");
        notifyChanged("note-deleted", note.id);
        notifyChanged("all");
        toast(gone.length ? `${c.name} 메모와 고객 정보를 휴지통으로 옮겼습니다` : `${c.name} 메모를 휴지통으로 옮겼습니다 (고객 정보는 그대로)`);
      },
    });
  }
  rowMenu(
    e,
    items,
    newest
      ? {
          now: newest.color,
          pick: async (k) => {
            await updateNote(newest.id, { color: k });
            notifyChanged("note", newest.id);
          },
        }
      : undefined,
  );
}

/** 머리글 우클릭 메뉴: 체크된 칸만 표에 띄움. 여러 칸을 이어서 고를 수 있게 바깥을 누르거나 ESC로 닫음 */
function colMenu(x: number, y: number, order: string[], hidden: Set<string>): void {
  document.querySelector(".col-menu")?.remove();
  const m = document.createElement("div");
  m.className = "col-menu";
  m.innerHTML = `<div class="hd">띄울 칸</div>${order
    .map(
      (k) =>
        `<label><input type="checkbox" value="${k}"${hidden.has(k) ? "" : " checked"}${k === "name" ? " disabled" : ""}>${LIST_COLS[k].label}</label>`,
    )
    .join("")}`;
  document.body.appendChild(m);
  m.style.left = Math.max(2, Math.min(x, window.innerWidth - m.offsetWidth - 2)) + "px";
  m.style.top = Math.max(2, Math.min(y, window.innerHeight - m.offsetHeight - 2)) + "px";
  m.addEventListener("contextmenu", (e) => e.preventDefault());
  m.addEventListener("change", async (e) => {
    const box = e.target as HTMLInputElement;
    if (box.checked) hidden.delete(box.value);
    else {
      hidden.add(box.value);
      if (state.sort?.k === box.value) state.sort = null; // 안 보이는 칸으로 정렬된 채 남지 않게
    }
    await setSetting("list_hidden", JSON.stringify([...hidden]));
    if (state.view.kind === "list") await renderList();
  });
  closeOutside(m);
  m.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus({ preventScroll: true });
}

/** 고객 목록 칸 너비(px). 한 번도 안 바꿨으면 비어 있고, 그때는 내용에 맞춰 자동 */
async function listColWidths(): Promise<Record<string, number>> {
  try {
    const v = JSON.parse((await getSetting("list_widths")) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {}; // 저장값이 깨졌으면 자동 너비
  }
}
const COL_MIN = 40;
/** 정해 둔 너비로 표를 맞춤. 맨 끝 칸은 남는 자리를 채움 */
function applyColWidths(order: string[], w: Record<string, number>): void {
  const table = $<HTMLTableElement>("table.t.list");
  const on = Object.keys(w).length > 0;
  table.classList.toggle("fixed", on);
  if (!on) return;
  const px = (k: string) => Math.max(COL_MIN, Number(w[k]) || 120);
  table.style.width = `max(100%, ${order.reduce((t, k) => t + px(k), 0)}px)`;
  $$<HTMLElement>("th[data-col]", table).forEach((th, i) => (th.style.width = i === order.length - 1 ? "auto" : px(th.dataset.col!) + "px"));
}

async function renderList() {
  const filter = state.filter === "전체" ? "" : state.filter;
  // 자료는 한꺼번에 읽음. 고객 전체를 이미 읽으므로 검색어가 있을 때만 따로 찾음 (12-28 숨형)
  const [aliases, colorsNow, all, pyoRows, hits, boards, inBoard, fullOrder, hidden, widths] = await Promise.all([
    loadAliases(),
    customerColors(),
    allCustomers(),
    fundedRows(),
    state.query.trim() ? listCustomers(state.query, "") : null,
    listBoards(),
    customerBoards(),
    listColOrder(), // 숨긴 칸까지 모두
    listHidden(),
    listColWidths(),
  ]);
  if (state.view.kind !== "list") return; // 읽는 사이 다른 탭으로 넘어갔으면 그 화면을 덮지 않음
  noteColors = colorsNow;
  listFunded = fundedDates(all, pyoRows);
  const stops = new Map(boards.filter((b) => b.on_dash === 0 && STOP.test(b.title)).map((b) => [b.id, b.title.trim()]));
  listStopped = new Map([...inBoard].filter(([, b]) => stops.has(b)).map(([c, b]) => [c, stops.get(b)!]));
  // listCustomers와 같은 순서: 최근에 고친 고객 먼저
  const base =
    hits?.filter((c) => !filter || listStatus(c) === filter) ??
    all
      .filter((c) => !filter || listStatus(c) === filter)
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : b.id - a.id));
  const kOf = (c: Customer) => kindOfC(c, aliases);
  // 거르기: 직접 / 중개 / 자건(빨강 메모, 직접 담당 건은 직접과 겹침)
  const dealHit = (c: Customer, d: string) => (d === "자건" ? isOwn(noteColors.get(c.id)) : kOf(c) === d);
  const rows = base.filter((c) => state.deal === "전체" || dealHit(c, state.deal));
  if (state.sort) {
    const { k, desc } = state.sort;
    const val = new Map(rows.map((c) => [c.id, SORT_VAL[k](c, kOf(c))]));
    rows.sort((a, b) => {
      const x = val.get(a.id)!;
      const y = val.get(b.id)!;
      if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
      const r = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
      return desc ? -r : r;
    });
  }
  const order = fullOrder.filter((k) => !hidden.has(k));
  const countOf = (s: string) => (s === "전체" ? all.length : all.filter((c) => listStatus(c) === s).length);
  // 고객이 수천 명이어도 바로 뜨게 앞쪽 줄만 먼저 그리고, 아래로 내리면 이어서 그림 (다시 그릴 땐 보던 데까지)
  let shown = Math.min(rows.length, Math.max(200, $$("[data-row]").length));
  const rowsHtml = (from: number, to: number) =>
    rows
      .slice(from, to)
      .map((c) => `<tr data-row="${c.id}">${order.map((k) => `<td class="c-${k}">${LIST_COLS[k].cell(c)}</td>`).join("")}</tr>`)
      .join("");
  setTop("고객 목록", `${all.length}명 중 ${rows.length}명${state.query ? ` · "${state.query}"` : ""}`);
  $("#content").innerHTML = `
    <div class="filterbar">${["전체", ...statuses(), ...new Set(stops.values())]
      .map(
        (s) =>
          `<button class="filter ${state.filter === s ? "on" : ""}" data-filter="${s}">${s} <span class="n">${countOf(s)}</span></button>`,
      )
      .join("")}<span class="fsep"></span>${(["전체", "직접", "중개", "자건"] as const)
      .map(
        (d) =>
          `<button class="filter ${state.deal === d ? "on" : ""}" data-deal="${d}">${d === "자건" ? "자건·반자건" : d} <span class="n">${d === "전체" ? all.length : all.filter((c) => dealHit(c, d)).length}</span></button>`,
      )
      .join("")}</div>
    <table class="t list">
      <thead><tr>${order
        .map(
          (k, i) =>
            `<th data-col="${k}" tabindex="0" title="누르면 정렬 (▲ ▼ 원래대로) · 끌면 칸 옮기기 · 우클릭하면 칸 띄우기/숨기기"${
              state.sort?.k === k ? ` aria-sort="${state.sort.desc ? "descending" : "ascending"}"` : ""
            }${i === order.length - 1 ? ' class="last"' : ""}>${LIST_COLS[k].label}<i class="so" aria-hidden="true">${
              state.sort?.k === k ? (state.sort.desc ? "▼" : "▲") : "↕"
            }</i>${i === order.length - 1 ? "" : `<span class="rz" title="끌면 너비 조절 · 두 번 누르면 내용에 맞춤"></span>`}</th>`,
        )
        .join("")}</tr></thead>
      <tbody>${
        rows.length
          ? rowsHtml(0, shown)
          : `<tr><td colspan="${order.length}" class="empty">찾는 고객이 없습니다</td></tr>`
      }</tbody>
    </table>`;
  applyColWidths(order, widths);
  $$<HTMLButtonElement>("[data-filter]").forEach((b) =>
    b.addEventListener("click", () => {
      state.filter = b.dataset.filter!;
      renderList();
    }),
  );
  $$<HTMLButtonElement>("[data-deal]").forEach((b) =>
    b.addEventListener("click", () => {
      state.deal = b.dataset.deal as typeof state.deal;
      renderList();
    }),
  );
  // 줄 어디를 눌러도 고객 화면으로
  const body = $<HTMLElement>("table.list tbody");
  body.addEventListener("click", (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    if (tr) go({ kind: "detail", id: Number(tr.dataset.row) });
  });
  if (shown < rows.length) {
    const more = new IntersectionObserver(
      (hits) => {
        if (!hits.some((h) => h.isIntersecting)) return;
        more.disconnect();
        body.insertAdjacentHTML("beforeend", rowsHtml(shown, shown + 300));
        shown += 300;
        if (shown < rows.length) more.observe(body.lastElementChild!);
      },
      { rootMargin: "1500px" },
    );
    more.observe(body.lastElementChild!);
  }
  // 머리글 오른쪽 경계: 끌면 너비 조절, 두 번 누르면 내용에 맞춤
  $$<HTMLElement>("th[data-col] .rz").forEach((rz) => {
    const th = rz.closest<HTMLTableCellElement>("th")!;
    const k = th.dataset.col!;
    // 처음 바꿀 때는 지금 보이는 너비에서 시작 (다른 칸은 그대로 있게)
    const start = () => {
      if (!Object.keys(widths).length)
        $$<HTMLElement>("th[data-col]").forEach((x, i) => {
          if (i < order.length - 1) widths[x.dataset.col!] = Math.ceil(x.getBoundingClientRect().width); // 내림하면 글자 끝이 …로 잘림
        });
    };
    const save = () => setSetting("list_widths", JSON.stringify(widths));
    rz.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation(); // 정렬·칸 옮기기로 넘어가지 않게
      const x0 = e.clientX;
      const w0 = th.offsetWidth;
      let moved = false;
      const move = (ev: PointerEvent) => {
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        moved = true;
        document.body.classList.add("col-resizing");
        start();
        widths[k] = Math.max(COL_MIN, Math.round(w0 + ev.clientX - x0));
        applyColWidths(order, widths);
      };
      const end = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        document.body.classList.remove("col-resizing");
        if (moved) void save();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    });
    rz.addEventListener("dblclick", () => {
      start();
      widths[k] = COL_MIN;
      applyColWidths(order, widths); // 좁힌 상태에서 넘친 길이 = 내용 너비
      const need = [th, ...$$<HTMLElement>(`td.c-${k}`)].map((x) => x.scrollWidth);
      widths[k] = Math.min(600, Math.max(...need) + 14);
      applyColWidths(order, widths);
      void save();
    });
  });
  // 머리글: 누르면 정렬, 끌면 칸 옮기기.
  // 윈도우 관리 창에서는 브라우저 기본 끌기(draggable)가 막힐 수 있어 마우스 움직임을 직접 따라감
  $("table.list thead").addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const me = e as MouseEvent;
    colMenu(me.clientX, me.clientY, fullOrder, hidden);
  });
  const ths = $$<HTMLTableCellElement>("th[data-col]");
  const sortBy = async (k: string) => {
    const first = DESC_FIRST.includes(k);
    state.sort = state.sort?.k !== k ? { k, desc: first } : state.sort.desc === first ? { k, desc: !first } : null;
    await renderList();
  };
  ths.forEach((th) => {
    const k = th.dataset.col!;
    th.addEventListener("keydown", async (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      await sortBy(k);
      $<HTMLElement>(`th[data-col="${k}"]`)?.focus();
    });
    th.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); // 글자가 파랗게 선택되지 않게
      const x0 = e.clientX;
      let moving = false;
      let to: { k: string; after: boolean } | null = null;
      const move = (ev: PointerEvent) => {
        if (!moving && Math.abs(ev.clientX - x0) < 6) return;
        moving = true;
        th.classList.add("dragging");
        document.body.classList.add("col-dragging");
        to = null;
        for (const x of ths) {
          const b = x.getBoundingClientRect();
          const hit = x !== th && ev.clientX >= b.left && ev.clientX <= b.right;
          const after = ev.clientX > b.left + b.width / 2;
          x.classList.toggle("over", hit && !after);
          x.classList.toggle("over-r", hit && after);
          if (hit) to = { k: x.dataset.col!, after };
        }
      };
      const end = async (ev: Event) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        document.body.classList.remove("col-dragging");
        ths.forEach((x) => x.classList.remove("dragging", "over", "over-r"));
        if (ev.type === "pointercancel") return;
        if (!moving) return void (await sortBy(k));
        if (!to) return;
        const next = fullOrder.filter((x) => x !== k); // 숨긴 칸의 자리도 지킴
        next.splice(next.indexOf(to.k) + (to.after ? 1 : 0), 0, k);
        if (next.join() === fullOrder.join()) return;
        await setSetting("list_cols", JSON.stringify(next));
        await renderList();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    });
  });
}

/* ================= 스티커 메모 관리 ================= */

async function newStickyNote() {
  const nid = await createNote({});
  notifyChanged("all");
  await openNoteWindow(nid);
}

/** 표 줄 끌어서 순서 바꾸기 (마우스로 잡고 위아래로 끌면 바로 자리가 바뀜, 놓으면 저장).
    rows: 순서를 바꿀 줄들(같은 tbody 안), 잡는 곳 = 줄의 .grip 또는 입력칸·버튼이 아닌 곳.
    done: 놓았을 때 새 순서(각 줄의 key)로 불림. 순서가 안 바뀌었으면 안 불림 */
function dragRows(rows: HTMLElement[], key: (tr: HTMLElement) => string, done: (keys: string[]) => void): void {
  if (rows.length < 2) return;
  const before = rows.map(key).join("\n");
  rows.forEach((tr) => {
    tr.classList.add("drag-row");
    tr.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, select, button, label, a, textarea")) return;
      e.preventDefault();
      const body = tr.parentElement!;
      tr.classList.add("drag-on");
      document.body.classList.add("row-dragging");
      const move = (ev: PointerEvent) => {
        const live = rows.filter((r) => r !== tr);
        for (const r of live) {
          const b = r.getBoundingClientRect();
          if (ev.clientY < b.top || ev.clientY > b.bottom) continue;
          // 위쪽 절반이면 그 줄 앞, 아래쪽 절반이면 그 줄 뒤
          if (ev.clientY < b.top + b.height / 2) body.insertBefore(tr, r);
          else body.insertBefore(tr, r.nextSibling);
          break;
        }
      };
      const up = () => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        tr.classList.remove("drag-on");
        document.body.classList.remove("row-dragging");
        const order = [...body.children].filter((r) => rows.includes(r as HTMLElement)).map((r) => key(r as HTMLElement));
        if (order.join("\n") !== before) done(order);
      };
      // 줄을 옮기면 붙잡기(capture)가 풀리므로 문서 전체에서 받음
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
  });
}

async function renderMemos() {
  await purgeTrash();
  const trash = await listTrash();
  // 표는 대시보드 순서대로 (보이는 칸 먼저)
  const boards = dashSorted(await listBoards(), await getSetting("dash_order")).sort(
    (a, b) => (b.on_dash !== 0 ? 1 : 0) - (a.on_dash !== 0 ? 1 : 0),
  );
  const dashIds = boards.filter((b) => b.on_dash !== 0).map((b) => b.id);
  const groups = await memosByStatus(boards);
  const rowsOf = (k: string) => groups.get(k) ?? [];
  // 왼쪽 표의 줄: 진행 상태(순서대로) → 상태와 관계없는 칸 → 상태 없는 고객 → 고객이 아닌 메모
  const names = new Map<string, string>([...boards.map((b): [string, string] => [String(b.id), b.title]), ["none", "상태 없음"], ["etc", "일반 메모"]]);
  if (!names.has(state.memoSel)) state.memoSel = [...names.keys()][0];
  setTop("스티커 메모", `진행 상태 ${dashIds.length}개`);
  $("#content").innerHTML = `
    <section class="page memos">
      <div class="card">
        <div class="memo-actions">
          <button class="btn-primary" id="m-new">+ 새 고객 메모</button>
          <button class="btn" id="m-kanban">진행 보드 열기</button>
          <button class="btn" id="m-front">열린 메모 모두 앞으로</button>
          <input id="m-q" type="search" class="memo-q" placeholder="스티커 메모 검색 (이름, 전화, 메모 내용)" aria-label="스티커 메모 검색" autocomplete="off" value="${esc(state.memoQ)}" />
          <div class="grow"></div>
          <button class="memo-help" id="m-help" aria-expanded="false" aria-controls="m-help-text">메모 쓰는 법</button>
        </div>
        <ul class="memo-tips" id="m-help-text" hidden>
          <li><b>첫 줄</b> 태그] 이름 (소유자) 생년월일 단독소유 (접수자) 순서로 쓰면 고객 목록·대시보드에 자동으로 정리됩니다.</li>
          <li><b>체크</b> □ 줄을 두 번 누르면 ▣ 로 바뀝니다.</li>
          <li><b>진행 보드</b> 고객 줄을 한 번 누르면 내용, 두 번 누르면 그 자리에 스티커가 펼쳐집니다. 줄·칸은 끌어서 순서를 바꿉니다.</li>
        </ul>
      </div>
      <div class="memo-split">
        <div class="card flush">
          <table class="t memo-t" id="m-status">
            <thead><tr><th class="ord">순서</th><th>진행 상태</th><th class="num">메모</th></tr></thead>
            <tbody>${[...names]
              .map(([k, name], n, arr) => {
                const b = boards.find((x) => String(x.id) === k);
                const i = b ? dashIds.indexOf(b.id) : -1;
                const hint = i < 0 ? "" : i === 0 ? "새 고객 기본" : i === dashIds.length - 1 ? "월 정산" : "";
                // 묶음 제목: 진행 상태와 관계없는 목록 / 칸이 아닌 것(상태 없음·일반 메모)
                const prev = boards.find((x) => String(x.id) === arr[n - 1]?.[0]);
                const head = b && i < 0 && prev?.on_dash !== 0 ? "" : b || !prev ? null : "그 밖";
                return `${head === null ? "" : `<tr class="memo-group"><td colspan="3">${head || "목록 <span>진행 상태와 관계없음</span>"}</td></tr>`}<tr data-msel="${k}"${i >= 0 ? ` data-dashrow="${k}"` : ""}>
              <td class="ord">${i >= 0 ? `<b>${i + 1}</b><span class="grip" title="줄을 잡고 위아래로 끌어 순서 바꾸기">⠿</span>` : ""}</td>
              <td><button class="memo-pick">${b ? `<span class="swatch-dot" style="background:${colorOf(b.color).bar}"></span>` : ""}${esc(name)}</button>${hint ? ` <span class="muted small">${hint}</span>` : ""}</td>
              <td class="num">${rowsOf(k).length}</td>
            </tr>`;
              })
              .join("")}</tbody>
          </table>
          <div class="memo-add">
            <div id="m-adds"><button class="memo-help" data-madd="1">+ 진행 상태 추가</button><button class="memo-help" data-madd="0">+ 목록 추가</button></div>
            <form id="m-add-form" hidden>
              <input id="m-board-name" />
              <button class="btn">추가</button>
              <button type="button" class="btn" id="m-add-cancel">취소</button>
            </form>
          </div>
          <details class="more"><summary>자세히</summary><p><b>진행 상태</b>는 대시보드에 보이는 단계입니다. 순서 1 = 새 고객 기본, 맨 끝 = 기표 완료(월 정산 기준). 스티커를 칸에 넣으면 그 고객 상태가 칸 이름으로 바뀝니다. 줄을 끌어 순서를 바꿉니다. <b>목록</b>은 참고사항처럼 진행 상태와 관계없는 칸이라, 넣어도 고객 상태가 바뀌지 않습니다. 줄을 우클릭하면 색·이름을 바꾸거나, 진행 상태와 목록을 서로 바꾸거나, 삭제할 수 있습니다. <b>상태 없음</b>은 칸에 넣은 적 없는 고객, <b>일반 메모</b>는 고객이 아닌 메모입니다. 메모가 여러 개인 고객은 한 줄로 셉니다.</p></details>
        </div>
        <div class="card flush" id="m-list"></div>
      </div>
      <div class="card flush" id="trash">
        <div class="card-head" style="padding:12px 14px 0"><h2>휴지통</h2><span class="muted small">지운 메모·고객은 ${TRASH_DAYS}일 동안 보관된 뒤 자동으로 완전히 지워집니다</span></div>
        <table class="t">
          <tbody>${
            trash.length
              ? trash
                  .map(
                    (t) => `<tr>
              <td style="width:70px"><span class="muted small">${t.kind === "note" ? "메모" : "고객"}</span></td>
              <td>${esc(t.label)}</td>
              <td class="muted small" style="width:20%">${esc(t.deleted_at.slice(0, 16))} 지움</td>
              <td style="width:200px;text-align:right"><button class="mini" data-restore="${t.id}">되살리기</button> <button class="mini" data-purge="${t.id}">완전히 지우기</button></td>
            </tr>`,
                  )
                  .join("")
              : `<tr><td class="empty">비어 있습니다</td></tr>`
          }</tbody>
        </table>
      </div>
    </section>`;
  const sortedN = await lastSortCount();
  // 오른쪽: 고른 진행 상태의 메모
  // 메모가 지금 어느 줄(칸·상태 없음·일반 메모)에 들어 있는지: 고객 메모는 고객 단위
  const custKey = new Map<number, string>();
  const noteKey = new Map<number, string>();
  for (const [k, list] of groups) for (const { note } of list) note.customer_id != null ? custKey.set(note.customer_id, k) : noteKey.set(note.id, k);
  const keyOf = (n: { id: number; customer_id: number | null }) =>
    (n.customer_id != null ? custKey.get(n.customer_id) : undefined) ?? noteKey.get(n.id) ?? "etc";
  /** 오른쪽 메모 줄: Ctrl+클릭·Shift+클릭으로 여러 개 고르고, 우클릭 메뉴로 띄우기·칸 옮기기·칸에서 빼기·삭제 (12-24 숨형) */
  const bindMemoMenu = (box: HTMLElement) => {
    const rows = $$<HTMLElement>("[data-row-note]", box);
    let anchor = -1;
    rows.forEach((tr, i) =>
      tr.addEventListener("click", (e) => {
        if (!(e.ctrlKey || e.shiftKey || e.metaKey) || (e.target as HTMLElement).closest("button, select")) return;
        e.preventDefault();
        getSelection()?.removeAllRanges();
        if (e.shiftKey && anchor >= 0) {
          const [a, b] = anchor < i ? [anchor, i] : [i, anchor];
          rows.forEach((x, j) => x.classList.toggle("picked", j >= a && j <= b));
        } else {
          tr.classList.toggle("picked");
          anchor = i;
        }
      }),
    );
    rows.forEach((tr) =>
      tr.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        if (!tr.classList.contains("picked")) {
          rows.forEach((x) => x.classList.remove("picked"));
          tr.classList.add("picked");
        }
        const ids = rows.filter((x) => x.classList.contains("picked")).map((x) => Number(x.dataset.rowNote));
        const many = ids.length > 1;
        const n = many ? ` (${ids.length}개)` : "";
        const after = async (msg: string) => {
          notifyChanged("all");
          toast(msg);
          const top = $("#m-list .memo-scroll")?.scrollTop ?? 0;
          await renderMemos();
          const sc = $("#m-list .memo-scroll");
          if (sc) sc.scrollTop = top;
        };
        rowMenu(e, [
          { label: `띄우기${n}`, run: () => Promise.all(ids.map((id) => openNoteWindow(id))) },
          "-",
          ...boards.map((b) => ({
            label: `→ ${b.title}${b.on_dash === 0 ? " (목록)" : ""}(으)로 옮기기${n}`,
            run: async () => {
              for (const id of ids) await moveNoteTo(id, b.id);
              await after(`${ids.length}개를 ${b.title}(으)로 옮겼습니다`);
            },
          })),
          {
            label: `칸에서 빼기${n}`,
            run: async () => {
              for (const id of ids) await moveNote(id, null);
              await after(`${ids.length}개를 칸에서 뺐습니다`);
            },
          },
          "-",
          {
            label: `삭제 (휴지통)${n}`,
            danger: true,
            run: async () => {
              const how = await askDeleteNotes(ids);
              if (!how) return;
              const gone = await deleteNotes(ids, how === "both");
              for (const id of ids) notifyChanged("note-deleted", id);
              await after(`${ids.length}개를 휴지통으로 옮겼습니다${gone.length ? ` (고객 ${gone.length}명 포함)` : ""} (아래 휴지통에서 되살리기)`);
            },
          },
        ]);
      }),
    );
  };
  /** 검색 결과: 모든 메모 중 검색어가 든 것. 줄마다 지금 칸을 보여 주고 바로 옮김 (12-24 숨형: 배정 정리) */
  const drawSearch = async () => {
    const q = state.memoQ.trim();
    const found = await searchNotes(q);
    if (state.memoQ.trim() !== q) return; // 그새 검색어가 바뀜
    $$<HTMLElement>("[data-msel]").forEach((tr) => {
      tr.classList.remove("sel");
      $(".memo-pick", tr).setAttribute("aria-pressed", "false");
    });
    const opts = (k: string) =>
      `${boards.some((b) => String(b.id) === k) ? "" : `<option value="" selected disabled>${esc(names.get(k) ?? "")}</option>`}${boards
        .map((b) => `<option value="${b.id}"${String(b.id) === k ? " selected" : ""}>${esc(b.title)}${b.on_dash === 0 ? " (목록)" : ""}</option>`)
        .join("")}`;
    // 첫 줄에 검색어가 없으면 검색어가 든 줄을 옆에 보여 줌
    const hitLine = (body: string) => {
      const lines = body.split("\n");
      if (noteMatches(lines[0], q)) return "";
      return lines.slice(1).find((l) => q.split(/\s+/).some((w) => w && noteMatches(l, w))) ?? "";
    };
    const box = $("#m-list");
    box.innerHTML = `
      <div class="memo-head"><h2>검색: ${esc(q)}</h2><span class="muted small">${found.length}개 · 오른쪽 칸을 바꾸면 바로 옮겨집니다</span><span class="grow"></span><button class="mini" id="m-q-clear">검색 지우기</button></div>
      <div class="memo-scroll"><table class="t memo-t memo-found"><tbody>${
        found.length
          ? found
              .map((n) => {
                const k = keyOf(n);
                const hit = hitLine(n.body);
                return `<tr class="memo-open" data-row-note="${n.id}">
              <td class="line" title="${esc(firstLine(n.body))}">${esc(firstLine(n.body)) || `<span class="muted">(빈 메모)</span>`}${hit ? ` <span class="muted small">… ${esc(hit.trim())}</span>` : ""}</td>
              <td class="where"><select class="memo-move" data-move-note="${n.id}" aria-label="이 메모를 넣을 칸">${opts(k)}</select></td>
              <td class="when muted small">${esc(n.updated_at.slice(0, 16))}</td>
              <td class="act"><button class="mini" data-open-note="${n.id}">띄우기</button></td>
            </tr>`;
              })
              .join("")
          : `<tr><td class="empty">"${esc(q)}"이(가) 든 메모가 없습니다</td></tr>`
      }</tbody></table></div>`;
    $("#m-q-clear").addEventListener("click", () => {
      state.memoQ = "";
      $<HTMLInputElement>("#m-q").value = "";
      drawMemos();
    });
    $$<HTMLButtonElement>("[data-open-note]", box).forEach((b) =>
      b.addEventListener("click", () => openNoteWindow(Number(b.dataset.openNote))),
    );
    $$<HTMLElement>("[data-row-note]", box).forEach((tr) =>
      tr.addEventListener("click", (e) => {
        if (e.ctrlKey || e.shiftKey || e.metaKey) return; // 여러 개 고르기
        if ((e.target as HTMLElement).closest("button, select") || String(getSelection())) return;
        void openNoteWindow(Number(tr.dataset.rowNote));
      }),
    );
    bindMemoMenu(box);
    $$<HTMLSelectElement>("[data-move-note]", box).forEach((sel) =>
      sel.addEventListener("change", async () => {
        const id = Number(sel.dataset.moveNote);
        const b = boards.find((x) => String(x.id) === sel.value);
        if (!b) return;
        try {
          await moveNoteTo(id, b.id);
          notifyChanged("all");
          toast(`${b.title}(으)로 옮겼습니다`);
        } catch (err) {
          toast("옮기지 못했습니다: " + String(err), true);
        }
        // 왼쪽 개수도 맞게 다시 그림. 검색어와 스크롤은 그대로
        const top = $("#m-list .memo-scroll")?.scrollTop ?? 0;
        await renderMemos();
        const sc = $("#m-list .memo-scroll");
        if (sc) sc.scrollTop = top;
      }),
    );
  };
  const drawMemos = () => {
    if (state.memoQ.trim()) return void drawSearch();
    const rows = rowsOf(state.memoSel);
    const picked = boards.find((b) => String(b.id) === state.memoSel);
    $$<HTMLElement>("[data-msel]").forEach((tr) => {
      const on = tr.dataset.msel === state.memoSel;
      tr.classList.toggle("sel", on);
      $(".memo-pick", tr).setAttribute("aria-pressed", String(on));
    });
    const box = $("#m-list");
    box.innerHTML = `
      <div class="memo-head"><h2>${esc(names.get(state.memoSel)!)}</h2><span class="muted small">${rows.length}개</span>${state.memoSel === "none" ? `<span class="grow"></span>${sortedN ? `<button class="mini" id="m-unsort" title="바로 전 자동 정리를 되돌립니다">정리 되돌리기</button>` : ""}<button class="mini" id="m-sort"${rows.length ? "" : " disabled"}>자동 정리</button>` : ""}${picked ? `<span class="grow"></span><button class="mini" id="m-pop" title="이 목록만 따로 창으로 띄움 (진행 보드에서 떼어 낸 칸과 같음)">목록 띄우기</button><button class="mini" id="m-turn">${picked.on_dash !== 0 ? "진행 상태와 관계없는 목록으로" : "진행 상태로"} 바꾸기</button><button class="mini" id="m-del">삭제</button>` : ""}</div>
      <div class="memo-sort" id="m-sort-box" hidden></div>
      <div class="memo-sort" id="m-del-box" hidden></div>
      <div class="memo-scroll"><table class="t memo-t"><tbody>${
        rows.length
          ? rows
              .map(
                ({ note: n, count }) => `<tr class="memo-open" data-row-note="${n.id}">
              <td class="line" title="${esc(firstLine(n.body))}">${esc(firstLine(n.body)) || `<span class="muted">(빈 메모)</span>`}</td>
              <td class="act">${count > 1 ? `<button class="mini" data-cust="${n.customer_id}" title="고객 화면에서 메모 모두 보기">메모 ${count}개</button>` : ""}</td>
              <td class="when muted small">${esc(n.updated_at.slice(0, 16))}</td>
              <td class="act"><button class="mini" data-open-note="${n.id}">띄우기</button></td>
            </tr>`,
              )
              .join("")
          : `<tr><td class="empty">메모가 없습니다</td></tr>`
      }</tbody></table></div>`;
    $$<HTMLButtonElement>("[data-open-note]", box).forEach((b) =>
      b.addEventListener("click", () => openNoteWindow(Number(b.dataset.openNote))),
    );
    // 제목(줄) 아무 데나 눌러도 메모가 뜸 (12-24 숨형)
    $$<HTMLElement>("[data-row-note]", box).forEach((tr) =>
      tr.addEventListener("click", (e) => {
        if (e.ctrlKey || e.shiftKey || e.metaKey) return; // 여러 개 고르기
        if ((e.target as HTMLElement).closest("button") || String(getSelection())) return; // 글자를 끌어 고르는 중이면 열지 않음
        void openNoteWindow(Number(tr.dataset.rowNote));
      }),
    );
    $$<HTMLButtonElement>("[data-cust]", box).forEach((b) =>
      b.addEventListener("click", () => go({ kind: "detail", id: Number(b.dataset.cust) })),
    );
    bindMemoMenu(box);
    if (state.memoSel === "none") bindSort();
    if (picked) bindBoard(picked, rows.length);
  };
  // 표 줄 우클릭: 색, 이름 바꾸기, 진행 상태 ↔ 목록, 삭제 (12-24 숨형)
  $$<HTMLElement>("#m-status [data-msel]").forEach((tr) =>
    tr.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const b = boards.find((x) => String(x.id) === tr.dataset.msel);
      if (!b) return; // 상태 없음·일반 메모는 바꿀 것이 없음
      tr.querySelector<HTMLButtonElement>(".memo-pick")!.click(); // 어느 줄의 메뉴인지 보이고, 삭제 안내도 그 줄 것으로
      rowMenu(
        e,
        [
          { label: "이름 바꾸기", run: () => renameRow(tr, b) },
          { label: "이 목록 따로 띄우기", run: () => popList(b) },
          { label: b.on_dash !== 0 ? "진행 상태와 관계없는 목록으로" : "진행 상태로 바꾸기", run: () => $("#m-turn").click() },
          "-",
          { label: "삭제 (메모는 남음)", danger: true, run: () => $("#m-del").click() },
        ],
        {
          now: b.color,
          pick: async (k) => {
            await updateBoard(b.id, { color: k });
            notifyChanged("board", b.id);
            await renderMemos();
          },
        },
      );
    }),
  );
  // 이름을 두 번 누르면 바로 이름 고치기 (12-28 숨형: 우클릭 말고도)
  $$<HTMLElement>("#m-status [data-msel]").forEach((tr) => {
    const b = boards.find((x) => String(x.id) === tr.dataset.msel);
    const btn = tr.querySelector<HTMLButtonElement>(".memo-pick");
    if (!b || !btn) return;
    btn.title = "두 번 누르면 이름 고치기 · 우클릭하면 메뉴";
    btn.addEventListener("dblclick", (e) => {
      e.preventDefault();
      renameRow(tr, b);
    });
  });
  /** 목록 하나를 따로 창으로 띄움 (12-24 숨형). 보드에서 떼어 낸 칸과 같은 창, 이미 떼어 냈으면 그 창을 앞으로 */
  const popList = async (b: Board) => {
    if (!b.detached) {
      const x = Math.round(window.screenX + 80); // 관리 창 옆(옛 자리는 화면 밖일 수 있음)
      const y = Math.round(window.screenY + 80);
      await updateBoard(b.id, { detached: 1, x, y, w: Math.max(220, b.w || 0), h: Math.max(300, b.h || 0) });
      notifyChanged("all"); // 진행 보드에서는 이 칸이 빠짐
    }
    await openColWindow(b.id);
  };
  /** 이름을 그 자리에서 고침. Enter·다른 곳 누르기 = 저장, ESC = 그대로 */
  const renameRow = (tr: HTMLElement, b: Board) => {
    const inp = document.createElement("input");
    inp.className = "memo-name";
    inp.value = inp.defaultValue = b.title;
    inp.setAttribute("aria-label", "이름");
    tr.querySelector(".memo-pick")!.replaceWith(inp);
    inp.focus();
    inp.select();
    let over = false;
    const finish = async (save: boolean) => {
      if (over) return;
      over = true;
      const v = inp.value.trim();
      if (save && v && v !== b.title) {
        if (boards.some((x) => x.id !== b.id && x.title.trim() === v)) toast(`"${v}"은(는) 이미 있습니다`, true);
        else {
          await updateBoard(b.id, { title: v });
          notifyChanged("all");
        }
      }
      await renderMemos();
    };
    inp.addEventListener("click", (e) => e.stopPropagation());
    inp.addEventListener("blur", () => void finish(true));
    inp.addEventListener("keydown", (e) => {
      if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
      e.preventDefault();
      e.stopPropagation();
      void finish(e.key === "Enter");
    });
  };
  // 고른 칸: 진행 상태 ↔ 목록 바꾸기, 삭제 (12-24 숨형)
  const bindBoard = (b: Board, count: number) => {
    const at = dashIds.indexOf(b.id);
    const isLast = at >= 0 && at === dashIds.length - 1;
    const run = async (fn: () => Promise<void>, done: string) => {
      try {
        await fn();
        toast(done);
      } catch (err) {
        toast("바꾸지 못했습니다: " + String(err), true);
      }
      notifyChanged("all");
      await renderMemos();
    };
    $("#m-pop").addEventListener("click", () => void popList(b));
    $("#m-turn").addEventListener("click", async () => {
      const why = await whyKeepStatus(b.id);
      if (why) return toast(why, true);
      void run(() => updateBoard(b.id, { on_dash: at < 0 ? 1 : 0 }), at < 0 ? `"${b.title}"을(를) 진행 상태로 바꿨습니다` : `"${b.title}"을(를) 진행 상태와 관계없는 목록으로 바꿨습니다`);
    });
    $("#m-del").addEventListener("click", async () => {
      const why = await whyKeepStatus(b.id);
      if (why) return toast(why, true);
      const nameAt = (i: number) => esc(names.get(String(dashIds[i])) ?? "");
      const box = $("#m-del-box");
      box.hidden = false;
      box.innerHTML =
        `<ul><li><b>"${esc(b.title)}"</b> ${at < 0 ? "목록을" : "진행 상태를"} 삭제할까요? 진행 보드에서도 사라집니다.</li>` +
        (count ? `<li>안의 메모 ${count}개는 지워지지 않고 <b>상태 없음</b>(고객이 아니면 일반 메모)으로 갑니다. 고객 목록의 상태 글자는 그대로 남습니다. 삭제하기 전에 자동으로 백업합니다.</li>` : "") +
        (isLast ? `<li>월 정산 기준은 <b>${nameAt(at - 1)}</b>(으)로 바뀝니다.</li>` : at === 0 ? `<li>새 고객은 <b>${nameAt(1)}</b>(으)로 시작합니다.</li>` : "") +
        `</ul><button class="btn-primary small" id="m-del-go">삭제</button><button class="mini" id="m-del-no">취소</button>`;
      $("#m-del-no").addEventListener("click", () => (box.hidden = true));
      const go = $<HTMLButtonElement>("#m-del-go");
      go.addEventListener("click", () => {
        go.disabled = true;
        void run(async () => {
          if (count) await runBackup();
          await deleteBoard(b.id);
        }, `"${b.title}"을(를) 삭제했습니다`);
      });
    });
  };
  // 상태 없음 고객을 메모 글로 나눔: 먼저 몇 명이 어디로 가는지 보여 주고, 누르면 정리
  const bindSort = () => {
    const box = $("#m-sort-box");
    $("#m-sort").addEventListener("click", async () => {
      const p: SortPlan = await planSort();
      const n = p.done.length + p.sign.length + p.ended.length + p.idle.length;
      box.hidden = false;
      box.innerHTML =
        `<ul>${p.done.length ? `<li><b>${esc(statuses()[statuses().length - 1])}</b> 기표한 건 ${p.done.length}명</li>` : ""}` +
        (p.sign.length ? `<li><b>${esc(p.signName)}</b> 자서까지만 적은 건 ${p.sign.length}명</li>` : "") +
        (p.stopName
          ? `<li><b>${esc(p.stopName)}</b> 부결·취소·불가 ${p.ended.length}명, 석 달 넘게 멈춘 건 ${p.idle.length}명</li>`
          : `<li>끝난 건을 넣을 칸이 없습니다. '+ 목록 추가'로 이름에 '보류'나 '취소'가 든 목록을 만들면 그 목록으로 정리합니다.</li>`) +
        `<li><b>상태 없음</b> 최근 석 달 안에 움직인 건 ${p.left}명은 그대로 둡니다</li></ul>` +
        `<button class="btn-primary small" id="m-sort-go"${n ? "" : " disabled"}>${n}명 정리하기</button><button class="mini" id="m-sort-no">닫기</button>`;
      $("#m-sort-no").addEventListener("click", () => (box.hidden = true));
      const run = $<HTMLButtonElement>("#m-sort-go");
      run.addEventListener("click", async () => {
        run.disabled = true;
        try {
          await runBackup();
          toast(`${await applySort(p)}명을 정리했습니다`);
        } catch (err) {
          toast("정리하지 못했습니다: " + String(err), true);
        }
        notifyChanged("all");
        await renderMemos();
      });
    });
    document.getElementById("m-unsort")?.addEventListener("click", async () => {
      toast(`${await undoSort()}명을 상태 없음으로 되돌렸습니다`);
      notifyChanged("all");
      await renderMemos();
    });
  };
  drawMemos();
  const mq = $<HTMLInputElement>("#m-q");
  let mqT: number | undefined;
  mq.addEventListener("input", () => {
    clearTimeout(mqT);
    mqT = window.setTimeout(() => {
      state.memoQ = mq.value;
      drawMemos();
    }, 150);
  });
  mq.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !mq.value) return;
    e.stopPropagation(); // 목록으로 가는 Esc 단축키 대신 검색만 지움
    mq.value = state.memoQ = "";
    drawMemos();
  });
  $$<HTMLElement>("[data-msel]").forEach((tr) =>
    tr.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("input")) return;
      state.memoSel = tr.dataset.msel!;
      // 왼쪽 줄을 고르면 검색은 끝냄
      state.memoQ = "";
      $<HTMLInputElement>("#m-q").value = "";
      drawMemos();
    }),
  );
  // 대시보드 진행 칸 순서: 줄을 끌어서 바꿈 (위 = 대시보드 왼쪽)
  dragRows($$<HTMLElement>("tr[data-dashrow]"), (tr) => tr.dataset.dashrow!, async (keys) => {
    const ids = keys.map(Number);
    await setSetting("dash_order", JSON.stringify([...ids, ...boards.filter((b) => b.on_dash === 0).map((b) => b.id)]));
    await syncStatuses();
    notifyChanged("all");
    renderMemos();
  });
  $$<HTMLButtonElement>("[data-restore]").forEach((b) =>
    b.addEventListener("click", async () => {
      const r = await restore(Number(b.dataset.restore));
      if (r?.kind === "note") await syncNote(r.id);
      notifyChanged("all");
      toast(r?.kind === "note" ? "메모를 되살렸습니다 (원래 목록으로)" : "고객을 되살렸습니다");
      await renderMemos();
    }),
  );
  $$<HTMLButtonElement>("[data-purge]").forEach((b) =>
    b.addEventListener("click", async () => {
      // 두 번 눌러야 지움 (실수 방지)
      if (b.dataset.armed !== "1") {
        b.dataset.armed = "1";
        b.textContent = "한 번 더 누르면 지움";
        setTimeout(() => {
          b.dataset.armed = "";
          b.textContent = "완전히 지우기";
        }, 3000);
        return;
      }
      await deleteForever(Number(b.dataset.purge));
      await renderMemos();
    }),
  );
  $("#m-new").addEventListener("click", newStickyNote);
  const addBoard = async () => {
    const name = $<HTMLInputElement>("#m-board-name").value.trim();
    if (!name) {
      toast("이름을 먼저 쓰세요", true);
      $<HTMLInputElement>("#m-board-name").focus();
      return;
    }
    if (boards.some((b) => b.title.trim() === name)) return toast(`"${name}"은(는) 이미 있습니다`, true);
    state.memoSel = String(await createBoard(name, "yellow", undefined, undefined, addKind));
    notifyChanged("all");
    await openKanbanWindow();
    await renderMemos();
  };
  // 진행 상태·목록 추가: 누르면 그 자리에 이름 칸이 열림
  let addKind = 1; // 1 = 진행 상태, 0 = 진행 상태와 관계없는 목록
  const showAdd = (on: boolean) => {
    const inp = $<HTMLInputElement>("#m-board-name");
    $("#m-adds").hidden = on;
    $("#m-add-form").hidden = !on;
    inp.placeholder = addKind ? "진행 상태 이름" : "목록 이름";
    inp.setAttribute("aria-label", inp.placeholder);
    if (on) inp.focus();
    else inp.value = "";
  };
  $$<HTMLButtonElement>("[data-madd]").forEach((b) =>
    b.addEventListener("click", () => {
      addKind = Number(b.dataset.madd);
      showAdd(true);
    }),
  );
  $("#m-add-cancel").addEventListener("click", () => showAdd(false));
  $("#m-add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    void addBoard();
  });
  $("#m-board-name").addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Escape") showAdd(false);
  });
  $("#m-help").addEventListener("click", () => {
    const tips = $("#m-help-text");
    tips.hidden = !tips.hidden;
    $("#m-help").setAttribute("aria-expanded", String(!tips.hidden));
  });
  $("#m-front").addEventListener("click", async () => {
    const n = await showAllStickies();
    toast(n ? `메모 ${n}개를 앞으로 가져왔습니다` : "열린 메모가 없습니다");
  });
  $("#m-kanban").addEventListener("click", () => openKanbanWindow());
}

/** 프로그램을 켤 때: 지난번에 띄워 둔 목록·메모를 같은 자리에 다시 띄움 */
async function restoreStickies() {
  await seedNotesOnce(await allCustomers());
  // 목록들은 따로 띄우지 않고 '진행 보드' 한 창에 칸으로 (닫아 두었으면 열지 않음)
  if ((await getSetting("kanban_open")) !== "0") await openKanbanWindow();
  for (const n of await openNotes()) await openNoteWindow(n.id);
}


/* ================= 고객 상세 ================= */
/* 왼쪽: 이 고객의 스티커 메모(원본 그대로, 여러 개면 나란히) / 오른쪽: 메모 밖 정보 */


function pickColor(anchor: HTMLElement, current: string, onPick: (k: string) => void) {
  document.querySelector(".s-pop")?.remove();
  const pop = document.createElement("div");
  pop.className = "s-pop";
  pop.innerHTML = Object.entries(COLORS)
    .map(([k, c]) => `<button class="swatch ${k === current ? "on" : ""}" data-k="${k}" title="${colorLabel(k)}" style="background:${c.bar}"></button>`)
    .join("");
  const r = anchor.getBoundingClientRect();
  pop.style.top = r.bottom + 2 + "px";
  pop.style.left = Math.max(4, r.left - 120) + "px";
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

/** 고객 화면 "메모에서 읽은 정보" 칸 [고객 정보 이름, 화면 이름]. 묶음 = 진행 / 차주 / 담보제공자 / 그 밖 (12-31 숨형) */
type AutoField = [keyof Customer, string];
const AUTO_DEAL: AutoField[] = [
  ["received_at", "접수일"],
  ["funded_at", "기표일"],
  ["lender", "진행 금융사"],
  ["deal_amt", "진행금액"],
  ["partner", "접수자"],
  ["wrapper", "소개자"],
];
/** 연락처 / 통신사, NICE / KCB는 한 줄에 */
const AUTO_PEOPLE: AutoField[][][] = [
  [[["name", "차주"]], [["rrn", "주민번호"]], [["phone", "연락처"], ["carrier", "통신사"]], [["nice", "NICE"], ["kcb", "KCB"]]],
  [[["provider", "담보제공자"]], [["provider_rrn", "주민번호"]], [["provider_phone", "연락처"], ["provider_carrier", "통신사"]], [["provider_nice", "NICE"], ["provider_kcb", "KCB"]]],
];
const AUTO_REST: AutoField[] = [
  ["addr_jibun", "지번 주소"],
  ["addr_road", "도로명"],
  ["kb_price", "KB시세"],
  ["area", "면적"],
  ["households", "세대수"],
  ["built_year", "연차"],
  ["existing_loans", "기존대출"],
];

async function renderDetail(id: number) {
  await loadAliases(); // 직접/중개 표시용 (설정의 직접 금융사)
  const c = await getCustomer(id);
  const content = $("#content");
  if (!c) {
    setTop("고객");
    content.innerHTML = `<p class="empty">고객을 찾을 수 없습니다.</p>`;
    return;
  }
  const [notes, font, fontSize] = await Promise.all([
    notesOfCustomer(id),
    getSetting("memo_font"),
    getSetting("memo_font_size"),
  ]);
  let allBoards = await listBoards();
  const boardOf = (n: (typeof notes)[number]) => allBoards.find((b) => b.id === n.board_id) ?? null;
  const recs = notes.map((n, i) => (i === 0 ? recognizedText(parseNote(n.body), c) : ""));
  const memoFont = `font-family:${font ? `'${font.replace(/'/g, "")}', ` : ""}'Malgun Gothic','맑은 고딕',sans-serif;font-size:${Number(fontSize) || 13}px`;
  const boardOptions = (n: (typeof notes)[number]) =>
    `<option value="">목록 없음</option>` +
    allBoards.map((b) => `<option value="${b.id}" ${b.id === n.board_id ? "selected" : ""}>${esc(b.title)}</option>`).join("");
  /** "메모에서 읽은 정보" 한 줄. 칸이 둘이면(연락처 / 통신사) 한 줄에 나란히 */
  const autoRow = (fields: AutoField[]) => {
    const cell = ([k, label]: AutoField) => {
      const input =
        k === "existing_loans"
          ? `<textarea id="au-${k}" class="in" data-auto="${k}" spellcheck="false"></textarea>`
          : `<input id="au-${k}" class="in" data-auto="${k}" aria-label="${label}" ${k === "received_at" || k === "funded_at" ? 'type="date" max="2099-12-31"' : 'autocomplete="off" spellcheck="false"'} />`;
      const tail = k === "lender" ? `<span id="deal-tags">${dealTags()}</span>` : k === "deal_amt" ? '<span class="muted">만원</span>' : "";
      return `${input}${tail}<button type="button" class="undo-auto" data-reset="${k}" title="직접 고친 값을 지우고 메모에 적힌 값으로" hidden>메모대로</button>`;
    };
    const [k] = fields[0];
    const dt = `<dt><label for="au-${k}">${fields.map((f) => f[1]).join(" / ")}</label></dt>`;
    if (fields.length === 1) return `${dt}<dd class="${k === "existing_loans" ? "tall" : ""}" data-au="${k}">${cell(fields[0])}</dd>`;
    return `${dt}<dd>${fields.map((f) => `<div class="part" data-au="${f[0]}">${cell(f)}</div>`).join('<span class="muted">/</span>')}</dd>`;
  };
  const dealTags = () => dealTag(kindWithColor(c, notes[0]?.color)) + ownTag(c, notes[0]?.color);

  const stickyHtml = (n: (typeof notes)[number], i: number) => {
    const col = colorOf(n.color);
    const p = parseNote(n.body);
    const who = (p.name || c.name) + (p.tag ? ` · ${p.tag}` : "");
    const board = boardOf(n);
    const rec = i === 0 ? recs[0] : "같은 고객으로 묶임 (이름·전화번호 일치)";
    return `<section class="dsticky" data-note="${n.id}" style="--bar:${col.bar};--body:${col.body}" aria-label="${esc(who)} 스티커 메모">
      <div class="dbar"><b class="who">${esc(who)} <span data-nwhere>${board ? `(${esc(board.title)})` : ""}</span></b><span class="dt">${esc(n.created_at.slice(0, 16))}</span>
        <button data-nnew title="새 메모">＋</button><button data-nfolder title="고객 서류 폴더 열기 (없으면 만들기)">폴더</button><button data-ncolor title="메모 색 바꾸기">색</button><button data-nprev title="이 메모의 이전 내용 보기·되살리기">이전</button><button data-ndel title="이 메모 삭제">삭제</button></div>
      <textarea data-nbody spellcheck="false" style="${memoFont}">${esc(n.body)}</textarea>
      <div class="dfoot"><select data-nboard title="이 메모가 들어갈 목록" aria-label="목록">${boardOptions(n)}</select><span class="rec" title="${esc(rec)}">${esc(rec)}</span><button class="guide" data-nreview title="이 메모로 BNK 심사의뢰서 엑셀 만들기">심사의뢰서</button>
        <div class="dfoot-btns" data-nfbrow hidden><span class="fb-lbl">피드백</span>${FEEDBACKS.map((f) => `<button class="guide" data-nfb="${f.key}" hidden>${f.label}</button>`).join("")}</div></div>
    </section>`;
  };

  setTop(
    "",
    "",
    `<button class="b" id="back" title="${VIEW_NAMES[backView.kind]}(으)로 돌아가기">← ${VIEW_NAMES[backView.kind]}</button>
    <h1 id="title-name">${esc(c.name) || "(이름 없음)"}</h1><span class="cnt">${customerNo(c.id)}</span>
    ${
      // 12-29 숨형: 진행 상태는 메모의 보드 칸으로 바꿈(메모 아래 목록 고르기). 위의 상태 고르기·내 메모 상태·보고 문구는 겹쳐서 뺌.
      // 메모가 없는 고객만 여기서 상태를 고름
      notes.length
        ? ""
        : `<select name="status" class="status-select" style="${statusColor(c.status)}" aria-label="진행 상태">${statusOptions(c.status)
            .map((s) => `<option ${s === c.status ? "selected" : ""}>${esc(s)}</option>`)
            .join("")}</select>`
    }
    <span id="saved" class="saved">저장됨</span>
    <div class="grow"></div>
    <button class="b p" id="open-note" title="이 고객의 스티커 메모를 바탕화면에 띄우기">메모 띄우기</button>
    <button class="b" id="folder" title="${esc(c.folder_path)}" ${notes.length ? "hidden" : ""}>서류 폴더</button>
    <button class="b" id="review" hidden>심사의뢰서</button>
    <button class="b${c.last_contact === today() ? " called" : ""}" id="called">${c.last_contact === today() ? "✓ " : ""}오늘 연락함</button>
    <button class="b" id="merge" title="같은 사람인데 고객이 둘로 따로 생겼을 때 하나로 합치기&#10;누르면 합칠 고객을 고르는 칸이 열립니다.&#10;고른 고객의 메모·이력이 이 고객으로 옮겨지고, 빈 칸은 그 고객 값으로 채우고 특이사항은 이어 붙입니다.&#10;고른 고객은 휴지통으로 갑니다(30일 안에 되살리기).">합치기</button>
    <button class="b danger" id="del" aria-label="고객 삭제">삭제</button>`,
  );

  content.innerHTML = `
    <div class="detail">
      ${
        notes.length
          ? notes.map(stickyHtml).join("")
          : `<section class="dsticky empty-sticky"><button class="b" id="make-note">+ 메모 만들기</button></section>`
      }
      <aside class="box outside">
        <div class="bh">메모 밖 정보</div>
        <dl class="kv">
          <dt>반응도</dt><dd><span class="pick-dots" id="reaction">${[1, 2, 3, 4, 5]
            .map((n) => `<button type="button" data-r="${n}" aria-label="반응도 ${n}">${n <= c.reaction ? "●" : "○"}</button>`)
            .join("")}</span><span class="muted" id="reaction-n">${c.reaction || ""}</span></dd>
          <dt>소통</dt><dd class="inline"><label><input type="checkbox" name="ch_sms" ${c.ch_sms ? "checked" : ""}/> 문자</label>
            <label><input type="checkbox" name="ch_kakao" ${c.ch_kakao ? "checked" : ""}/> 카톡</label></dd>
          <dt>서류 폴더</dt><dd id="folder-path" title="${esc(c.folder_path)}">${esc(c.folder_path || "아직 없음")}</dd>
        </dl>
        <div class="remark"><label for="remark" class="muted">특이사항</label>
          <textarea id="remark" name="remark" spellcheck="false">${esc(c.remark)}</textarea></div>
      </aside>
      <aside class="box autoinfo">
        <div class="bh">메모에서 읽은 정보<span class="muted">직접 고친 칸은 메모가 바뀌어도 그대로 둡니다</span></div>
        <dl class="kv">${AUTO_DEAL.map((f) => autoRow([f])).join("")}</dl>
        <div class="people">${AUTO_PEOPLE.map((rows) => `<dl class="kv">${rows.map(autoRow).join("")}</dl>`).join("")}</div>
        <dl class="kv">${AUTO_REST.map((f) => autoRow([f])).join("")}</dl>
      </aside>
    </div>`;

  /* --- 고객 정보 자동 저장 (메모 밖 정보·상태) --- */
  const saved = $("#saved");
  const pending: Partial<Customer> = {};
  let timer: number | undefined;
  const flushCustomer = async () => {
    clearTimeout(timer);
    const patch = { ...pending };
    for (const k of Object.keys(pending)) delete (pending as Record<string, unknown>)[k];
    if (!Object.keys(patch).length) return;
    try {
      await updateCustomer(c.id, patch);
      Object.assign(c, patch);
      saved.textContent = "저장됨";
      saved.classList.remove("busy");
    } catch (e) {
      toast("저장하지 못했습니다: " + e, true);
    }
  };
  const queue = (patch: Partial<Customer>) => {
    Object.assign(pending, patch);
    saved.textContent = "저장 중…";
    saved.classList.add("busy");
    clearTimeout(timer);
    timer = window.setTimeout(flushCustomer, 500);
  };

  const fields = [...$$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name]", $("#top-slot")), ...$$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name]", content)];
  fields.forEach((el) => {
    const isToggle = el.tagName === "SELECT" || (el as HTMLInputElement).type === "checkbox";
    el.addEventListener(isToggle ? "change" : "input", () => {
      const key = el.name as keyof Customer;
      const val = (el as HTMLInputElement).type === "checkbox" ? ((el as HTMLInputElement).checked ? 1 : 0) : el.value;
      const patch = { [key]: val } as Partial<Customer>;
      if (key === "status" || key === "sub_status" || key === "report_text") patch.changed_at = today();
      // 진행 상태 = 보드 칸: 위에서 상태를 바꾸면 가장 새 메모를 그 칸으로 옮김
      const to = key === "status" ? allBoards.find((b) => b.on_dash !== 0 && b.title.trim() === val) : undefined;
      if (to && notes[0] && notes[0].board_id !== to.id) {
        void moveTo(notes[0].id, to.id);
        return;
      }
      if (key === "status") patch.report_text = ""; // 상태가 바뀌면 전에 직접 고친 보고 문구는 지움
      queue(patch);
      if (key === "status") el.setAttribute("style", statusColor(String(val)));
    });
  });

  /* --- 메모에서 읽은 정보: 고친 칸은 표시해 두고, 메모를 다시 읽어도 그대로 둠 --- */
  /** 기표일·진행금액·담보제공자 정보는 고객 정보에 따로 저장된 값이 아니라 메모에서 계산한 값 */
  let memoBody = notes[0]?.body ?? ""; // 가장 새 메모 (refreshState가 새로 읽음)
  const autoVals = async (): Promise<Record<string, string>> => {
    const amt = customerAmount(c, await listQuotes(id), await loadAliases());
    const prov = providerInfo(memoBody, c.provider);
    return {
      ...(c as unknown as Record<string, string>),
      wrapper: c.wrapper || c.referrer,
      funded_at: fundedShown(c, fundedDates([c], await fundedRows())),
      deal_amt: amt ? amt.toLocaleString("ko-KR") : "",
      provider_rrn: c.provider_rrn || prov.rrn,
      provider_phone: c.provider_phone || prov.phone,
      provider_carrier: c.provider_carrier || prov.carrier,
      provider_nice: c.provider_nice || prov.nice,
      provider_kcb: c.provider_kcb || prov.kcb,
    };
  };
  const showAuto = async () => {
    const vals = await autoVals();
    const mine = manualKeys(c);
    $$<HTMLElement>("[data-au]", content).forEach((dd) => {
      const k = dd.dataset.au!;
      const el = $<HTMLInputElement | HTMLTextAreaElement>("[data-auto]", dd);
      if (document.activeElement !== el) el.value = vals[k] ?? "";
      if (el.tagName === "TEXTAREA") (el as HTMLTextAreaElement).rows = Math.min(6, Math.max(1, el.value.split("\n").length));
      else if (el.scrollWidth > el.clientWidth) el.title = el.value;
      dd.classList.toggle("mine", mine.has(k));
      $<HTMLButtonElement>("[data-reset]", dd).hidden = !mine.has(k) || !notes.length;
    });
    $("#deal-tags").innerHTML = dealTags();
  };
  $$<HTMLInputElement | HTMLTextAreaElement>("[data-auto]", content).forEach((el) => {
    const k = el.dataset.auto as keyof Customer;
    el.addEventListener("input", () => {
      const v = el.value.trim();
      // 날짜는 연도까지 다 친 뒤에만 저장 (치는 중에는 0002년 같은 값이 들어옴)
      if (el.type === "date" && v && !/^(19|20)\d\d-/.test(v)) return;
      const mine = manualKeys({ manual: pending.manual ?? c.manual });
      // 기표일·진행금액·담보제공자 정보를 비우면 메모에서 읽은 값으로
      if ((k === "funded_at" || k === "deal_amt" || k.startsWith("provider_")) && !v) mine.delete(k);
      else mine.add(k);
      const patch: Partial<Customer> = { [k]: k === "deal_amt" ? String(amountNum(v) || "") : v, manual: JSON.stringify([...mine]) };
      if (k === "deal_amt" && !patch.deal_amt) patch.manual = JSON.stringify([...mine].filter((x) => x !== k));
      if (k === "wrapper") patch.referrer = v;
      // 소개자를 따로 안 적은 고객은 접수자가 소개자
      if (k === "partner" && !mine.has("wrapper") && (c.wrapper || c.referrer) === c.partner) patch.wrapper = v;
      queue(patch);
    });
    // 비운 기표일·진행금액은 칸에서 나갈 때 메모 값으로 다시 채워 보임
    el.addEventListener("blur", async () => {
      await flushCustomer();
      if (aside.isConnected) await showAuto();
    });
    el.addEventListener("change", async () => {
      await flushCustomer();
      await refreshState();
      if (k === "lender" || k === "received_at") void askColor();
      notifyChanged("all");
    });
  });
  $$<HTMLButtonElement>("[data-reset]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      await flushCustomer();
      await resetManual(id, b.dataset.reset!);
      await refreshState();
      void askColor();
      notifyChanged("all");
      toast("메모에 적힌 값으로 되돌렸습니다");
    }),
  );

  void showAuto();

  /* --- 반응도: 같은 점을 다시 누르면 0 --- */
  $$<HTMLButtonElement>("#reaction [data-r]", content).forEach((b) =>
    b.addEventListener("click", () => {
      const n = Number(b.dataset.r);
      const val = n === c.reaction ? 0 : n;
      $$<HTMLButtonElement>("#reaction [data-r]", content).forEach((x) => (x.textContent = Number(x.dataset.r) <= val ? "●" : "○"));
      $("#reaction-n").textContent = val ? String(val) : "";
      c.reaction = val;
      queue({ reaction: val });
    }),
  );

  /* --- 스티커 메모: 여기서 고쳐도 바탕화면 스티커와 같은 메모 --- */
  const noteSavers = new Map<number, () => Promise<void>>();
  const dirtyNotes = new Set<number>();
  const aside = $(".outside", content);

  /** 저장된 값으로 상태 표시(위 줄·최종상태·메모 제목줄·메모 아래 목록)를 다시 맞춤. 고치는 중인 칸은 그대로 둠 */
  const refreshState = async () => {
    const [cur, bs, fresh] = await Promise.all([getCustomer(id), listBoards(), notesOfCustomer(id)]);
    if (!cur || !aside.isConnected) return;
    Object.assign(c, cur, pending);
    allBoards = bs;
    memoBody = fresh[0]?.body ?? "";
    for (const n of notes) {
      const f = fresh.find((x) => x.id === n.id);
      if (f) Object.assign(n, { board_id: f.board_id, color: f.color });
      const sec = content.querySelector<HTMLElement>(`.dsticky[data-note="${n.id}"]`);
      if (!sec) continue;
      const sel = $<HTMLSelectElement>("[data-nboard]", sec);
      const have = [...sel.options].map((o) => o.value + o.text).join("|");
      const want = ["목록 없음", ...allBoards.map((b) => b.id + b.title)].join("|");
      if (have !== want) sel.innerHTML = boardOptions(n);
      sel.value = String(boardOf(n)?.id ?? "");
      $("[data-nwhere]", sec).textContent = boardOf(n) ? `(${boardOf(n)!.title})` : "";
    }
    $("#title-name").textContent = c.name || "(이름 없음)";
    await showAuto();
    const st = document.querySelector<HTMLSelectElement>('#top-slot [name="status"]');
    if (st) {
      st.innerHTML = statusOptions(c.status).map((x) => `<option ${x === c.status ? "selected" : ""}>${esc(x)}</option>`).join("");
      st.setAttribute("style", statusColor(c.status));
    }
  };

  /** 메모를 다른 목록(보드 칸)으로 옮김 → 고객 진행 상태도 그 칸으로 */
  const moveTo = async (nid: number, boardId: number | null) => {
    try {
      await flushCustomer();
      await noteSavers.get(nid)?.();
      await moveNote(nid, boardId);
      await refreshState();
      notifyChanged("all");
      const b = allBoards.find((x) => x.id === boardId);
      toast(b ? `"${b.title}" 목록으로 옮겼습니다` : "목록에서 뺐습니다");
    } catch (e) {
      toast("옮기지 못했습니다: " + e, true);
    }
  };

  /** 메모 위에 띄우는 물음 막대 */
  const askBar = (sec: HTMLElement, cls: string, text: string, ok: string, no: string, onOk: () => void, onNo: () => void = () => {}) => {
    sec.querySelector("." + cls)?.remove();
    const bar = document.createElement("div");
    bar.className = `s-confirm ${cls}`;
    bar.innerHTML = `<div class="msg">${esc(text)}</div><div class="btns"><button class="ok">${esc(ok)}</button><button class="no">${esc(no)}</button></div>`;
    sec.appendChild(bar);
    $(".ok", bar).addEventListener("click", () => (bar.remove(), onOk()));
    $(".no", bar).addEventListener("click", () => (bar.remove(), onNo()));
  };

  const setColor = async (nid: number, k: string) => {
    await updateNote(nid, { color: k });
    const sec = content.querySelector<HTMLElement>(`.dsticky[data-note="${nid}"]`);
    sec?.style.setProperty("--bar", colorOf(k).bar);
    sec?.style.setProperty("--body", colorOf(k).body);
    await refreshState();
    notifyChanged("note", nid);
    await askColor();
  };

  /** 피드백 복사 문구 (스티커 메모와 같음, 12-29 숨형: 프로그램 안 스티커에도 똑같이) */
  const textsOf = async (sec: HTMLElement) => {
    const n = notes.find((x) => x.id === Number(sec.dataset.note));
    return n ? feedbackTexts($<HTMLTextAreaElement>("[data-nbody]", sec).value, n.color, n.created_at, await loadAliases(), await loadFeedbacks()) : null;
  };
  const showGuide = async (sec: HTMLElement) => {
    const [t, names] = await Promise.all([textsOf(sec), loadFeedbackNames()]);
    const btns = $$<HTMLButtonElement>("[data-nfb]", sec);
    for (const b of btns) {
      const v = t?.[b.dataset.nfb as FeedbackKey] ?? "";
      b.textContent = names[b.dataset.nfb as FeedbackKey];
      b.hidden = !v;
      b.title = v ? `누르면 복사:\n\n${v}` : ""; // 마우스를 올리면 복사될 문구
    }
    $("[data-nfbrow]", sec).hidden = btns.every((b) => b.hidden);
  };
  const showGuides = async () => {
    for (const sec of $$<HTMLElement>(".dsticky[data-note]", content)) await showGuide(sec);
  };

  /** 메모 색과 진행 금융사가 다르면 물어봄 (스티커 메모와 같음, 가장 새 메모만) */
  const askColor = async () => {
    void showGuides();
    const sec = notes[0] && content.querySelector<HTMLElement>(`.dsticky[data-note="${notes[0].id}"]`);
    if (!sec) return;
    const m = await colorMismatch(c, notes[0].color, await loadAliases());
    if (!m) return sec.querySelector(".s-color-ask")?.remove();
    const to = colorForKind(m.autoKind);
    askBar(
      sec,
      "s-color-ask",
      `${mismatchText(m)}\n어느 쪽이 맞나요?`,
      `${colorOf(to).name}(${m.autoKind})${m.autoKind === "중개" ? "로" : "으로"} 바꾸기`,
      `색 그대로 (${m.colorKind})`,
      () => void setColor(notes[0].id, to),
      () => void ackColor(c.id, m.color, m.lender),
    );
  };
  void askColor();

  $$<HTMLElement>(".dsticky[data-note]", content).forEach((sec, i) => {
    const nid = Number(sec.dataset.note);
    const ta = $<HTMLTextAreaElement>("[data-nbody]", sec);
    const foot = $(".dfoot .rec", sec);
    let t: number | undefined;
    const save = async () => {
      clearTimeout(t);
      if (!dirtyNotes.has(nid)) return;
      dirtyNotes.delete(nid);
      await flushCustomer(); // 방금 직접 고친 칸을 먼저 저장해야 메모 값으로 덮이지 않음
      await updateNote(nid, { body: ta.value }, true);
      const r = await syncNote(nid);
      if (i === 0) {
        foot.textContent = recognizedText(r.parsed, r.customer);
        await refreshState();
        void askColor();
      } else {
        foot.textContent = "같은 고객으로 묶임 (이름·전화번호 일치)";
        void showGuides();
      }
      foot.title = foot.textContent;
      notifyChanged("note", nid);
    };
    noteSavers.set(nid, save);
    // 일정 줄 글자 고치기 (메모에서 나갈 때·Ctrl+S): 새로 쓰거나 고친 줄만
    let fixedBody = ta.value;
    // 신용점수 → 등급, 등급·LTV → BNK 금리 (스티커 메모와 같음)
    let rateBody = ta.value;
    const fillRate = async () => {
      const before = ta.value;
      const r = await withBnkRate(before, rateBody, id).catch((e) => ({ body: null, error: String(e) }));
      if (ta.value !== before) return;
      if (r.error) foot.textContent = `등급·금리 못 넣음: ${r.error}`;
      else rateBody = r.body ?? before;
      if (r.body === null) return;
      setTextKeepCaret(ta, r.body);
      fixedBody = normalizeScheduleText(r.body, fixedBody);
      dirtyNotes.add(nid);
      await save();
    };
    const fixSchedule = () => {
      const nb = normalizeScheduleText(ta.value, fixedBody);
      if (nb !== ta.value) {
        setTextKeepCaret(ta, nb);
        dirtyNotes.add(nid);
      }
      fixedBody = nb;
    };
    (ta as HTMLTextAreaElement & { _resetFixed?: (b: string) => void })._resetFixed = (b) => (fixedBody = rateBody = b);
    ta.addEventListener("input", () => {
      dirtyNotes.add(nid);
      foot.textContent = "저장 중…";
      clearTimeout(t);
      t = window.setTimeout(save, 600);
    });
    // 도로명 주소 자동 넣기 (지번 주소만 있을 때, 승인키가 있으면)
    const fillRoad = async () => {
      const before = ta.value;
      const nb = await withRoadAddr(before);
      const err = roadAddrFailed();
      if (err) foot.textContent = `도로명 주소 못 넣음: ${err}`;
      if (!nb || ta.value !== before) return;
      setTextKeepCaret(ta, nb);
      fixedBody = normalizeScheduleText(nb, fixedBody);
      dirtyNotes.add(nid);
      await save();
    };
    ta.addEventListener("blur", () => {
      fixSchedule();
      save();
      void fillRate().then(fillRoad);
    });
    ta.addEventListener("dblclick", () => toggleMark(ta, "dblclick"));
    linkClicks(ta, (m) => toast(m, true));
    ta.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        toggleMark(ta, "ctrl-enter");
      } else if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        fixSchedule();
        save();
        void fillRate().then(fillRoad);
      } else if (e.ctrlKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        addBox(ta);
      } else if (e.key === "Escape") e.stopPropagation();
    });
    for (const b of $$<HTMLButtonElement>("[data-nfb]", sec)) {
      b.addEventListener("mouseenter", () => void showGuide(sec)); // 쓰는 중이면 문구가 바뀌었을 수 있음
      b.addEventListener("click", async () => {
        const v = (await textsOf(sec))?.[b.dataset.nfb as FeedbackKey];
        if (!v) return;
        await copyText(v);
        toast(`${b.textContent} 문구를 복사했습니다`);
      });
    }
    $("[data-nreview]", sec).addEventListener("click", () => $("#review").click());
    $("[data-nfolder]", sec).addEventListener("click", () => $("#folder").click());
    $("[data-ncolor]", sec).addEventListener("click", async (e) => {
      e.stopPropagation();
      const anchor = e.currentTarget as HTMLElement; // 기다린 뒤에는 currentTarget이 비므로 먼저 잡아 둠
      const n = await getNote(nid);
      pickColor(anchor, n?.color ?? "yellow", (k) => void setColor(nid, k));
    });
    $<HTMLSelectElement>("[data-nboard]", sec).addEventListener("change", (e) => {
      const v = (e.currentTarget as HTMLSelectElement).value;
      void moveTo(nid, v ? Number(v) : null);
    });
    $("[data-nnew]", sec).addEventListener("click", async () => {
      const n = await getNote(nid);
      const made = await createNote({ board_id: n?.board_id, color: n?.color });
      notifyChanged("all");
      await openNoteWindow(made);
    });
    $("[data-nprev]", sec).addEventListener("click", async () => {
      await save();
      await openPrev(sec, nid, ta.value, async (body) => {
        setTextKeepCaret(ta, body);
        fixedBody = rateBody = body; // 되살린 옛 날짜 줄은 고치지 않음
        dirtyNotes.add(nid);
        await save();
        toast("이전 내용으로 되살렸습니다");
      });
    });
    $("[data-ndel]", sec).addEventListener("click", async () => {
      const how = await askDeleteNotes([nid]);
      if (!how) return;
      clearTimeout(t);
      dirtyNotes.delete(nid);
      await flushCurrent?.(); // 지우기 전에 저장해야 휴지통에 마지막 내용이 남음
      const gone = await deleteNotes([nid], how === "both");
      notifyChanged("note-deleted", nid);
      notifyChanged("all");
      if (gone.length) toast(`${gone[0]} 메모와 고객 정보를 휴지통으로 옮겼습니다 (30일 안에 되살리기, 서류 폴더는 그대로)`);
      await redrawOrLeave();
    });
  });

  /** 메모를 지운 뒤: 고객도 함께 지워졌으면 보던 화면으로 돌아가고, 아니면 다시 그림 */
  const redrawOrLeave = async () => {
    const left = await getCustomer(id);
    if (!aside.isConnected || state.view.kind !== "detail" || state.view.id !== id) return;
    if (left) return renderDetail(id);
    flushCurrent = null;
    await go(backView);
  };

  // 바탕화면 스티커에서 같은 메모를 고치면 여기도 바꿈
  detailNoteChanged = async (kind, nid) => {
    if (kind === "board" || kind === "all") return refreshState();
    const sec = content.querySelector<HTMLElement>(`.dsticky[data-note="${nid}"]`);
    if (kind === "note-deleted" && sec) {
      clearTimeout(timer);
      dirtyNotes.delete(nid);
      await flushCurrent?.();
      await redrawOrLeave();
      return;
    }
    if (kind !== "note") return;
    if (!sec || dirtyNotes.has(nid)) return;
    const n = await getNote(nid);
    if (!n) return;
    sec.style.setProperty("--bar", colorOf(n.color).bar);
    sec.style.setProperty("--body", colorOf(n.color).body);
    const ta = $<HTMLTextAreaElement>("[data-nbody]", sec);
    if (ta.value !== n.body && document.activeElement !== ta) {
      ta.value = n.body;
      (ta as HTMLTextAreaElement & { _resetFixed?: (b: string) => void })._resetFixed?.(n.body);
    }
    await refreshState();
    void askColor();
  };

  flushCurrent = async () => {
    await flushCustomer();
    for (const f of noteSavers.values()) await f();
  };

  /* --- 버튼들 --- */
  $("#back").addEventListener("click", () => go(backView));

  // 누르는 즉시 화면에 표시하고 저장은 뒤에서 (12-31 숨형: 반응이 느림. 메모를 쓰다 누르면 메모 저장이 끝날 때까지 아무 반응이 없었음)
  $("#called").addEventListener("click", () => {
    const old = c.last_contact;
    const now = today();
    if (old === now) return toast("이미 오늘 연락함으로 표시했습니다");
    const show = () => {
      const b = document.querySelector<HTMLButtonElement>("#called");
      if (!b || state.view.kind !== "detail" || state.view.id !== c.id) return;
      b.textContent = `${c.last_contact === now ? "✓ " : ""}오늘 연락함`;
      b.classList.toggle("called", c.last_contact === now);
    };
    c.last_contact = now;
    show();
    toast("마지막 연락일을 오늘로 바꿨어요");
    markCalled(c.id, now).catch((e) => {
      c.last_contact = old;
      show();
      toast("저장하지 못했습니다: " + e, true);
    });
  });

  const openOrMakeNote = async () => {
    await flushCurrent?.();
    const n = await noteOfCustomer(c.id);
    if (n) return openNoteWindow(n.id);
    const cur = (await getCustomer(c.id))!;
    const nid = await createNote({ customer_id: c.id, body: sampleBody(cur, await listQuotes(c.id), await listHistory(c.id)) });
    notifyChanged("all");
    await openNoteWindow(nid);
    await renderDetail(c.id);
  };
  $("#open-note").addEventListener("click", openOrMakeNote);
  content.querySelector("#make-note")?.addEventListener("click", openOrMakeNote);

  let disarmFolder: (() => void) | null = null;
  $("#folder").addEventListener("click", async () => {
    await flushCustomer();
    try {
      const cur = (await getCustomer(c.id))!;
      const btn = $<HTMLButtonElement>("#folder");
      let path = await locateFolder(cur);
      if (!path && !canAutoCreate(cur) && btn.dataset.armed !== "1") {
        // 옛 폴더가 따로 있을 수 있어 한 번 더 확인
        // 메모가 있으면 #folder는 숨어 있고 메모 위 [폴더]가 보이므로 둘 다 바꿈
        const label = (t: string) => $$<HTMLButtonElement>("[data-nfolder]", content).forEach((b) => (b.textContent = t));
        btn.dataset.armed = "1";
        btn.textContent = "한 번 더 누르면 만들기";
        label("한 번 더 누르면 만들기");
        toast("연결된 폴더가 없습니다. 옛 폴더가 있으면 직접 열어 주세요");
        disarmFolder = () => {
          clearTimeout(t);
          disarmFolder = null;
          btn.dataset.armed = "";
          btn.textContent = "서류 폴더";
          label("폴더");
        };
        const t = setTimeout(disarmFolder, 4000);
        return;
      }
      if (path) await invoke("open_folder", { path });
      else {
        path = await createFolder(cur);
        disarmFolder?.();
        $$(".toast").forEach((x) => (x.hidden = true)); // 앞 안내와 겹치지 않게
        toast(madeText(path));
      }
      c.folder_path = path;
      $("#folder").title = path;
      $("#folder-path").textContent = path;
      $("#folder-path").title = path;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    }
  });

  // BNK 심사의뢰서 (12-28 숨형): 메모에서 읽은 값을 확인하고 고객 서류 폴더에 엑셀로 저장
  $("#review").addEventListener("click", async () => {
    try {
      await flushCustomer();
      const cur = (await getCustomer(c.id))!;
      const { openReview } = await import("./review-ui");
      const now = await locateFolder(cur);
      await openReview({
        customer: cur,
        body: content.querySelector<HTMLTextAreaElement>("[data-nbody]")?.value ?? "",
        aliases: await loadAliases(),
        folderNow: now,
        askFolder: !now && !canAutoCreate(cur),
        folder: async () => {
          const f = (await getCustomer(c.id))!;
          const path = (await locateFolder(f)) || (await createFolder(f));
          c.folder_path = path;
          const dd = content.querySelector<HTMLElement>("#folder-path");
          if (dd) dd.textContent = dd.title = path;
          return path;
        },
        toast,
      });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    }
  });

  // 같은 고객 합치기 (12-28 숨형): 다른 고객을 골라 이 고객으로 합침
  $("#merge").addEventListener("click", () => {
    const old = document.querySelector("#merge-box");
    if (old) return old.remove();
    const box = document.createElement("div");
    box.id = "merge-box";
    box.className = "merge-box";
    box.innerHTML = `<div class="mh"><b>이 고객(${esc(c.name)} ${customerNo(c.id)})으로 합칠 고객 고르기</b>
        <input id="merge-q" type="search" placeholder="이름, 전화, 고객번호" autocomplete="off" value="${esc(c.name)}" />
        <span class="muted small">고른 고객의 메모·이력이 이 고객으로 옮겨지고, 고른 고객은 휴지통으로 갑니다(30일 되살리기)</span>
        <span class="grow"></span><button class="mini" id="merge-x">닫기</button></div>
      <table class="t"><tbody id="merge-list"></tbody></table>`;
    content.prepend(box);
    const q = $<HTMLInputElement>("#merge-q", box);
    const list = $("#merge-list", box);
    const draw = async () => {
      const found = q.value.trim() ? (await listCustomers(q.value, "")).filter((x) => x.id !== c.id).slice(0, 30) : [];
      list.innerHTML = found.length
        ? found
            .map(
              (x) => `<tr><td style="width:90px">${esc(x.name)}</td><td class="muted small" style="width:70px;white-space:nowrap">${customerNo(x.id)}</td>
          <td class="muted small" style="width:120px">${esc(x.phone)}</td><td class="muted small" style="width:90px">${esc(x.status)}</td>
          <td class="muted small line">${esc(firstLine(x.memo || ""))}</td>
          <td style="width:150px;text-align:right"><button class="mini" data-merge="${x.id}">이 고객으로 합치기</button></td></tr>`,
            )
            .join("")
        : `<tr><td class="empty">${q.value.trim() ? "찾는 고객이 없습니다" : "이름이나 전화를 넣어 찾으세요"}</td></tr>`;
      $$<HTMLButtonElement>("[data-merge]", list).forEach((b) =>
        b.addEventListener("click", async () => {
          if (b.dataset.armed !== "1") {
            b.dataset.armed = "1";
            b.textContent = "한 번 더 누르면 합침";
            return;
          }
          b.disabled = true;
          try {
            if (flushCurrent) {
              const f = flushCurrent;
              flushCurrent = null;
              await f();
            }
            await mergeCustomers(c.id, Number(b.dataset.merge));
            notifyChanged("all");
            toast("합쳤습니다. 합쳐진 고객은 휴지통에 있습니다");
            await go({ kind: "detail", id: c.id });
          } catch (err) {
            b.disabled = false;
            toast("합치지 못했습니다: " + String(err), true);
          }
        }),
      );
    };
    let t: number | undefined;
    q.addEventListener("input", () => {
      clearTimeout(t);
      t = window.setTimeout(draw, 150);
    });
    q.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        box.remove();
      }
    });
    $("#merge-x", box).addEventListener("click", () => box.remove());
    void draw();
    q.focus();
  });
  $("#del").addEventListener("click", async () => {
    if (!(await askDeleteCustomer(c.id))) return;
    clearTimeout(timer);
    flushCurrent = null;
    const gone = await deleteCustomer(c.id);
    // 함께 지운 스티커 메모: 열린 창 닫고 진행 보드에서도 빼기
    for (const nid of gone) notifyChanged("note-deleted", nid);
    notifyChanged("all");
    toast(`${c.name || "고객"} 휴지통으로 옮김${gone.length ? ` (스티커 메모 ${gone.length}개 포함)` : ""} (30일 안에 되살리기, 서류 폴더는 그대로)`);
    go(backView);
  });
}

/* ================= 설정 ================= */

/** 설정 카드 접고 펴기: 제목을 누르면 접힘/펼침. 펼친 카드 제목은 settings set_open 에 기억(처음엔 모두 접힘) */
async function foldSettingCards() {
  let open: string[] = [];
  try {
    open = JSON.parse((await getSetting("set_open")) || "[]");
  } catch {
    /* 깨졌으면 모두 접힘 */
  }
  $$<HTMLElement>(".settings .card").forEach((card) => {
    const h = card.querySelector<HTMLElement>(":scope > h2");
    if (!h) return;
    const key = (h.firstChild?.textContent || h.textContent || "").trim();
    const body = document.createElement("div");
    body.className = "card-body";
    while (h.nextSibling) body.appendChild(h.nextSibling);
    card.appendChild(body);
    card.classList.add("sfold");
    h.classList.add("fold-h");
    h.tabIndex = 0;
    const set = (on: boolean) => {
      card.classList.toggle("open", on);
      h.setAttribute("aria-expanded", String(on));
    };
    set(open.includes(key));
    const toggle = async () => {
      const on = !card.classList.contains("open");
      set(on);
      open = on ? [...open.filter((k) => k !== key), key] : open.filter((k) => k !== key);
      await setSetting("set_open", JSON.stringify(open));
    };
    h.addEventListener("click", toggle);
    h.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), void toggle()));
  });
}

async function renderSettings() {
  const content = $("#content");
  const fDirs = await folderDirs();
  const ds = await docSettings();
  const fbTpls = await loadFeedbacks();
  const fbNames = await loadFeedbackNames();
  setTop("설정");
  content.innerHTML = `
    <section class="page settings">
      <div class="set-col">
        <div class="card">
          <h2>금융사 이름 통일 · 직접 담당</h2>
          <details class="more"><summary>자세히</summary><p>여러 가지로 적는 금융사 이름을 하나로 묶습니다. <b>체크 = 직접(내 담당)</b>, 나머지는 중개입니다. 금융사 이름을 누르면 바꿀 수 있습니다. <b>표시 약자</b>는 프로그램 화면과 카톡 문구에 줄여 쓰는 이름입니다.</p><p>직접 체크를 바꾸면 그날이 기록되고, 담당하던 기간에 접수한 건은 계속 직접으로 남습니다. 날짜가 다르면 고칠 수 있고, 잘못 남은 기간은 ×로 지웁니다. 진행 금융사는 메모의 가장 최근 접수 줄 → 머리줄 태그 → 첫 한도 순서로 찾습니다.</p></details>
          <table class="t rules alias-t"><thead><tr><th>금융사</th><th>표시 약자</th><th>직접 담당</th><th>메모에 쓰는 이름</th><th></th></tr></thead>
          <tbody id="alias-body"></tbody>
          <tfoot><tr>
            <td><input id="new-lender" placeholder="예: 농협캐피탈" list="lender-names" /><datalist id="lender-names"></datalist></td>
            <td></td>
            <td></td>
            <td><div class="row"><input id="new-alias" placeholder="예: 농협" /><button id="add-alias" class="btn-primary small">추가</button></div></td>
            <td></td>
          </tr></tfoot>
        </table>
        </div>
        <div class="card">
          <h2>메모 색 → 구분</h2>
          <div id="color-kinds" class="ck-grid"></div>
          <div class="row"><button id="ck-reset" class="mini">처음대로 (노랑 직접 · 보라 중개 · 빨강 자건)</button></div>
          <details class="more"><summary>자세히</summary><p>메모를 칠한 색이 무엇을 뜻하는지 정합니다. <b>자동</b>은 메모에 적힌 진행 금융사로 직접·중개를 나눕니다.</p><p>바꾸면 이미 칠해 둔 메모도 새 구분으로 바로 다시 나뉘고, 월 정산의 지난달 직접·중개·자건 금액도 달라집니다. 메모 색 자체는 바뀌지 않으므로 되돌리면 원래대로 나옵니다. 숫자는 그 색이 가장 새 메모인 고객 수입니다.</p></details>
        </div>
        <div class="card">
          <h2>보드 칸 이름 → 보고 문구</h2>
          <table class="t rules"><thead><tr><th style="width:45%">보드 칸 이름</th><th>보고 문구 <span class="muted">(비우면 칸 이름 그대로)</span></th></tr></thead>
          <tbody id="rules-body"></tbody></table>
        </div>
        <div class="card">
          <h2>피드백 문구</h2>
          ${((t) => FEEDBACKS.map((f) => `<div class="row fb-row"><span class="lbl"><input class="fb-name" data-fbname="${f.key}" value="${esc(fbNames[f.key])}" maxlength="10" title="단추 이름 (기본: ${f.label})" aria-label="${f.label} 단추 이름" /></span><textarea data-fbtpl="${f.key}" rows="${Math.max(3, t[f.key].split("\n").length)}" spellcheck="false">${esc(t[f.key])}</textarea></div>`).join(""))(fbTpls)}
          <div class="row"><span class="lbl"></span><button id="fb-save" class="btn-primary">저장</button><button id="fb-reset" class="mini">처음대로</button><span id="fb-msg" class="muted"></span></div>
          <details class="more"><summary>자세히</summary><p>스티커 메모 아래 "피드백" 줄의 단추를 누르면 복사되는 문구입니다. 왼쪽 칸은 단추 이름입니다. 한도 줄이 있는 메모에만 단추가 보입니다(직접·중개·자건 모두, {금융사}는 그 한도 줄의 금융사). 아래 이름표는 메모에서 읽은 값으로 바뀝니다.</p>
          <p>${FEEDBACK_TAGS.map(([k, d]) => `<code>${k}</code> ${esc(d)}`).join("<br>")}</p></details>
        </div>
        <div class="card">
          <h2>도로명 주소 자동 넣기</h2>
          <div class="row"><span class="lbl">승인키</span><input id="juso-key" type="password" autocomplete="off" spellcheck="false" placeholder="도로명주소 검색 API 승인키" /><button id="juso-save" class="btn-primary">저장</button><button id="juso-test" class="mini">시험</button></div>
          <div class="row"><span class="lbl"></span><span id="juso-msg" class="muted"></span></div>
          <details class="more"><summary>자세히</summary><p>메모에 지번 주소 줄만 있고 도로명 줄이 없으면, 메모에서 나갈 때나 Ctrl+S 때 도로명 주소를 찾아 지번 주소 바로 다음 줄에 "헌릉로571길 20"처럼 넣습니다. 못 찾으면 아무것도 넣지 않습니다. 승인키를 지우면 꺼집니다.</p></details>
        </div>
        <div class="card">
          <h2>프로그램</h2>
          <div class="row"><span class="lbl">지금 버전</span><b id="app-ver"></b><button id="check-up" class="btn-primary small">업데이트 확인</button><span id="up-msg" class="muted"></span></div>
          <div class="row"><span class="lbl"></span><label class="sw"><input type="checkbox" id="autostart" /> 윈도우를 켜면 이 프로그램도 같이 켜기</label></div>
          <details class="more"><summary>자세히</summary><p>새 버전은 저절로 확인하지 않습니다. [업데이트 확인]을 누르면 새 버전이 있는지 보고, [지금 설치]를 누르면 설치한 뒤 다시 켜집니다. 고객 자료는 그대로 남습니다.</p>
          <div class="row"><span class="lbl">업데이트 열쇠</span><input id="up-token" type="password" autocomplete="off" placeholder="지금은 비워 두세요 (저장소를 비공개로 바꿀 때만 필요)" /><button id="save-token" class="btn-primary">저장</button></div></details>
        </div>
      </div>
      <div class="set-col">
        <div class="card">
          <h2>글꼴 · 글자 크기</h2>
          <h3>관리 창 <span class="muted">대시보드·고객 목록·설정</span></h3>
          <div class="row font-row">
          ${fontPickHtml("ui-font")}
          <label>글자 크기 <select id="ui-scale">${UI_SCALES.map(([n, t]) => `<option value="${n}">${t} (${n}%)</option>`).join("")}</select></label>
          <button id="ui-font-reset" class="mini">처음대로</button>
        </div>
          <h3>메모 <span class="muted">바탕화면 메모·진행 보드</span></h3>
          <div class="row font-row">
          ${fontPickHtml("font")}
          <label>크기 <select id="font-size">${[11, 12, 13, 14, 15, 16, 17, 18, 20]
            .map((n) => `<option value="${n}">${n}</option>`)
            .join("")}</select></label>
        </div>
        <div id="font-preview" class="font-preview">견] 홍길동 (소유자) 800101-1 단독소유 (거래처)<br/>▣ 대지권  □ 전입세대원  가나다 ABC 0123</div>
        </div>
        <div class="card">
          <h2>고객 서류</h2>
          ${(Object.keys(PLACE_LABEL) as Place[])
            .map(
              (p) =>
                `<div class="row"><span class="lbl">${PLACE_LABEL[p]}</span><input id="dir-${p}" value="${esc(fDirs[p])}" placeholder="폴더를 골라 주세요" /><button class="mini" data-pick="dir-${p}">폴더 고르기</button><button data-savedir="${p}" class="btn-primary">저장</button></div>`,
            )
            .join("")}
          <div class="row"><span class="lbl">지켜볼 폴더</span><input id="doc-dir" value="${esc(ds.dir)}" /><button class="mini" data-pick="doc-dir">폴더 고르기</button><button id="save-doc-dir" class="btn-primary">저장</button></div>
          <div class="row"><span class="lbl"></span><label class="sw"><input type="checkbox" id="doc-auto" ${ds.on ? "checked" : ""} /> 지켜볼 폴더에 받은 서류 자동 정리</label></div>
          <div class="row"><span class="lbl">심사의뢰서 양식</span><input id="rv-form" readonly value="${esc((await getSetting("review_form")) ?? "")}" placeholder="BNK 심사의뢰서 엑셀(.xlsx)을 골라 주세요" /><button class="mini" id="rv-pick">파일 고르기</button></div>
          <div class="row"><span class="lbl">BNK 조견표</span><input id="bnk-form" readonly value="${esc((await getSetting(RATE_FILE)) ?? "")}" placeholder="비워 두면 심사의뢰서 양식에 연결된 조견표를 씁니다" /><button class="mini" id="bnk-pick">파일 고르기</button><span id="bnk-month" class="muted">${monthLabel(await currentMonth())}</span></div>
          <details class="more"><summary>자세히</summary><p>새 고객은 [서류 폴더]를 처음 누르거나 첫 서류를 받을 때 <code>차주, 담보제공자 (접수자) C-0012</code> 폴더를 만듭니다. 만들기만 하고 열지는 않으며, 다시 누르면 열립니다. 끝의 고객번호만 그대로 두면 폴더를 옮겨도 다시 찾습니다.</p>
          <p>기표 완료 칸으로 옮기면 "기표 고객"으로, 이름에 보류·취소·부결이 든 칸으로 옮기면 "부결·보류"로 폴더도 옮깁니다. 다시 진행 칸에 넣으면 "새 고객 폴더"로 돌아옵니다. 되돌리기는 대시보드의 받은 서류 칸에 있습니다. 전부터 있던 고객의 옛 폴더는 건드리지 않습니다.</p>
          <p>받은 서류는 파일 이름 맨 앞의 고객 이름(예: 김수민 부가세)으로 찾아 옮깁니다. 켠 뒤에 받은 PDF·사진만 옮기고, 고객 폴더를 새로 만들면 그전에 받아 둔 그 고객 서류도 함께 옮깁니다.</p></details>
        </div>
        <div class="card">
          <h2>자동 백업</h2>
          <div class="row"><span class="lbl">백업 폴더</span><input id="bk-dir" /><button class="mini" data-pick="bk-dir">폴더 고르기</button><button id="save-bk-dir" class="btn-primary">저장</button></div>
          <div class="row"><span class="lbl"></span><button id="bk-now" class="btn-primary small">지금 백업</button><span id="bk-msg" class="muted"></span></div>
          <h3>해당기록으로 돌아가기 · 삭제</h3>
          <div id="bk-list" class="bk-list"></div>
          <details class="more"><summary>자세히</summary><p>일주일에 한 번 고객 자료 전체를 복사해 최근 ${KEEP}개를 남깁니다. PC 고장에 대비해 USB나 다른 드라이브를 권합니다.</p><p>되돌리면 고른 시점으로 모든 고객·메모 자료가 돌아가고 프로그램이 다시 켜집니다. 지금 자료도 먼저 백업해 두므로 다시 되돌릴 수 있습니다. 삭제한 백업은 되돌릴 수 없습니다.</p></details>
        </div>
        <div class="card">
          <h2>단축키</h2>
          <div class="hk-2">
            <div><h3>어디서든 <span class="muted">카톡·엑셀을 쓰는 중에도</span></h3>
        <div class="row hk-row"><span class="lbl">새 고객 메모</span><input id="hk-new" class="hk" readonly placeholder="꺼짐" title="누르고 원하는 키를 그대로 누르면 바뀝니다" /><button class="mini" data-hk-clear="hk-new">끄기</button></div>
        <div class="row hk-row"><span class="lbl">빠른 검색</span><input id="hk-search" class="hk" readonly placeholder="꺼짐" /><button class="mini" data-hk-clear="hk-search">끄기</button></div>
        <div class="row"><button id="hk-save" class="btn-primary small">단축키 저장</button><button id="hk-default" class="mini">처음대로 (${HK_DEFAULT.new_memo} · ${HK_DEFAULT.search})</button><span id="hk-msg" class="muted"></span></div></div>
            <div><h3>이 프로그램 창 안에서만</h3>
        <div class="row hk-row"><span class="lbl">빠른 검색</span><input id="lk-search" class="hk lk" readonly placeholder="꺼짐" /><button class="mini" data-hk-clear="lk-search">끄기</button></div>
        <div class="row hk-row"><span class="lbl">새 고객 메모</span><input id="lk-new_memo" class="hk lk" readonly placeholder="꺼짐" /><button class="mini" data-hk-clear="lk-new_memo">끄기</button></div>
        <div class="row hk-row"><span class="lbl" title="고객 화면에서 보던 화면(대시보드·목록)으로 돌아가기">뒤로</span><input id="lk-back" class="hk lk" readonly placeholder="꺼짐" /><button class="mini" data-hk-clear="lk-back">끄기</button></div>
        <div class="row"><button id="lk-save" class="btn-primary small">단축키 저장</button><button id="lk-default" class="mini">처음대로 (${LK_DEFAULT.search} · ${LK_DEFAULT.new_memo} · ${LK_DEFAULT.back})</button><span id="lk-msg" class="muted"></span></div></div>
          </div>
        </div>
        <div class="card">
          <h2>가져오기 <span class="muted">Smemo · 메모장</span></h2>
          <h3>Smemo</h3>
          <div class="row"><span class="lbl">Smemo 폴더</span><input id="sm-dir" /><button class="mini" data-pick="sm-dir">폴더 고르기</button></div>
        <div class="row"><button id="sm-scan" class="btn-primary small">미리보기</button><button id="sm-go" class="btn-primary small" disabled>가져오기</button><button id="sm-undo" class="mini">가져온 것 모두 지우기</button></div>
        <div id="sm-msg" class="muted sm-msg"></div>
          <details class="more"><summary>자세히</summary><p>원본은 고치지 않고, 가져오기 전에 자동으로 백업합니다.</p><p>한 메모에 ㅡㅡㅡ 아래로 쌓인 지난 건(1차·2차…)은 건마다 메모를 따로 만들어 한 고객에 붙입니다. 색은 직접·중개로 정해 둔 색으로 칠합니다. 이번 달 진행 건(이력 날짜가 이번 달이거나 이번 달에 고친 메모, 부결·취소 제외)은 이력의 마지막 단계(접수·심사·승인·자서·기표)에 맞는 진행 보드 칸에 넣습니다. 다시 가져오면 Smemo에서 고친 메모만 고치고, 이 프로그램에서 고친 메모는 건드리지 않습니다.</p></details>
          <h3>메모장 (.txt)</h3>
          <div class="row"><button id="np-pick" class="btn-primary small">파일 고르기</button><button id="np-go" class="btn-primary small" disabled>가져오기</button><button id="np-undo" class="mini">가져온 것 모두 지우기</button><input id="np-file" type="file" accept=".txt,.stf,text/plain" multiple hidden /></div>
          <div id="np-msg" class="muted sm-msg"></div>
          <details class="more"><summary>자세히</summary><p>메모장 파일에 적어 둔 고객을 한 명씩 나눠 고객 목록과 스티커 메모로 옮깁니다. 원본은 고치지 않고, 가져오기 전에 자동으로 백업합니다.</p><p>■■■■■이나 @@@@@ 줄을 고객 사이 경계로 봅니다. 한 고객 안에서 ㅡㅡㅡ 아래로 쌓인 지난 건은 건마다 메모를 나눕니다. 이름과 전화번호(또는 식별번호 13자리)가 같은 고객이 이미 있으면 고객 정보는 그대로 두고 지난 메모로만 붙입니다. 옛 자료라 진행 보드에는 넣지 않습니다. 이력에 '기표'가 있으면 기표완료 고객이 됩니다. 날짜가 없는 글의 메모 날짜는 파일에서 바로 앞 고객의 날짜로 어림합니다(접수일은 비워 둠). 같은 파일을 다시 골라도 새로 적거나 고친 글만 가져옵니다.</p></details>
        </div>
      </div>
    </section>`;

  await foldSettingCards();

  // 도로명 주소 승인키
  const jusoKey = $<HTMLInputElement>("#juso-key");
  const jusoMsg = $("#juso-msg");
  jusoKey.value = (await getSetting("juso_key")) || "";
  jusoMsg.textContent = jusoKey.value ? "켜짐" : "꺼짐 (승인키를 넣으면 켜집니다)";
  $("#juso-save").addEventListener("click", async () => {
    await setSetting("juso_key", jusoKey.value.trim());
    jusoMsg.textContent = jusoKey.value.trim() ? "저장했습니다. 켜짐" : "승인키를 지웠습니다. 꺼짐";
  });
  $("#juso-test").addEventListener("click", async () => {
    if (!jusoKey.value.trim()) return void (jusoMsg.textContent = "승인키를 넣어 주세요");
    jusoMsg.textContent = "찾는 중…";
    try {
      const r = await testRoadAddr(jusoKey.value, "서울특별시 종로구 세종로 1-68");
      jusoMsg.textContent = r ? `정상: 서울 종로구 세종로 1-68 → ${r}` : "연결은 됐지만 결과가 없습니다";
    } catch (e) {
      jusoMsg.textContent = String(e);
    }
  });

  // 메모 색 → 구분
  const drawColorKinds = async () => {
    await loadAliases();
    const used = [...(await customerColors()).values()];
    $("#color-kinds").innerHTML = Object.entries(COLORS)
      .map(([k, c]) => {
        const now = colorKind(k);
        return `<label><span class="ck-dot" style="background:${c.bar}"></span><span class="ck-name">${c.name}</span><span class="muted ck-n">${used.filter((x) => x === k).length}명</span><select data-ck="${k}" aria-label="${c.name} 구분">${["", ...COLOR_KINDS]
          .map((v) => `<option value="${v}"${v === now ? " selected" : ""}>${v || "자동"}</option>`)
          .join("")}</select></label>`;
      })
      .join("");
    $$<HTMLSelectElement>("[data-ck]").forEach((s) =>
      s.addEventListener("change", async () => {
        await setColorKind(s.dataset.ck!, s.value as Parameters<typeof setColorKind>[1]);
        notifyChanged("all");
        toast(`${COLORS[s.dataset.ck!].name} = ${s.value || "자동"}`);
      }),
    );
  };
  await drawColorKinds();
  $("#ck-reset").addEventListener("click", async () => {
    await resetColorKinds();
    notifyChanged("all");
    await drawColorKinds();
    toast("처음대로 되돌렸습니다");
  });

  // 보드 칸 이름 → 보고 문구 (맨 끝 칸 = 기표 완료는 보고하지 않아 뺌)
  const rules: Rule[] = await listRules();
  const rulesBody = $("#rules-body");
  // 12-29 숨형: 여기서 보드 칸 이름도 바꿈 (보드·스티커 메모 탭에서 바꾸는 것과 같음)
  const dashBoardsNow = (await listBoards()).filter((b) => b.on_dash !== 0);
  rulesBody.innerHTML = statuses()
    .slice(0, -1)
    .map((s) => {
      const b = dashBoardsNow.find((x) => x.title.trim() === s);
      const name = b
        ? `<input class="pen" data-btitle="${b.id}" value="${esc(b.title)}" aria-label="${esc(s)} 칸 이름" title="눌러서 칸 이름 바꾸기 (보드의 칸 이름도 같이 바뀜)" />`
        : esc(s);
      return `<tr><td>${name}</td><td><input class="pen" data-rule="${esc(s)}" value="${esc(rules.find((r) => r.abbr === s)?.report ?? "")}" placeholder="${esc(s)}" aria-label="${esc(s)} 보고 문구" title="눌러서 보고 문구 바꾸기 (비우면 칸 이름 그대로)" /></td></tr>`;
    })
    .join("");
  $$<HTMLInputElement>("[data-btitle]", rulesBody).forEach((inp) =>
    inp.addEventListener("change", async () => {
      const id = Number(inp.dataset.btitle);
      const was = dashBoardsNow.find((x) => x.id === id)!;
      const v = inp.value.trim();
      if (!v || v === was.title.trim()) return void (inp.value = was.title);
      if ((await listBoards()).some((x) => x.id !== id && x.title.trim() === v)) {
        inp.value = was.title;
        return toast(`"${v}"은(는) 이미 있습니다`, true);
      }
      await updateBoard(id, { title: v });
      notifyChanged("all");
      toast("칸 이름을 바꿨습니다");
      await renderSettings();
    }),
  );
  $$<HTMLInputElement>("[data-rule]", rulesBody).forEach((inp) =>
    inp.addEventListener("change", async () => {
      const v = inp.value.trim();
      if (v) await saveRule(inp.dataset.rule!, v);
      else await deleteRule(inp.dataset.rule!);
      toast("저장했습니다");
    }),
  );

  // 금융사 이름 통일표
  const drawAliases = async () => {
    await loadAliases();
    const periods = await getDirectPeriods();
    const direct = new Set(directNow());
    // 담당 기간: 시작·마지막 날 모두 고칠 수 있음. 시작 빈 칸 = 처음부터, 마지막 날 빈 칸 = 지금도 담당
    const day = (n: string, i: number, k: "from" | "to", v: string) =>
      `<input type="date" class="pd" data-pd="${esc(n)}" data-pi="${i}" data-pk="${k}" value="${esc(v)}" title="${k === "from" ? "비우면 처음부터" : "비우면 지금도 담당 중"}" aria-label="${esc(n)} 담당 ${k === "from" ? "시작일" : "마지막 날"}" />`;
    const periodHtml = (n: string) =>
      (periods.get(n) ?? [])
        .map(
          (p, i) =>
            `<div class="pds">담당 ${p.from ? `${day(n, i, "from", p.from)}<button class="mini" data-pfirst="${esc(n)}" data-pi="${i}" title="시작일 없이 처음부터 담당한 것으로">처음부터</button>` : `<span class="pd-txt" data-pset="${esc(n)}" data-pi="${i}" data-pk="from" title="눌러서 시작일 정하기">처음부터</span>`} ~ ${p.to ? day(n, i, "to", p.to) : `<span class="pd-txt" data-pset="${esc(n)}" data-pi="${i}" data-pk="to" title="눌러서 마지막 날 정하기 (담당이 끝남)">지금</span>`}${p.to ? `<button class="x" data-pdel="${esc(n)}" data-pi="${i}" title="이 담당 기간 지우기 (이 기간 건도 중개로)" aria-label="${esc(n)} 담당 기간 지우기">×</button>` : ""}</div>`,
        )
        .join("");
    const rows = await listAliases();
    const byName = new Map<string, string[]>();
    for (const r of rows) byName.set(r.name, [...(byName.get(r.name) ?? []), r.alias]);
    // 직접 금융사를 맨 위에
    const names = [...byName.keys()].sort((a, b) => Number(direct.has(b)) - Number(direct.has(a)) || Number(periods.has(b)) - Number(periods.has(a)) || a.localeCompare(b, "ko"));
    $("#lender-names").innerHTML = names.map((n) => `<option value="${esc(n)}"></option>`).join("");
    $("#alias-body").innerHTML = names.length
      ? names
          .map(
            (n) =>
              `<tr><td><span class="lname" data-rename="${esc(n)}" title="눌러서 이름 바꾸기">${esc(n)}<i class="pen-ic" aria-hidden="true"></i></span></td>
              <td><input class="short-in pen" data-short="${esc(n)}" value="${esc(customShort(n))}" placeholder="${esc(autoShort(n))}" title="비워 두면 흐린 글씨의 약자를 씁니다" aria-label="${esc(n)} 표시 약자" spellcheck="false" /></td>
              <td><label class="sw"><input type="checkbox" data-direct="${esc(n)}" ${direct.has(n) ? "checked" : ""}/> ${dealTag(direct.has(n) ? "직접" : "중개")}</label><button class="pd-add" data-padd="${esc(n)}" title="예전에 직접 담당했던 기간 넣기">+ 기간</button></td>
              <td class="al-names">${periodHtml(n)}${byName
                .get(n)!
                .map((a) => `<span class="alias">${esc(a)}<button class="x" data-del-alias="${esc(a)}" title="이 이름 빼기" aria-label="${esc(a)} 빼기">×</button></span>`)
                .join(" ")}</td>
              <td><button class="mini al-del" data-del-lender="${esc(n)}" aria-label="${esc(n)} 삭제">삭제</button></td></tr>`,
          )
          .join("")
      : `<tr><td colspan="5" class="muted">통일표가 비어 있습니다</td></tr>`;
    $$<HTMLButtonElement>("[data-del-alias]").forEach((b) =>
      b.addEventListener("click", async () => {
        await deleteAlias(b.dataset.delAlias!);
        await drawAliases();
        const n = await refreshLenders();
        if (n) toast(`고객 ${n}명의 진행 금융사를 다시 정리했습니다`);
      }),
    );
    // 금융사 삭제: 쓰고 있는 고객 수를 보여 주고 한 번 더 물음
    $$<HTMLButtonElement>("[data-del-lender]").forEach((b) =>
      b.addEventListener("click", async () => {
        const n = b.dataset.delLender!;
        const cell = b.closest("tr")!.querySelector(".al-names")!;
        if (cell.querySelector(".pd-ask")) return;
        const used = (await allCustomers()).filter((c) => c.lender === n).length;
        const ask = document.createElement("div");
        ask.className = "pd-ask";
        const warn = [
          used ? `고객 ${used}명이 이 금융사입니다. 지우면 메모를 다시 읽을 때 이 이름으로 못 묶습니다.` : "쓰는 고객이 없습니다.",
          periods.has(n) ? "직접 담당 기록도 지워져 이 금융사 건은 중개로 바뀝니다." : "",
        ].filter(Boolean);
        ask.innerHTML = `<b>${esc(n)} 삭제할까요?</b><span>${esc(warn.join(" "))}</span><button class="mini danger" data-a="del">삭제</button><button class="mini" data-a="no">취소</button>`;
        cell.prepend(ask);
        ask.addEventListener("click", async (e) => {
          const a = (e.target as HTMLElement).dataset.a;
          if (!a) return;
          if (a === "del") {
            await deleteLender(n);
            notifyChanged("all");
            toast(`${n}을(를) 표에서 지웠습니다`);
          }
          await drawAliases();
        });
      }),
    );
    // 표시 약자: 칸을 떠나거나 Enter를 누르면 저장. 표를 다시 그리지 않아 Tab으로 이어서 적을 수 있음
    $$<HTMLInputElement>("[data-short]").forEach((inp) => {
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) inp.blur();
      });
      inp.addEventListener("change", async () => {
        const n = inp.dataset.short!;
        await setShort(n, inp.value);
        inp.value = customShort(n);
        notifyChanged("all");
        const same = names.find((x) => x !== n && shortLender(x) === shortLender(n));
        toast(same ? `${n}과 ${same}의 약자가 "${shortLender(n)}"로 같습니다. 구분하려면 하나를 바꿔 주세요` : `${n}: 약자를 "${shortLender(n)}"로 표시합니다`, !!same);
      });
    });
    $$<HTMLInputElement>("[data-direct]").forEach((cb) =>
      cb.addEventListener("change", async () => {
        const n = cb.dataset.direct!;
        const open = (periods.get(n) ?? []).findIndex((p) => !p.to);
        // 끌 때: 담당이 끝난 것인지, 잘못 체크한 것인지 물어봄 (오늘 켠 것은 물을 것 없이 지워짐)
        if (!cb.checked && open >= 0 && periods.get(n)![open].from !== today()) {
          cb.checked = true; // 고를 때까지는 그대로
          const cell = cb.closest("tr")!.querySelector(".al-names")!;
          if (cell.querySelector(".pd-ask")) return;
          const ask = document.createElement("div");
          ask.className = "pd-ask";
          ask.innerHTML = `<b>직접 체크를 끕니다</b><button class="mini" data-a="end">담당이 끝남 (지난 건은 직접으로 남김)</button><button class="mini" data-a="del">직접 한 적 없음 (모두 중개로)</button><button class="mini" data-a="no">취소</button>`;
          cell.prepend(ask);
          ask.addEventListener("click", async (e) => {
            const a = (e.target as HTMLElement).dataset.a;
            if (!a) return;
            if (a === "end") await setDirect(n, false);
            if (a === "del") await deletePeriod(n, open);
            if (a !== "no") toast(a === "end" ? `${n}: 오늘까지 접수한 건은 직접, 내일부터는 중개로 표시합니다` : `${n}: 직접 기록을 지웠습니다`);
            await drawAliases();
          });
          return;
        }
        await setDirect(n, cb.checked);
        toast(cb.checked ? `${n}: 오늘 접수한 건부터 직접으로 표시합니다` : `${n}: 직접 표시를 없앴습니다`);
        await drawAliases();
      }),
    );
    $$<HTMLButtonElement>("[data-pfirst]").forEach((b) =>
      b.addEventListener("click", async () => {
        await setPeriodDate(b.dataset.pfirst!, Number(b.dataset.pi), "from", "");
        toast(`${b.dataset.pfirst}: 처음부터 직접 담당한 것으로 표시합니다`);
        await drawAliases();
      }),
    );
    // "처음부터"·"지금" 글자를 누르면 날짜 칸으로
    $$<HTMLElement>("[data-pset]").forEach((el) =>
      el.addEventListener("click", () => {
        const inp = document.createElement("input");
        inp.type = "date";
        inp.className = "pd";
        Object.assign(inp.dataset, { pd: el.dataset.pset, pi: el.dataset.pi, pk: el.dataset.pk });
        el.replaceWith(inp);
        inp.focus();
        inp.addEventListener("blur", async () => {
          if (!inp.value || inp.validity.badInput) return void (await drawAliases());
          const ok = await setPeriodDate(inp.dataset.pd!, Number(inp.dataset.pi), inp.dataset.pk as "from" | "to", inp.value);
          toast(ok ? (inp.dataset.pk === "to" ? `${inp.dataset.pd}: ${inp.value}까지 직접, 그 뒤는 중개로 표시합니다` : "담당 기간을 저장했습니다") : "시작일이 마지막 날보다 늦을 수 없습니다", !ok);
          notifyChanged("all");
          await drawAliases();
        });
      }),
    );
    // 지난 담당 기간 넣기
    $$<HTMLButtonElement>("[data-padd]").forEach((b) =>
      b.addEventListener("click", () => {
        const n = b.dataset.padd!;
        const cell = b.closest("tr")!.querySelector(".al-names")!;
        if (cell.querySelector(".pd-ask")) return;
        const f = document.createElement("div");
        f.className = "pd-ask";
        f.innerHTML = `<b>지난 담당 기간</b><input type="date" class="pd" data-f="from" title="비우면 처음부터" aria-label="시작일" /> ~ <input type="date" class="pd" data-f="to" aria-label="마지막 날" /><button class="mini" data-a="ok">넣기</button><button class="mini" data-a="no">취소</button>`;
        cell.prepend(f);
        f.querySelector<HTMLInputElement>("[data-f=from]")!.focus();
        f.addEventListener("click", async (e) => {
          const a = (e.target as HTMLElement).dataset.a;
          if (!a) return;
          if (a === "ok") {
            const v = (k: string) => f.querySelector<HTMLInputElement>(`[data-f=${k}]`)!.value;
            const why = await addPeriod(n, v("from"), v("to"));
            if (why) return toast(why, true);
            notifyChanged("all");
            toast(`${n}: ${v("from") || "처음"} ~ ${v("to")} 접수 건을 직접으로 표시합니다`);
          }
          await drawAliases();
        });
      }),
    );
    $$<HTMLButtonElement>("[data-pdel]").forEach((b) =>
      b.addEventListener("click", async () => {
        await deletePeriod(b.dataset.pdel!, Number(b.dataset.pi));
        toast(`${b.dataset.pdel}: 담당 기간을 지웠습니다`);
        await drawAliases();
      }),
    );
    $$<HTMLInputElement>("[data-pd]").forEach((inp) =>
      // 글자로 치는 중에 다시 그리면 끊기므로 칸을 떠날 때 저장
      inp.addEventListener("blur", async () => {
        if (inp.value === inp.defaultValue || inp.validity.badInput) return;
        const ok = await setPeriodDate(inp.dataset.pd!, Number(inp.dataset.pi), inp.dataset.pk as "from" | "to", inp.value);
        toast(ok ? "담당 기간을 저장했습니다" : "시작일이 마지막 날보다 늦을 수 없습니다", !ok);
        if (ok) notifyChanged("all");
        await drawAliases();
      }),
    );
    // 이름 바꾸기: 이름을 누르면 입력 칸으로 바뀜. Enter나 칸 밖을 누르면 저장, Esc는 취소
    $$<HTMLElement>("[data-rename]").forEach((el) =>
      el.addEventListener("click", () => {
        const oldName = el.dataset.rename!;
        const inp = document.createElement("input");
        inp.className = "in lname-in";
        inp.value = oldName;
        el.replaceWith(inp);
        inp.focus();
        inp.select();
        let done = false;
        const finish = async (save: boolean) => {
          if (done) return;
          done = true;
          const v = inp.value.trim();
          if (save && v && v !== oldName) {
            await renameLender(oldName, v);
            toast(`"${oldName}"을 "${v}"로 바꿨습니다`);
          }
          await drawAliases();
        };
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") finish(true);
          else if (e.key === "Escape") {
            e.stopPropagation();
            finish(false);
          }
        });
        inp.addEventListener("blur", () => finish(true));
      }),
    );
  };
  await drawAliases();
  const addAlias = async () => {
    const l = $<HTMLInputElement>("#new-lender");
    const a = $<HTMLInputElement>("#new-alias");
    if (!l.value.trim() || !aliasKey(a.value)) return toast("두 칸을 모두 입력해 주세요", true);
    await saveAlias(a.value, l.value);
    await saveAlias(l.value, l.value); // 통일 이름 자체도 알아보게
    a.value = "";
    await drawAliases();
    const n = await refreshLenders();
    toast(n ? `추가했습니다. 고객 ${n}명의 진행 금융사를 다시 정리했습니다` : "추가했습니다");
    a.focus();
  };
  $("#add-alias").addEventListener("click", addAlias);
  $("#new-alias").addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && addAlias());

  $<HTMLInputElement>("#doc-auto").addEventListener("change", async (e) => {
    await setDocAuto((e.target as HTMLInputElement).checked);
    toast((e.target as HTMLInputElement).checked ? "켰습니다" : "껐습니다");
  });
  $<HTMLButtonElement>("#save-doc-dir").addEventListener("click", async () => {
    const v = $<HTMLInputElement>("#doc-dir").value.trim();
    if (!v) return toast("폴더 경로를 입력해 주세요", true);
    await setDocDir(v);
    toast("저장했습니다");
  });

  // 관리 창 글꼴 · 글자 크기 (글꼴 목록은 아래 메모 글꼴과 같이 씀)
  const uiSel = $<HTMLSelectElement>("#ui-font-select");
  const uiScale = $<HTMLSelectElement>("#ui-scale");
  const uiCur = await uiFontSettings();
  uiScale.value = String(uiCur.scale);
  let uiFonts: string[] = [];
  const drawUiFonts = (q: string) => {
    const list = uiFonts.filter((f) => !q || f.toLowerCase().includes(q.toLowerCase()));
    uiSel.innerHTML =
      `<option value="" ${uiCur.font === "" ? "selected" : ""}>기본 글꼴</option>` +
      list.map((f) => `<option value="${esc(f)}" style="font-family:'${esc(f)}'" ${f === uiCur.font ? "selected" : ""}>${esc(f)}</option>`).join("");
  };
  const uiPick = fontPick("ui-font", "기본 글꼴", drawUiFonts);
  uiPick.label(uiCur.font);
  const saveUi = async () => {
    uiCur.font = uiSel.value;
    uiPick.label(uiCur.font);
    uiCur.scale = Number(uiScale.value) || 100;
    await saveUiFont(uiCur.font, uiCur.scale);
  };
  uiSel.addEventListener("change", saveUi);
  uiScale.addEventListener("change", saveUi);
  $("#ui-font-reset").addEventListener("click", async () => {
    uiScale.value = "100";
    uiSel.value = "";
    await saveUi();
    drawUiFonts("");
  });

  // 메모 글꼴
  const fontSel = $<HTMLSelectElement>("#font-select");
  let fontPickRef: ReturnType<typeof fontPick> | null = null;
  const sizeSel = $<HTMLSelectElement>("#font-size");
  const preview = $("#font-preview");
  let fonts: string[] = [];
  try {
    fonts = await invoke<string[]>("list_fonts");
  } catch {
    fonts = [];
  }
  uiFonts = fonts;
  drawUiFonts("");
  const curFont = (await getSetting("memo_font")) || "";
  sizeSel.value = (await getSetting("memo_font_size")) || "13";
  const drawFonts = (q: string) => {
    const list = fonts.filter((f) => !q || f.toLowerCase().includes(q.toLowerCase()));
    fontSel.innerHTML =
      `<option value="" ${curFont === "" ? "selected" : ""}>기본 글꼴 (맑은 고딕)</option>` +
      list
        .map((f) => `<option value="${esc(f)}" style="font-family:'${esc(f)}'" ${f === curFont ? "selected" : ""}>${esc(f)}</option>`)
        .join("");
  };
  fontPickRef = fontPick("font", "기본 글꼴 (맑은 고딕)", drawFonts);
  fontPickRef.label(curFont);
  drawFonts("");
  const showPreview = () => {
    preview.style.fontFamily = fontSel.value ? `"${fontSel.value}", "Malgun Gothic", sans-serif` : "";
    preview.style.fontSize = sizeSel.value + "px";
  };
  showPreview();
  const saveFont = async () => {
    showPreview();
    fontPickRef?.label(fontSel.value);
    await setSetting("memo_font", fontSel.value);
    await setSetting("memo_font_size", sizeSel.value);
    notifyChanged("font");
  };
  fontSel.addEventListener("change", saveFont);
  sizeSel.addEventListener("change", saveFont);
  // 자동 백업
  const bkInp = $<HTMLInputElement>("#bk-dir");
  bkInp.value = await backupDir();
  const bkInfo = async () => {
    const list = await listBackups(bkInp.value).catch(() => []);
    const last = await lastBackup();
    $("#bk-msg").textContent = last ? `마지막 백업 ${last} · 보관 중 ${list.length}개` : "아직 백업한 적이 없습니다";
    await drawBkList();
  };
  // 백업 목록: 해당기록으로 돌아가기 · 삭제
  const drawBkList = async () => {
    const dir = bkInp.value;
    const list = await listBackups(dir).catch(() => []);
    $("#bk-list").innerHTML = list.length
      ? `<table class="t"><tbody>${list
          .map((f) => `<tr><td>${esc(backupLabel(f.name))}</td><td class="muted">${(f.size / 1024 / 1024).toFixed(1)}MB</td><td style="text-align:right"><button class="mini" data-bk-restore="${esc(f.path)}">해당기록으로 돌아가기</button> <button class="mini" data-bk-del="${esc(f.name)}">삭제</button></td></tr>`)
          .join("")}</tbody></table>`
      : `<div class="muted">아직 백업이 없습니다</div>`;
    $$<HTMLButtonElement>("[data-bk-del]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!armTwice(b, "한 번 더 누르면 삭제")) return;
        b.disabled = true;
        try {
          await deleteBackup(dir, b.dataset.bkDel!);
          toast("백업을 삭제했습니다");
        } catch (e) {
          toast(`백업을 삭제하지 못했습니다: ${e}`, true);
        }
        await bkInfo();
      }),
    );
    $$<HTMLButtonElement>("[data-bk-restore]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!armTwice(b, "한 번 더 누르면 돌아갑니다")) return;
        b.disabled = true;
        b.textContent = "돌아가는 중…";
        flushCurrent?.();
        try {
          await restoreFrom(b.dataset.bkRestore!);
        } catch (e) {
          toast(`돌아가지 못했습니다: ${e}`, true);
          b.disabled = false;
          b.textContent = "해당기록으로 돌아가기";
        }
      }),
    );
  };
  await bkInfo();
  // PC 켜면 자동 실행
  const asBox = $<HTMLInputElement>("#autostart");
  asBox.checked = await autostartGet();
  asBox.addEventListener("change", async () => {
    try {
      await autostartSet(asBox.checked);
      toast(asBox.checked ? "PC를 켜면 자동으로 켜집니다" : "자동 실행을 껐습니다");
    } catch (e) {
      asBox.checked = !asBox.checked;
      toast(`바꾸지 못했습니다: ${e}`, true);
    }
  });
  // 어디서든 단축키
  const hkNew = $<HTMLInputElement>("#hk-new");
  const hkSearch = $<HTMLInputElement>("#hk-search");
  const hk = await hotkeys();
  hkNew.value = hk.new_memo;
  hkSearch.value = hk.search;
  for (const inp of [hkNew, hkSearch]) {
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Tab") return;
      e.preventDefault();
      e.stopPropagation();
      const c = comboOf(e);
      if (c) inp.value = c;
    });
  }
  $$<HTMLButtonElement>("[data-hk-clear]").forEach((b) => b.addEventListener("click", () => ($<HTMLInputElement>("#" + b.dataset.hkClear).value = "")));
  $("#hk-default").addEventListener("click", () => {
    hkNew.value = HK_DEFAULT.new_memo;
    hkSearch.value = HK_DEFAULT.search;
  });
  $("#hk-save").addEventListener("click", async () => {
    if (hkNew.value && hkNew.value === hkSearch.value) return toast("두 단축키가 같습니다", true);
    try {
      await saveHotkeys(hkNew.value, hkSearch.value);
      $("#hk-msg").textContent = "저장했습니다";
    } catch (e) {
      $("#hk-msg").textContent = "";
      toast(`이 조합은 쓸 수 없습니다 (다른 프로그램이 쓰는 중일 수 있음): ${e}`, true);
    }
  });
  // 창 안 단축키
  const lkIds = Object.keys(LK_DEFAULT) as (keyof LocalKeys)[];
  const lkInp = (k: keyof LocalKeys) => $<HTMLInputElement>("#lk-" + k);
  const lkFill = (v: LocalKeys) => lkIds.forEach((k) => (lkInp(k).value = v[k]));
  lkFill(curLocalKeys);
  for (const k of lkIds) {
    lkInp(k).addEventListener("keydown", (e) => {
      if (e.key === "Tab") return;
      e.preventDefault();
      e.stopPropagation();
      const c = localComboOf(e);
      if (c) lkInp(k).value = c;
    });
  }
  $("#lk-default").addEventListener("click", () => lkFill(LK_DEFAULT));
  $("#lk-save").addEventListener("click", async () => {
    const v = Object.fromEntries(lkIds.map((k) => [k, lkInp(k).value])) as LocalKeys;
    const used = lkIds.map((k) => v[k]).filter(Boolean);
    if (new Set(used).size !== used.length) return toast("같은 단축키가 두 번 들어 있습니다", true);
    const bad = used.find((c) => RESERVED_KEYS.includes(c));
    if (bad) return toast(`${bad}는 복사·붙여넣기 등에 쓰는 키라 쓸 수 없습니다`, true);
    const g = await hotkeys();
    const clash = used.find((c) => c === g.new_memo || c === g.search);
    if (clash) return toast(`${clash}는 어디서든 단축키에서 이미 쓰고 있습니다`, true);
    await saveLocalKeys(v);
    curLocalKeys = v;
    $("#lk-msg").textContent = "저장했습니다";
  });
  $("#save-bk-dir").addEventListener("click", async () => {
    if (!bkInp.value.trim()) return toast("백업 폴더 위치를 입력해 주세요", true);
    await setBackupDir(bkInp.value);
    toast("저장했습니다");
    await bkInfo();
  });
  $<HTMLButtonElement>("#bk-now").addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    $("#bk-msg").textContent = "백업 중…";
    try {
      await setBackupDir(bkInp.value);
      const p = await runBackup();
      toast("백업했습니다: " + p);
      await bkInfo();
    } catch (err) {
      $("#bk-msg").textContent = "백업 실패: " + String(err);
    } finally {
      btn.disabled = false;
    }
  });

  // 프로그램 업데이트
  $("#app-ver").textContent = await appVersion().catch(() => "");
  const tokenInp = $<HTMLInputElement>("#up-token");
  tokenInp.value = await getUpdateToken();
  $("#save-token").addEventListener("click", async () => {
    await setUpdateToken(tokenInp.value);
    toast(tokenInp.value.trim() ? "열쇠를 저장했습니다" : "열쇠를 지웠습니다");
  });
  $<HTMLButtonElement>("#check-up").addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const msg = $("#up-msg");
    await setUpdateToken(tokenInp.value);
    btn.disabled = true;
    msg.textContent = "확인 중…";
    try {
      const info = await checkUpdate();
      if (info.latest) {
        msg.textContent = `새 버전 ${info.latest}이 있습니다`;
        showUpdateBar(info, () => flushCurrent?.());
      } else msg.textContent = "지금 버전이 가장 최신입니다";
    } catch (err) {
      msg.textContent = String(err);
    } finally {
      btn.disabled = false;
    }
  });
  $$<HTMLButtonElement>("[data-savedir]").forEach((b) =>
    b.addEventListener("click", async () => {
      const p = b.dataset.savedir as Place;
      const v = $<HTMLInputElement>(`#dir-${p}`).value.trim();
      if (!v) return toast("폴더 위치를 입력해 주세요", true);
      await setFolderDir(p, v);
      toast("저장했습니다");
    }),
  );
  // 피드백 문구 (12-29 숨형: 설정에서 바꿔 쓰기)
  $("#fb-save").addEventListener("click", async () => {
    const v = Object.fromEntries($$<HTMLTextAreaElement>("[data-fbtpl]").map((t) => [t.dataset.fbtpl!, t.value]));
    await saveFeedbacks(v);
    await saveFeedbackNames(Object.fromEntries($$<HTMLInputElement>("[data-fbname]").map((t) => [t.dataset.fbname!, t.value])));
    $("#fb-msg").textContent = "저장했습니다";
    notifyChanged("all");
  });
  $("#fb-reset").addEventListener("click", () => {
    for (const f of FEEDBACKS) {
      $<HTMLTextAreaElement>(`[data-fbtpl="${f.key}"]`).value = f.tpl;
      $<HTMLInputElement>(`[data-fbname="${f.key}"]`).value = f.label;
    }
    $("#fb-msg").textContent = "기본 문구로 바꿨습니다. [저장]을 눌러야 적용됩니다";
  });
  $("#rv-pick").addEventListener("click", async () => {
    try {
      const p = await (await import("./review-ui")).pickForm();
      if (!p) return;
      $<HTMLInputElement>("#rv-form").value = p;
      toast("심사의뢰서 양식을 저장했습니다");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    }
  });
  $("#bnk-pick").addEventListener("click", async () => {
    try {
      const p = await openDialog({ multiple: false, title: "BNK 조견표 엑셀 고르기", filters: [{ name: "엑셀", extensions: ["xlsx"] }] });
      if (!p || Array.isArray(p)) return;
      const t = await readTable(p);
      await setSetting(RATE_FILE, p);
      $<HTMLInputElement>("#bnk-form").value = p;
      $("#bnk-month").textContent = monthLabel(await currentMonth());
      toast(`${Number(t.month.slice(5))}월 조견을 읽었습니다 (${t.grades.length}등급까지, LTV ${t.ltv.join("·")}%)`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    }
  });
  // [폴더 고르기]: 윈도우 폴더 선택 창에서 고르면 칸에 넣고 바로 저장
  const pickSave: Record<string, (v: string) => Promise<unknown>> = {
    "dir-work": (v) => setFolderDir("work", v),
    "dir-done": (v) => setFolderDir("done", v),
    "dir-stop": (v) => setFolderDir("stop", v),
    "doc-dir": (v) => setDocDir(v),
    "bk-dir": async (v) => {
      await setBackupDir(v);
      await bkInfo();
    },
    "sm-dir": async (v) => {
      await setSetting("smemo_dir", v);
    },
  };
  // Smemo 가져오기
  {
    const smInp = $<HTMLInputElement>("#sm-dir");
    smInp.value = await smemoDir();
    const msg = $("#sm-msg");
    const goBtn = $<HTMLButtonElement>("#sm-go");
    let plan: SmemoPlan | null = null;
    const showDone = async () => {
      const d = await smemoImported();
      msg.textContent = d.files ? `지금까지 가져온 Smemo 메모 ${d.files}개 → 스티커 메모 ${d.notes}개 (마지막 ${d.last})` : "아직 가져온 적이 없습니다";
    };
    await showDone();
    $<HTMLButtonElement>("#sm-scan").addEventListener("click", async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      goBtn.disabled = true;
      msg.textContent = "Smemo 메모 읽는 중…";
      try {
        await setSetting("smemo_dir", smInp.value.trim());
        plan = await scanSmemo(smInp.value.trim());
        const p = plan;
        const skip = [
          p.notListed ? `Smemo에서 지운 메모 ${p.notListed}` : "",
          p.empty ? `빈 메모 ${p.empty}` : "",
          p.rtf ? `서식 메모(못 읽음) ${p.rtf}` : "",
          p.same ? `이미 가져온 그대로인 메모 ${p.same}` : "",
          p.editedHere ? `프로그램에서 고친 메모 ${p.editedHere}` : "",
        ].filter(Boolean);
        msg.innerHTML =
          `폴더 안 메모 파일 <b>${p.total}</b>개` +
          (p.listed == null ? " (Smemo 목록을 못 찾아 지운 메모도 포함됨)" : ` · Smemo 목록에 있는 메모 <b>${p.listed}</b>개`) +
          `<br>고객 메모 <b>${p.customer}</b> · 그 밖의 메모 <b>${p.other}</b> · 지난 건이 쌓인 메모 <b>${p.multi}</b>` +
          `<br>가져올 메모 <b>${p.items.length}</b>개 (새로 ${p.fresh} · Smemo에서 고친 것 ${p.changed}) → 스티커 메모 <b>${p.rounds}</b>개` +
          (p.toBoard.length ? `<br>이번 달 진행 건 → 보드 칸: ${p.toBoard.map((b) => `${esc(b.title)} <b>${b.n}</b>`).join(" · ")}` : "<br>이번 달 진행 건: 없음") +
          (p.noBoard.length ? `<br><span style="color:#c0392b">맞는 칸이 없어 칸 밖에 둠: ${p.noBoard.map((b) => `${esc(b.status)} ${b.n}`).join(" · ")} (보드에 그 상태 칸을 만들면 다시 미리보기)</span>` : "") +
          (skip.length ? `<br>건너뜀: ${esc(skip.join(" · "))}` : "");
        goBtn.disabled = !p.items.length;
      } catch (err) {
        msg.textContent = "읽지 못했습니다: " + String(err);
      } finally {
        btn.disabled = false;
      }
    });
    goBtn.addEventListener("click", async () => {
      if (!plan) return;
      goBtn.disabled = true;
      try {
        msg.textContent = "가져오기 전에 백업 중…";
        await runBackup();
        const r = await importSmemo(plan, (d, t) => (msg.textContent = `가져오는 중… ${d} / ${t}`));
        plan = null;
        const sorted = await sortImported();
        notifyChanged("all");
        toast(`Smemo 메모 ${r.files}개를 가져왔습니다 (새 스티커 메모 ${r.notes}개 · 새 고객 ${r.customers}명${sorted})`);
        await showDone();
      } catch (err) {
        msg.textContent = "가져오다 멈췄습니다: " + String(err) + " (다시 누르면 이어서 가져옵니다)";
        plan = null;
      }
    });
    $<HTMLButtonElement>("#sm-undo").addEventListener("click", async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      if (!btn.dataset.sure) {
        btn.dataset.sure = "1";
        btn.textContent = "정말 지울까요? 한 번 더 누르세요";
        return;
      }
      btn.disabled = true;
      try {
        await runBackup();
        const r = await undoSmemo();
        for (const id of r.notes) notifyChanged("note-deleted", id);
        notifyChanged("all");
        toast(`가져온 스티커 메모 ${r.notes.length}개와 고객 ${r.customers}명을 지웠습니다`);
      } catch (err) {
        toast("지우지 못했습니다: " + String(err), true);
      }
      delete btn.dataset.sure;
      btn.textContent = "가져온 것 모두 지우기";
      btn.disabled = false;
      await showDone();
    });
  }
  // 메모장 가져오기
  {
    const msg = $("#np-msg");
    const file = $<HTMLInputElement>("#np-file");
    const pick = $<HTMLButtonElement>("#np-pick");
    const goBtn = $<HTMLButtonElement>("#np-go");
    const undo = $<HTMLButtonElement>("#np-undo");
    let plan: TextPlan | null = null;
    const busy = (on: boolean) => {
      pick.disabled = undo.disabled = on;
      goBtn.disabled = on || !(plan?.items.length || plan?.reactions.length || plan?.overlaps.some((o) => o.to !== ""));
    };
    const showDone = async () => {
      const d = await textImported();
      msg.textContent = d.items ? `지금까지 메모장에서 가져온 글 ${d.items}개 → 스티커 메모 ${d.notes}개 (마지막 ${d.last})` : "아직 가져온 적이 없습니다";
    };
    await showDone();
    pick.addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      const picked = [...(file.files ?? [])];
      file.value = ""; // 같은 파일을 다시 골라도 읽게
      if (!picked.length) return;
      plan = null;
      busy(true);
      msg.textContent = "파일 읽는 중…";
      try {
        const files = await Promise.all(picked.map(async (f) => ({ name: f.name, mtime: f.lastModified, bytes: new Uint8Array(await f.arrayBuffer()) })));
        plan = await scanText(files);
        const p = plan;
        const skip = [p.same ? `이미 있는 글 ${p.same}` : "", p.editedHere ? `프로그램에서 고친 메모 ${p.editedHere}` : ""].filter(Boolean);
        msg.innerHTML =
          `${esc(p.files.join(", "))}<br>나눈 글 <b>${p.total}</b>개 · 고객 <b>${p.customer}</b> · 고객으로 못 알아본 글 <b>${p.other.length}</b>` +
          `<br>가져올 글 <b>${p.items.length}</b>개 (새로 ${p.fresh} · 파일에서 고친 것 ${p.changed}) → 스티커 메모 <b>${p.notes}</b>개` +
          (p.known ? `<br>이미 프로그램에 있는 고객 <b>${p.known}</b>건은 고객 정보를 바꾸지 않고 지난 메모로만 붙입니다` : "") +
          (p.reactions.length ? `<br>이미 가져온 고객 중 비어 있는 반응도를 채울 고객 <b>${p.reactions.length}</b>명` : "") +
          (p.noDate ? `<br>날짜를 못 찾은 글 <b>${p.noDate}</b>개` : "") +
          (skip.length ? `<br>건너뜀: ${esc(skip.join(" · "))}` : "") +
          (p.other.length
            ? `<details class="more"><summary>고객으로 못 알아본 글 보기</summary><p>고객 연결 없이 메모로만 가져옵니다. 첫 줄:<br>${p.other.map((t) => esc(t.slice(0, 60))).join("<br>")}</p></details>`
            : "");
        if (p.overlaps.length) msg.append(overlapBox(p.overlaps, () => busy(false)));
      } catch (err) {
        plan = null;
        msg.textContent = "읽지 못했습니다: " + String(err);
      }
      busy(false);
    });
    goBtn.addEventListener("click", async () => {
      if (!plan) return;
      const p = plan;
      plan = null;
      busy(true);
      try {
        msg.textContent = "가져오기 전에 백업 중…";
        await runBackup();
        const r = await importText(p, (d, t) => (msg.textContent = `가져오는 중… ${d} / ${t}`));
        const sorted = await sortImported();
        notifyChanged("all");
        toast(`메모장 글 ${r.items}개를 가져왔습니다 (스티커 메모 ${r.notes}개 · 새 고객 ${r.customers}명${r.remarks ? ` · 특이사항 넣은 고객 ${r.remarks}명` : ""}${r.reactions ? ` · 반응도 채운 고객 ${r.reactions}명` : ""}${sorted})`);
        await showDone();
      } catch (err) {
        msg.textContent = "가져오다 멈췄습니다: " + String(err) + " (파일을 다시 고르면 이어서 가져옵니다)";
      }
      busy(false);
    });
    undo.addEventListener("click", async () => {
      if (!undo.dataset.sure) {
        undo.dataset.sure = "1";
        undo.textContent = "정말 지울까요? 한 번 더 누르세요";
        return;
      }
      plan = null;
      busy(true);
      try {
        await runBackup();
        const r = await undoText();
        for (const id of r.notes) notifyChanged("note-deleted", id);
        notifyChanged("all");
        toast(`메모장에서 가져온 스티커 메모 ${r.notes.length}개와 고객 ${r.customers}명을 지웠습니다`);
      } catch (err) {
        toast("지우지 못했습니다: " + String(err), true);
      }
      delete undo.dataset.sure;
      undo.textContent = "가져온 것 모두 지우기";
      busy(false);
      await showDone();
    });
  }
  $$<HTMLButtonElement>("[data-pick]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.pick!;
      const inp = $<HTMLInputElement>("#" + id);
      let picked: string | string[] | null = null;
      try {
        picked = await openDialog({ directory: true, multiple: false, defaultPath: inp.value.trim() || undefined, title: "폴더 고르기" });
      } catch (e) {
        return toast(`폴더 선택 창을 열지 못했습니다: ${e}`, true);
      }
      if (!picked || Array.isArray(picked)) return;
      inp.value = picked;
      await pickSave[id](picked);
      toast("폴더를 바꿨습니다");
    }),
  );
}

/** 고객관리 엑셀에서 옮긴 글 중 이미 있는 고객: 고객마다 어디에 넣을지 고르는 표. 이름만 같은 고객을 맨 위에 */
function overlapBox(list: Overlap[], changed: () => void): HTMLElement {
  const box = document.createElement("div");
  box.className = "np-over";
  const rows = [...list].sort((a, b) => Number(a.match.auto !== null) - Number(b.match.auto !== null));
  const head = () => {
    const n = (f: (o: Overlap) => boolean) => list.filter(f).length;
    const left = n((o) => o.to === "");
    return `이미 있는 고객 <b>${list.length}</b>건 → 특이사항·반응도만 넣음 <b>${n((o) => typeof o.to === "number")}</b> · 새 고객으로 <b>${n((o) => o.to === "new")}</b>${left ? ` · <b class="late">넣지 않음 ${left}</b>` : ""}`;
  };
  box.innerHTML =
    `<div data-sum>${head()}</div><p class="muted">이름만 같은 고객은 맨 위에 있습니다. 같은 사람인지 보고 골라 주세요. 고르지 않으면 넣지 않습니다.</p>` +
    `<div class="np-list"><table><thead><tr><th>엑셀 고객</th><th>넣을 특이사항</th><th>넣을 곳</th></tr></thead><tbody>${rows
      .map((o, i) => {
        const r = o.item.roster!;
        const sub = [r.cell("담보제공자"), r.cell("접수일") && `접수 ${r.cell("접수일")}`, r.cell("접수자"), r.cell("기표금융사")].filter(Boolean).join(" · ");
        const opts = o.match.list
          .map((c) => {
            const why = c.same.length ? ` (${c.same.join("·")} 같음)` : c.label.startsWith(o.name) ? " (이름만 같음)" : " (담보제공자 이름만 같음)";
            return (
              `<option value="${c.id}" ${o.to === c.id ? "selected" : ""}>${esc(c.label + why)}</option>` +
              (o.hasMemo ? `<option value="${c.id}+">${esc(c.label)} + 셀 메모도 붙이기</option>` : "")
            );
          })
          .join("");
        return `<tr><td><b>${esc(o.name)}</b><div class="muted">${esc(sub)}</div></td><td title="${esc(r.remark)}"><div class="np-rem">${esc(r.remark) || '<span class="muted">없음</span>'}</div></td><td><select data-over="${i}" class="${o.to === "" ? "ask" : ""}" aria-label="${esc(o.name)} 넣을 곳"><option value="">넣지 않음</option>${opts}<option value="new">다른 사람 → 새 고객으로</option></select></td></tr>`;
      })
      .join("")}</tbody></table></div>`;
  box.addEventListener("change", (e) => {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("[data-over]");
    if (!sel) return;
    const o = rows[Number(sel.dataset.over)];
    o.withMemo = sel.value.endsWith("+");
    o.to = sel.value === "" || sel.value === "new" ? sel.value : parseInt(sel.value, 10);
    sel.classList.toggle("ask", o.to === "");
    box.querySelector("[data-sum]")!.innerHTML = head();
    changed();
  });
  return box;
}

/** 글꼴 고르기: 평소엔 지금 글꼴 이름만 한 줄, 누르면 찾기 칸과 목록이 펼쳐짐. 고르거나 바깥을 누르면 닫힘 */
function fontPickHtml(id: string): string {
  return `<div class="fpick" id="${id}-pick">
    <button type="button" class="fpick-btn" id="${id}-btn"><span id="${id}-cur"></span><span class="fpick-arr">▾</span></button>
    <div class="fpick-pop" id="${id}-pop" hidden>
      <input id="${id}-filter" placeholder="글꼴 이름 찾기 (예: 나눔, 맑은)" />
      <select id="${id}-select" size="10"></select>
    </div>
  </div>`;
}
function fontPick(id: string, defName: string, draw: (q: string) => void) {
  const wrap = $(`#${id}-pick`);
  const pop = $(`#${id}-pop`);
  const filter = $<HTMLInputElement>(`#${id}-filter`);
  const sel = $<HTMLSelectElement>(`#${id}-select`);
  const cur = $(`#${id}-cur`);
  const setOpen = (open: boolean) => {
    pop.hidden = !open;
    wrap.classList.toggle("open", open);
    if (open) {
      filter.value = "";
      draw("");
      filter.focus();
      sel.selectedOptions[0]?.scrollIntoView({ block: "center" });
    }
  };
  $(`#${id}-btn`).addEventListener("click", () => setOpen(!wrap.classList.contains("open")));
  filter.addEventListener("input", () => draw(filter.value.trim()));
  filter.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      sel.focus();
    }
  });
  // 마우스로 고르면 닫기 (키보드 위아래로 훑을 때는 열어 둠, Enter로 닫기)
  sel.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).tagName === "OPTION") setOpen(false);
  });
  sel.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
    }
  });
  document.addEventListener("mousedown", (e) => {
    if (wrap.isConnected && !pop.hidden && !wrap.contains(e.target as Node)) setOpen(false);
  });
  return {
    label(font: string) {
      cur.textContent = font || defName;
      cur.style.fontFamily = font ? `"${font}", "Malgun Gothic", sans-serif` : "";
    },
  };
}

/* ================= 단축키 ================= */

// 창 안 단축키 (설정에서 바꿈, 설정 lk_search·lk_new_memo·lk_back)
let curLocalKeys: LocalKeys = { ...LK_DEFAULT };
document.addEventListener("keydown", async (e) => {
  const c = localComboOf(e);
  if (!c) return;
  const lk = curLocalKeys;
  if (c === lk.search) {
    e.preventDefault();
    if (state.view.kind === "detail") await go({ kind: "list" });
    const s = $<HTMLInputElement>("#search");
    s.focus();
    s.select();
  } else if (c === lk.new_memo) {
    e.preventDefault();
    newStickyNote();
  } else if (c === lk.back && state.view.kind === "detail") {
    go(backView);
  }
});

// 마우스 뒤로 가기(4번) 버튼·키보드 뒤로 가기 키: 고객 화면에서 들어오기 전 화면으로.
// 마우스 프로그램에 따라 버튼(3)·키(BrowserBack, Alt+←)·웹 화면의 뒤로 가기(popstate) 중 하나로 들어와서 모두 받음
const goBack = () => {
  const rv = document.querySelector<HTMLElement>(".rv-shade [data-close]"); // 심사의뢰서 확인 창이 떠 있으면 그 창만 닫음
  if (rv) return rv.click();
  if (state.view.kind === "detail") void go(backView);
};
for (const type of ["mousedown", "mouseup"] as const)
  window.addEventListener(
    type,
    (e) => {
      if (e.button !== 3) return;
      e.preventDefault();
      if (type === "mouseup") goBack();
    },
    true,
  );
window.addEventListener("keydown", (e) => {
  if (e.key !== "BrowserBack" && !(e.altKey && e.key === "ArrowLeft")) return;
  e.preventDefault();
  goBack();
});
window.addEventListener("popstate", goBack);

window.addEventListener("beforeunload", () => {
  flushCurrent?.();
});

/* ================= 시작 ================= */

(async () => {
  shell();
  try {
    await openDb();
    // 예전 시험판의 가짜 고객이 남아 있으면 한 번 휴지통으로 (30일 안에 되살리기 가능)
    const fakeN = await clearFakeOnce().catch(() => 0);
    if (fakeN) toast(`예전 시험판의 가짜 고객 ${fakeN}명을 휴지통으로 옮겼습니다`);
    await loadUiFont().catch(() => {});
    curLocalKeys = await localKeys().catch(() => ({ ...LK_DEFAULT }));
    // 진행 금융사 읽는 방법이 바뀐 뒤 처음 켤 때 한 번: 모든 고객의 진행 금융사를 메모에서 다시 읽음
    if ((await getSetting("lender_v")) !== "1") {
      await refreshLenders().catch(() => 0);
      await setSetting("lender_v", "1");
    }
    // 한도 읽는 방법이 바뀐 뒤(감액승인·00%이하, 2: 상품 붙은 금융사 "iM캐피탈 (아파트론)>", 3: "▣ 2순위 80% …", 4: "OK저축 : 4순위 65% …"와 첫 줄 "(소개자 / 진행자)", 5: "변경>" 같은 낱말은 금융사 아님, 6: LTV % 없는 "후순위 5,000 / 12.20%") 처음 켤 때 한 번: 진행 금융사와 한도를 메모에서 다시 읽음
    if ((await getSetting("quote_v")) !== "6") {
      try {
        await refreshLenders();
        await refreshQuotes();
        await refreshProofNames();
        await refreshIntroPairs();
        await setSetting("quote_v", "6");
      } catch {
        /* 실패하면 다음에 켤 때 다시 */
      }
    }
    // 진행 상태 = 대시보드에 보이는 보드 칸 (켤 때마다 맞춤)
    await syncStatuses().catch(() => {});
    await go({ kind: "dash" });
    await restoreStickies();
    // PC 켜면 자동 실행(처음 한 번 켜 둠) · 어디서든 단축키
    void startExtras({
      newMemo: () => void newStickyNote(),
      search: async () => {
        if (state.view.kind === "detail") await go({ kind: "list" });
        const s = $<HTMLInputElement>("#search");
        s.focus();
        s.select();
      },
      error: (m) => toast(m, true),
    });
    // 자동 백업: 켠 뒤 15초 뒤, 그 뒤 1시간마다 "이번 주에 백업했는지" 확인 (12-28 숨형: 일주일에 한 번만 실제로 복사)
    const backupTick = () => void backupIfNeeded((m) => toast(m, true));
    window.setTimeout(backupTick, 15000);
    // BNK 조견표가 새 달로 바뀌었는지 (12-31 숨형: 매월 자동). 엑셀을 못 읽으면 조용히 다음에
    const rateTick = async () => {
      const m = await checkNewMonth().catch(() => "");
      if (m) toast(`BNK ${monthLabel(m)}을 읽었습니다`);
    };
    window.setTimeout(rateTick, 8000);
    window.setInterval(rateTick, 3 * 3600000);
    window.setInterval(backupTick, 60 * 60 * 1000);
    // 업데이트는 설정의 [업데이트 확인]을 눌렀을 때만 (12-28 숨형: 저절로 확인하지 않게)
    // 상태가 바뀐 고객의 서류 폴더 옮기기. 돌려주는 값: 옮겼거나 새로 막힌 폴더 수
    // 10초마다 묻는 곳에서는 다시 해 볼 폴더가 있거나 5분이 지났을 때만 (칸을 옮기면 아래 CHANGED에서 바로 함, 12-28)
    let lastFolders = 0;
    const folderTick = async (force: boolean) => {
      if (!force && !folderRetryDue() && Date.now() - lastFolders < 5 * 60 * 1000) return 0;
      lastFolders = Date.now();
      const r = await syncFolders().catch(() => ({ moved: [] as string[], problems: [] as string[] }));
      for (const m of [r.moved.length > 1 ? `서류 폴더 ${r.moved.length}개를 옮겼습니다` : r.moved[0], ...r.problems]) {
        if (!m) continue;
        toast(m, r.problems.includes(m));
        emit("wm-folder-moved", m).catch(() => {});
      }
      return r.moved.length + r.problems.length;
    };
    // 받은 서류 자동 정리: 10초마다 다운로드 폴더 확인. 새로 옮긴 게 있으면 대시보드 새로 그림 (입력 중이면 그대로)
    const fileTick = async (docs = true) => {
      const n = (docs ? await scanDownloads().catch(() => 0) : 0) + (await folderTick(!docs));
      const typing = document.activeElement && $("#content").contains(document.activeElement) && document.activeElement.matches("textarea,input,select,[contenteditable]");
      if (n && state.view.kind === "dash" && !typing) renderDash();
    };
    window.setInterval(() => void fileTick(), 10000);
    // 칸을 옮기면 잠깐 뒤 폴더도 (빠르게 여러 번 옮기면 마지막 칸 기준)
    let ft: number | undefined;
    // 메모가 바뀌면 지금 보고 있는 화면을 새로 그림 (고객 화면은 그대로, 하던 일이 있으면 끝난 뒤에)
    let rt: number | undefined;
    // 관리 창이 숨었거나 내려가 있으면 다시 그리지 않고, 다시 보일 때 한 번만 (12-28 숨형: 스티커를 쓰는 동안 뒤에서 대시보드를 계속 다시 그려 버벅임)
    let stale = false;
    const mainWin = getCurrentWindow();
    const unseen = async () => document.visibilityState === "hidden" || !(await mainWin.isVisible().catch(() => true)) || (await mainWin.isMinimized().catch(() => false));
    const refreshSoon = () => {
      clearTimeout(rt);
      rt = window.setTimeout(async () => {
        if (await unseen()) return void (stale = true);
        if (midWork()) return refreshSoon();
        void refreshView();
      }, 300);
    };
    const catchUp = () => {
      if (!stale) return;
      stale = false;
      refreshSoon();
    };
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && catchUp());
    await mainWin.onFocusChanged(({ payload }) => payload && catchUp()).catch(() => {});
    await listen<{ kind: string; id: number }>(CHANGED, (e) => {
      markChanged(); // 다른 창이 바꿈 → 저장해 둔 읽기 버림
      detailNoteChanged?.(e.payload.kind, e.payload.id);
      refreshSoon();
      clearTimeout(ft);
      ft = window.setTimeout(() => void fileTick(false), 2000);
    });
    await listen<{ id: number }>("wm-open-customer", async (e) => {
      const w = getCurrentWindow();
      await w.unminimize().catch(() => {});
      await w.setFocus().catch(() => {});
      await go({ kind: "detail", id: e.payload.id });
    });
    // 스티커 메모의 [심사의뢰서] (12-29 숨형): 그 고객 화면을 열고 확인 창을 띄움
    await listen<{ id: number }>("wm-open-review", async (e) => {
      const w = getCurrentWindow();
      await w.unminimize().catch(() => {});
      await w.show().catch(() => {});
      await w.setFocus().catch(() => {});
      if (!(state.view.kind === "detail" && state.view.id === e.payload.id)) await go({ kind: "detail", id: e.payload.id });
      document.querySelector<HTMLButtonElement>("#review")?.click();
    });
  } catch (e) {
    $("#content").innerHTML = `<p class="empty">데이터를 열지 못했습니다: ${esc(e)}</p>`;
  }
})();
