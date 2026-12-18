import {
  openDb,
  allCustomers,
  listCustomers,
  getCustomer,
  updateCustomer,
  deleteCustomer,
  openCustomerFolder,
  baseDir,
  setSetting,
  getSetting,
  listRules,
  saveRule,
  deleteRule,
  listQuotes,
  addQuote,
  updateQuote,
  deleteQuote,
  listHistory,
  addHistory,
  addHistoryOnce,
  deleteHistory,
} from "./db";
import type { Rule } from "./db";
import { reportStatus, myStatus, convert, isReportTarget, groupByWrapper, kakaoText, summaryText } from "./report";
import {
  STATUSES,
  ACTIVE,
  RELATIONS,
  CHECK_ITEMS,
  customerNo,
  parseChecklist,
  today,
  shortDate,
  daysSince,
} from "./types";
import type { Customer, Checklist } from "./types";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  listBoards,
  createBoard,
  notesOfBoard,
  notesWithoutBoard,
  openNotes,
  createNote,
  noteOfCustomer,
  seedNotesOnce,
  sampleBody,
  firstLine,
  colorOf,
} from "./notes-db";
import { openNoteWindow, openBoardWindow, showAllStickies, notifyChanged, CHANGED } from "./windows";

type View = { kind: "dash" } | { kind: "list" } | { kind: "memos" } | { kind: "detail"; id: number } | { kind: "settings" };

const state = {
  view: { kind: "dash" } as View,
  query: "",
  filter: "전체",
  selWrapper: "",
};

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
  return `<span class="chip st-${esc(status)}">${esc(status)}</span>`;
}

function dots(n: number) {
  return `<span class="dots">${"●".repeat(n)}${"○".repeat(5 - n)}</span>`;
}

function partnerText(c: Customer) {
  if (c.relation === "거래처") return c.partner ? `${c.partner} · 거래처` : "거래처";
  return c.relation || c.partner || "-";
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/* ================= 바깥 틀: 왼쪽 메뉴 + 위 검색줄 ================= */

function shell(): void {
  app.innerHTML = `
    <nav class="side" aria-label="주 메뉴">
      <div class="brand">업무기록 메모</div>
      <button class="nav" data-nav="dash">영업 대시보드</button>
      <button class="nav" data-nav="list">고객 목록</button>
      <button class="nav" data-nav="memos">스티커 메모</button>
      <div class="side-line"></div>
      <button class="nav-new" id="new-btn" title="Ctrl + N">+ 새 고객 메모</button>
      <div class="grow"></div>
      <button class="nav" data-nav="settings">설정</button>
      <div class="side-foot">시험판 · 이 PC에만 저장<br/>폰 동기화는 다음 단계</div>
    </nav>
    <main class="main">
      <div class="top">
        <label for="search">빠른 검색</label>
        <input id="search" type="search" placeholder="이름, 전화 뒷자리, 주소, 거래처, 메모 내용" autocomplete="off" />
        <span class="hint">Ctrl + K</span>
        <span class="pill-warn">시험판 · 가짜 예시 데이터</span>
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

let flushCurrent: (() => Promise<void>) | null = null;

async function go(v: View) {
  // 고객 화면을 떠나기 전에 아직 안 저장된 내용을 먼저 저장
  if (flushCurrent) {
    const f = flushCurrent;
    flushCurrent = null;
    await f();
  }
  state.view = v;
  $$<HTMLButtonElement>("[data-nav]").forEach((b) =>
    b.classList.toggle("on", b.dataset.nav === (v.kind === "detail" ? "list" : v.kind)),
  );
  $("#content").scrollTop = 0;
  if (v.kind === "dash") await renderDash();
  else if (v.kind === "list") await renderList();
  else if (v.kind === "memos") await renderMemos();
  else if (v.kind === "detail") await renderDetail(v.id);
  else await renderSettings();
}

/* ================= 영업 대시보드 ================= */

function callReason(c: Customer): string | null {
  const d = daysSince(c.last_contact);
  if (d === null) return null;
  if (ACTIVE.includes(c.status) && d > 3) return `${c.status} · ${d}일째 소식 없음`;
  if (c.status === "보류" && d > 30) return `보류 · ${d}일째, 재상담 시점`;
  if (!["부결", "기표", "보류"].includes(c.status) && c.reaction >= 3 && d > 14)
    return `반응도 ${c.reaction} · ${d}일째 연락 없음`;
  return null;
}

async function renderDash() {
  const [all, rules, collapsed] = await Promise.all([allCustomers(), listRules(), getSetting("report_collapsed")]);
  const repOpen = collapsed !== "1";
  const now = today();

  const callList = all
    .map((c) => ({ c, why: callReason(c) }))
    .filter((x) => x.why)
    .sort((a, b) => (daysSince(b.c.last_contact) ?? 0) - (daysSince(a.c.last_contact) ?? 0));
  const openChecks: { c: Customer; item: string }[] = [];
  for (const c of all.filter((c) => ACTIVE.includes(c.status))) {
    const ck = parseChecklist(c.checklist);
    for (const k of CHECK_ITEMS) if (!ck[k]?.done) openChecks.push({ c, item: k });
  }
  const active = all.filter((c) => ACTIVE.includes(c.status)).length;
  const month = now.slice(0, 7);
  const monthDone = all.filter((c) => c.status === "기표" && (c.changed_at || c.updated_at).startsWith(month)).length;

  // 아침 보고
  const targets = all.filter(isReportTarget).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const groups = groupByWrapper(targets);
  if (!groups.find(([w]) => w === state.selWrapper)) state.selWrapper = groups[0]?.[0] ?? "";
  const sel = groups.find(([w]) => w === state.selWrapper);
  const changedN = targets.filter((c) => c.changed_at === now).length;
  const kakao = sel ? kakaoText(sel[1], rules) : "보고할 고객이 없습니다.";

  // 거래처별 진행 현황
  const cols: [string, string[]][] = [
    ["상담", ["상담"]],
    ["접수", ["서류준비중", "접수"]],
    ["승인", ["승인"]],
    ["기표", ["기표"]],
    ["부결·보류", ["부결", "보류"]],
  ];
  const byPartner = new Map<string, Customer[]>();
  for (const c of all) {
    const k = c.relation === "거래처" ? c.partner || "(거래처 미입력)" : c.relation || "(관계 미입력)";
    if (!byPartner.has(k)) byPartner.set(k, []);
    byPartner.get(k)!.push(c);
  }

  const ruleText = rules.length
    ? rules.map((r) => `<b>${esc(r.abbr)}</b> → ${esc(r.report)}`).join(", ")
    : "아직 없음";

  $("#content").innerHTML = `
    <section class="page">
      <div class="page-head"><h1>영업 대시보드</h1><span class="muted">${esc(
        new Date().toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" }),
      )}</span></div>
      <div class="stats">
        <div class="stat"><div>오늘 연락할 고객</div><b class="blue">${callList.length}명</b></div>
        <div class="stat"><div>미완료 체크리스트</div><b class="amber">${openChecks.length}건</b></div>
        <div class="stat"><div>진행 중 (서류·접수·승인)</div><b>${active}명</b></div>
        <div class="stat"><div>이번 달 기표</div><b>${monthDone}명</b></div>
      </div>

      <div class="card report">
        <div class="report-head">
          <button class="fold" id="fold" aria-expanded="${repOpen}"><span class="arrow">${repOpen ? "▼" : "▶"}</span>
            <span>아침 보고 · 래퍼별 진행 상황</span></button>
          <span class="pill-dark">BNK 직접 진행</span>
          <span class="muted small">래퍼 ${groups.length}명 · 고객 ${targets.length}명 · 오늘 바뀜 ${changedN}명${
            repOpen ? "" : " (눌러서 펼치기)"
          }</span>
        </div>
        ${
          repOpen
            ? `<div class="report-body">
          <div class="report-left">
            <div class="rep-cols"><span class="c-name">고객</span><span class="c-in">내 메모 상태 (자세히)</span><span class="c-arrow"></span><span class="c-in">거래처 보고 문구 (간단히)</span></div>
            <div class="rep-box">
              ${
                groups.length
                  ? groups
                      .map(
                        ([w, cs]) => `<div class="rep-group ${w === state.selWrapper ? "on" : ""}">
                <button class="rep-pick" data-pick="${esc(w)}"><b>${esc(w)}</b><span class="muted small">고객 ${
                  cs.length
                }명</span><span class="rep-hint">${w === state.selWrapper ? "오른쪽에 표시 중" : "문구 보기"}</span></button>
                ${cs
                  .map(
                    (c) => `<div class="rep-row">
                  <a href="#" class="c-name" data-open="${c.id}">${esc(c.name)}</a>
                  <input class="c-in" data-memo="${c.id}" aria-label="${esc(c.name)} 내 메모 상태" value="${esc(myStatus(c))}" />
                  <span class="c-arrow" aria-hidden="true">→</span>
                  <input class="c-in rep-out" data-rep="${c.id}" aria-label="${esc(c.name)} 거래처 보고 문구" value="${esc(
                    reportStatus(c, rules),
                  )}" />
                  ${c.changed_at === now ? `<span class="pill-new">오늘 바뀜</span>` : ""}
                </div>`,
                  )
                  .join("")}
              </div>`,
                      )
                      .join("")
                  : `<p class="muted pad">보고할 고객이 없습니다. 기표 금융사가 BNK이고 서류준비중~기표 상태인 고객이 여기 나와요.</p>`
              }
            </div>
          </div>
          <div class="report-right">
            <div class="muted"><b class="ink">${esc(state.selWrapper || "-")}</b>에게 보낼 카톡</div>
            <div class="kakao" id="kakao">${esc(kakao)}</div>
            <div class="btn-row">
              <button class="btn-primary" id="copy-one" ${sel ? "" : "disabled"}>이 문구 복사</button>
              <button class="btn" id="copy-all" ${groups.length ? "" : "disabled"}>전체 요약 복사 (내 메모용)</button>
            </div>
            <div id="copy-msg"></div>
            <div class="muted small">복사한 뒤 카톡 대화방에 붙여넣기(Ctrl+V)만 하면 돼요. 복사한 날짜는 고객 접수 이력에 자동으로 남아요.</div>
            <div class="rule-note">자동 변환 규칙: ${ruleText}<br/>규칙은 <a href="#" id="to-settings">설정</a>에서 더 추가할 수 있어요. 변환된 문구도 직접 고칠 수 있어요.</div>
          </div>
        </div>`
            : ""
        }
      </div>

      <div class="two">
        <div class="card grow1">
          <h2>연락할 고객</h2>
          <p class="muted small">반응도 3 이상인데 마지막 연락이 14일 넘은 고객, 진행 중인데 3일 넘게 소식 없는 고객</p>
          <div class="call-list">
            ${
              callList.length
                ? callList
                    .slice(0, 12)
                    .map(
                      ({ c, why }) => `<div class="call-row">
              <button class="rowlink" data-open="${c.id}">${esc(c.name)}</button>
              <span class="muted small">${customerNo(c.id)}</span>${chip(c.status)}
              <span class="muted small push">${esc(why)}</span></div>`,
                    )
                    .join("") + (callList.length > 12 ? `<div class="muted small pad-top">외 ${callList.length - 12}명</div>` : "")
                : `<p class="muted">지금 연락할 고객이 없어요.</p>`
            }
          </div>
        </div>
        <div class="card grow1">
          <h2>미완료 체크리스트</h2>
          <div class="todo">
            ${
              openChecks.length
                ? openChecks
                    .slice(0, 8)
                    .map(
                      ({ c, item }) => `<div class="todo-row"><span class="amber">□</span><span class="grow">${esc(item)}</span>
                <a href="#" class="muted small" data-open="${c.id}">${esc(c.name)} ${customerNo(c.id)}</a></div>`,
                    )
                    .join("") +
                  (openChecks.length > 8 ? `<div class="muted small pad-top">외 ${openChecks.length - 8}건 더 있음</div>` : "")
                : `<p class="muted">진행 중 고객의 체크리스트가 모두 끝났어요.</p>`
            }
          </div>
        </div>
      </div>

      <div class="card">
        <h2>거래처별 진행 현황</h2>
        <div class="scroll-x"><table class="t">
          <thead><tr><th>거래처 / 관계</th>${cols.map(([l]) => `<th>${l}</th>`).join("")}<th>합계</th></tr></thead>
          <tbody>${[...byPartner.entries()]
            .sort((a, b) => b[1].length - a[1].length)
            .map(
              ([p, cs]) =>
                `<tr><th scope="row">${esc(p)}</th>${cols
                  .map(([, ss]) => `<td>${cs.filter((c) => ss.includes(c.status)).length}</td>`)
                  .join("")}<td><b>${cs.length}</b></td></tr>`,
            )
            .join("")}</tbody>
        </table></div>
      </div>
    </section>`;

  const content = $("#content");
  $("#fold").addEventListener("click", async () => {
    await setSetting("report_collapsed", repOpen ? "1" : "0");
    renderDash();
  });
  $$<HTMLElement>("[data-open]", content).forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      go({ kind: "detail", id: Number(a.dataset.open) });
    }),
  );
  $$<HTMLButtonElement>("[data-pick]", content).forEach((b) =>
    b.addEventListener("click", () => {
      state.selWrapper = b.dataset.pick!;
      renderDash();
    }),
  );
  $<HTMLAnchorElement>("#to-settings")?.addEventListener("click", (e) => {
    e.preventDefault();
    go({ kind: "settings" });
  });

  const refreshKakao = () => {
    if (sel) $("#kakao").textContent = kakaoText(sel[1], rules);
  };
  // 내 메모 상태를 바꾸면 보고 문구는 자동 변환으로 돌아감
  $$<HTMLInputElement>("[data-memo]", content).forEach((inp) =>
    inp.addEventListener("change", async () => {
      const c = targets.find((x) => x.id === Number(inp.dataset.memo))!;
      const v = inp.value.trim();
      const patch: Partial<Customer> = { sub_status: v === c.status ? "" : v, report_text: "", changed_at: now };
      Object.assign(c, patch);
      await updateCustomer(c.id, patch);
      $<HTMLInputElement>(`[data-rep="${c.id}"]`).value = reportStatus(c, rules);
      refreshKakao();
      renderDash();
    }),
  );
  $$<HTMLInputElement>("[data-rep]", content).forEach((inp) =>
    inp.addEventListener("change", async () => {
      const c = targets.find((x) => x.id === Number(inp.dataset.rep))!;
      const v = inp.value.trim();
      // 자동 변환과 같으면 비워 둬서, 나중에 상태가 바뀌면 자동으로 따라가게 함
      const patch: Partial<Customer> = { report_text: v === convert(myStatus(c), rules) ? "" : v, changed_at: now };
      Object.assign(c, patch);
      await updateCustomer(c.id, patch);
      refreshKakao();
    }),
  );
  $<HTMLButtonElement>("#copy-one")?.addEventListener("click", async () => {
    if (!sel) return;
    await copyText(kakaoText(sel[1], rules));
    for (const c of sel[1]) await addHistoryOnce(c.id, now, `아침 보고 (${sel[0]}): ${reportStatus(c, rules)}`);
    $("#copy-msg").innerHTML = `<div class="note-blue">${esc(sel[0])}에게 보낼 문구를 복사했어요.</div>`;
  });
  $<HTMLButtonElement>("#copy-all")?.addEventListener("click", async () => {
    await copyText(summaryText(groups));
    $("#copy-msg").innerHTML = `<div class="note-blue">지금 쓰시는 형식(고객명 - 상태 / 래퍼)으로 전체 요약을 복사했어요.</div>`;
  });
}

/* ================= 고객 목록 ================= */

async function renderList() {
  const filter = state.filter === "전체" ? "" : state.filter;
  const rows = await listCustomers(state.query, filter);
  const total = (await allCustomers()).length;
  $("#content").innerHTML = `
    <section class="page">
      <div class="page-head"><h1>고객 목록</h1><span class="muted">전체 ${total}명 중 ${rows.length}명 표시${
        state.query ? ` · 검색 "${esc(state.query)}"` : ""
      }</span></div>
      <div class="filters">${["전체", ...STATUSES]
        .map((s) => `<button class="filter ${state.filter === s ? "on" : ""}" data-filter="${s}">${s}</button>`)
        .join("")}</div>
      <div class="card flush scroll-x">
        <table class="t list">
          <thead><tr><th style="width:10%">고객번호</th><th style="width:12%">이름</th><th style="width:17%">거래처 / 관계</th><th style="width:14%">진행 상태</th><th style="width:13%">반응도</th><th style="width:11%">마지막 연락</th><th>담보물</th></tr></thead>
          <tbody>${
            rows.length
              ? rows
                  .map((c) => {
                    const d = daysSince(c.last_contact);
                    return `<tr data-row="${c.id}">
              <td class="muted">${customerNo(c.id)}</td>
              <td><button class="rowlink" data-open="${c.id}">${esc(c.name) || "(이름 없음)"}</button></td>
              <td>${esc(partnerText(c))}</td>
              <td>${chip(c.status)}${c.sub_status ? ` <span class="muted small">${esc(c.sub_status)}</span>` : ""}</td>
              <td>${dots(c.reaction)} <span class="muted small">${c.reaction || ""}</span></td>
              <td class="${d !== null && d > 30 ? "late" : ""}">${esc(shortDate(c.last_contact))}</td>
              <td class="ink2">${esc(c.addr_jibun || c.addr_road)}</td>
            </tr>`;
                  })
                  .join("")
              : `<tr><td colspan="7" class="empty">찾는 고객이 없습니다</td></tr>`
          }</tbody>
        </table>
      </div>
      <p class="muted small">같은 이름이 여러 명이어도 고객번호로 구분됩니다. 빨간 날짜는 마지막 연락이 30일 넘은 고객이에요.</p>
    </section>`;
  $$<HTMLButtonElement>("[data-filter]").forEach((b) =>
    b.addEventListener("click", () => {
      state.filter = b.dataset.filter!;
      renderList();
    }),
  );
  // 줄 어디를 눌러도 고객 화면으로
  $$<HTMLTableRowElement>("[data-row]").forEach((tr) =>
    tr.addEventListener("click", () => go({ kind: "detail", id: Number(tr.dataset.row) })),
  );
}

/* ================= 스티커 메모 관리 ================= */

async function newStickyNote() {
  const nid = await createNote({});
  notifyChanged("all");
  await openNoteWindow(nid);
}

async function renderMemos() {
  const boards = await listBoards();
  const counts = await Promise.all(boards.map((b) => notesOfBoard(b.id)));
  const loose = await notesWithoutBoard();
  $("#content").innerHTML = `
    <section class="page">
      <div class="page-head"><h1>스티커 메모</h1><span class="muted">목록 ${boards.length}개 · 목록 없는 메모 ${loose.length}개</span></div>
      <div class="card">
        <div class="memo-actions">
          <button class="btn-primary" id="m-new">+ 새 고객 메모</button>
          <input id="m-board-name" placeholder="새 목록 이름 (예: 신용조회 중)" />
          <button class="btn" id="m-new-board">+ 새 목록</button>
          <div class="grow"></div>
          <button class="btn" id="m-front">열린 메모 모두 앞으로</button>
        </div>
        <p class="muted small" style="margin:10px 0 0">
          메모 첫 줄에 <b>태그] 이름 (소유자) 생년월일 단독소유 (거래처)</b> 순서로 쓰면 고객 목록·대시보드에 자동으로 정리됩니다.
          □ 줄을 두 번 누르면 ▣ 로 바뀝니다. 목록 메모의 고객 줄을 다른 목록 창으로 끌거나, 오른쪽 클릭으로 옮기면 상태가 바뀝니다.
        </p>
      </div>
      <div class="card flush">
        <table class="t">
          <thead><tr><th style="width:30%">목록</th><th style="width:16%">진행 상태</th><th style="width:12%">고객 수</th><th>바탕화면</th></tr></thead>
          <tbody>${
            boards.length
              ? boards
                  .map(
                    (b, i) => `<tr>
              <td><span class="swatch-dot" style="background:${colorOf(b.color).bar}"></span>${esc(b.title)}</td>
              <td>${b.status ? chip(b.status) : `<span class="muted small">지정 안 함</span>`}</td>
              <td>${counts[i].length}명</td>
              <td><button class="mini" data-open-board="${b.id}">${b.is_open ? "앞으로 보이기" : "띄우기"}</button></td>
            </tr>`,
                  )
                  .join("")
              : `<tr><td colspan="4" class="empty">목록이 없습니다. 위에서 새 목록을 만드세요.</td></tr>`
          }</tbody>
        </table>
      </div>
      <div class="card flush">
        <div class="card-head" style="padding:12px 14px 0"><h2>목록 없는 메모</h2></div>
        <table class="t">
          <tbody>${
            loose.length
              ? loose
                  .map(
                    (n) => `<tr>
              <td>${esc(firstLine(n.body)) || `<span class="muted">(빈 메모)</span>`}</td>
              <td class="muted small" style="width:20%">${esc(n.updated_at.slice(0, 16))}</td>
              <td style="width:16%"><button class="mini" data-open-note="${n.id}">띄우기</button></td>
            </tr>`,
                  )
                  .join("")
              : `<tr><td class="empty">없습니다</td></tr>`
          }</tbody>
        </table>
      </div>
    </section>`;
  $("#m-new").addEventListener("click", newStickyNote);
  const addBoard = async () => {
    const name = $<HTMLInputElement>("#m-board-name").value.trim();
    if (!name) {
      toast("목록 이름을 먼저 쓰세요", true);
      $<HTMLInputElement>("#m-board-name").focus();
      return;
    }
    const id = await createBoard(name);
    notifyChanged("all");
    await openBoardWindow(id);
    await renderMemos();
  };
  $("#m-new-board").addEventListener("click", addBoard);
  $("#m-board-name").addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Enter") addBoard();
  });
  $("#m-front").addEventListener("click", async () => {
    const n = await showAllStickies();
    toast(n ? `메모 ${n}개를 앞으로 가져왔습니다` : "열린 메모가 없습니다");
  });
  $$<HTMLButtonElement>("[data-open-board]").forEach((b) =>
    b.addEventListener("click", async () => {
      await openBoardWindow(Number(b.dataset.openBoard));
      setTimeout(renderMemos, 300);
    }),
  );
  $$<HTMLButtonElement>("[data-open-note]").forEach((b) =>
    b.addEventListener("click", () => openNoteWindow(Number(b.dataset.openNote))),
  );
}

/** 프로그램을 켤 때: 지난번에 띄워 둔 목록·메모를 같은 자리에 다시 띄움 */
async function restoreStickies() {
  const first = await seedNotesOnce(await allCustomers());
  for (const b of await listBoards()) if (first || b.is_open) await openBoardWindow(b.id);
  for (const n of await openNotes()) await openNoteWindow(n.id);
}


/* ================= 고객 상세 ================= */

type Field = { key: keyof Customer; label: string; type?: "date" | "select" | "rrn"; options?: readonly string[]; wide?: boolean };

function fieldRow(c: Customer, f: Field): string {
  const v = c[f.key] as string;
  let input: string;
  if (f.type === "select") {
    input = `<select name="${f.key}">${f
      .options!.map((o) => `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${esc(o || "-")}</option>`)
      .join("")}</select>`;
  } else if (f.type === "rrn") {
    input = `<div class="rrn"><input name="${f.key}" type="password" value="${esc(
      v,
    )}" autocomplete="off" /><button type="button" class="mini" data-rrn-toggle>보기</button></div>`;
  } else {
    input = `<input name="${f.key}" type="${f.type ?? "text"}" value="${esc(v)}" autocomplete="off" />`;
  }
  return `<dt>${f.label}</dt><dd${f.wide ? ' class="wide"' : ""}>${input}</dd>`;
}

const BASIC: Field[] = [
  { key: "name", label: "차주" },
  { key: "provider", label: "담보제공자" },
  { key: "rrn", label: "주민번호", type: "rrn" },
  { key: "phone", label: "전화" },
  { key: "carrier", label: "통신사" },
];
const SALES: Field[] = [
  { key: "relation", label: "관계", type: "select", options: RELATIONS },
  { key: "partner", label: "거래처" },
  { key: "wrapper", label: "래퍼" },
  { key: "referrer", label: "소개자" },
  { key: "lender", label: "기표금융사" },
  { key: "received_at", label: "접수일", type: "date" },
];
const PROPERTY: Field[] = [
  { key: "addr_jibun", label: "지번주소", wide: true },
  { key: "addr_road", label: "도로명주소", wide: true },
  { key: "kb_price", label: "KB시세(만)" },
  { key: "area", label: "면적" },
  { key: "households", label: "세대수" },
  { key: "built_year", label: "연식" },
  { key: "recent_trade", label: "최근 실거래" },
  { key: "ownership", label: "소유형태" },
  { key: "existing_loans", label: "기존 대출", wide: true },
];

async function renderDetail(id: number) {
  const c = await getCustomer(id);
  const content = $("#content");
  if (!c) {
    content.innerHTML = `<p class="empty">고객을 찾을 수 없습니다.</p>`;
    return;
  }
  const [rules, quotes, history] = await Promise.all([listRules(), listQuotes(id), listHistory(id)]);
  const checklist: Checklist = parseChecklist(c.checklist);
  const doneN = CHECK_ITEMS.filter((k) => checklist[k]?.done).length;

  content.innerHTML = `
    <section class="page">
      <div class="card head-card">
        <div class="head-main">
          <div class="head-line">
            <button class="mini" id="back" title="목록으로 (Esc)">← 목록</button>
            <h1 id="title-name">${esc(c.name) || "(이름 없음)"}</h1>
            <span class="muted">${customerNo(c.id)}</span>
            <select name="status" class="status-select st-${esc(c.status)}">${STATUSES.map(
              (s) => `<option ${s === c.status ? "selected" : ""}>${s}</option>`,
            ).join("")}</select>
            <input name="tag" class="tag-input" placeholder="태그" value="${esc(c.tag)}" />
          </div>
          <div class="muted head-sub">${esc(partnerText(c))} · 반응도 ${dots(c.reaction)} ${c.reaction || "-"} · 마지막 연락 <span id="last-contact">${esc(
            shortDate(c.last_contact) || "-",
          )}</span></div>
          <div class="head-status">
            <label>내 메모 상태 <input name="sub_status" placeholder="예: 직견, 18(금) 기표" value="${esc(c.sub_status)}" /></label>
            <span aria-hidden="true">→</span>
            <label>거래처 보고 문구 <input name="report_text" placeholder="${esc(
              convert(myStatus(c), rules),
            )}" value="${esc(c.report_text)}" title="비워 두면 변환 규칙대로 자동" /></label>
            <span id="saved" class="saved">저장됨</span>
          </div>
        </div>
        <button class="btn-primary" id="open-note" title="이 고객의 스티커 메모를 바탕화면에 띄웁니다">메모 열기</button>
        <button class="btn" id="folder" title="${esc(c.folder_path || "처음 누르면 고객 폴더를 만듭니다")}">서류 폴더 열기</button>
        <button class="btn" id="called">오늘 연락함 기록</button>
        <button class="btn danger" id="del">삭제</button>
      </div>

      <div class="detail-body">
        <div class="detail-left">
          <div class="two-eq">
            <div class="card">
              <h2>기본 · 연락</h2>
              <dl class="form">${BASIC.map((f) => fieldRow(c, f)).join("")}
                <dt>소통</dt><dd class="inline">
                  <label><input type="checkbox" name="ch_sms" ${c.ch_sms ? "checked" : ""}/> 문자</label>
                  <label><input type="checkbox" name="ch_kakao" ${c.ch_kakao ? "checked" : ""}/> 카톡</label></dd>
                ${fieldRow(c, { key: "nice", label: "NICE 점수" })}${fieldRow(c, { key: "kcb", label: "KCB 점수" })}
              </dl>
            </div>
            <div class="card">
              <h2>영업</h2>
              <dl class="form">${SALES.map((f) => fieldRow(c, f)).join("")}
                <dt>반응도</dt><dd><div class="stars" id="reaction">${[1, 2, 3, 4, 5]
                  .map((n) => `<button type="button" data-r="${n}" class="${n <= c.reaction ? "on" : ""}">${n}</button>`)
                  .join("")}</div></dd>
                <dt>서류 폴더</dt><dd class="path" id="folder-path">${esc(c.folder_path || "아직 없음 (서류 폴더 열기를 누르면 생성)")}</dd>
              </dl>
            </div>
          </div>
          <div class="card">
            <h2>담보물 · 기존 대출</h2>
            <dl class="form pairs">${PROPERTY.map((f) => fieldRow(c, f)).join("")}</dl>
          </div>
          <div class="card">
            <div class="card-head"><h2>상품 견적</h2><button class="mini" id="add-quote">+ 줄 추가</button></div>
            <div class="scroll-x"><table class="t quotes">
              <thead><tr><th style="width:22%">금융사</th><th>순위</th><th>LTV</th><th>한도</th><th>가용</th><th>금리</th><th style="width:36px"></th></tr></thead>
              <tbody>${
                quotes.length
                  ? quotes
                      .map(
                        (q) => `<tr>${(["lender", "rank", "ltv", "limit_amt", "available", "rate"] as const)
                          .map((k) => `<td><input data-q="${q.id}" data-col="${k}" value="${esc(q[k])}" /></td>`)
                          .join("")}<td><button class="x" data-del-q="${q.id}" aria-label="견적 줄 삭제">×</button></td></tr>`,
                      )
                      .join("")
                  : `<tr><td colspan="7" class="muted">견적이 없어요. "+ 줄 추가"를 누르세요.</td></tr>`
              }</tbody>
            </table></div>
          </div>
          <div class="card">
            <h2>접수 이력</h2>
            <div class="hist-add"><input type="date" id="h-date" value="${today()}" /><input id="h-text" placeholder="예: 접수 > BNK, 서류 보완 요청" /><button class="mini" id="h-add">추가</button></div>
            <ol class="hist">${history
              .map(
                (h) => `<li><span class="muted">${esc(shortDate(h.date))}</span><span class="grow">${esc(
                  h.text,
                )}</span><button class="x" data-del-h="${h.id}" aria-label="이력 삭제">×</button></li>`,
              )
              .join("")}</ol>
          </div>
          <p class="muted small">등록 ${esc(c.created_at)} · 수정 ${esc(c.updated_at)}</p>
        </div>

        <div class="detail-right">
          <div class="card">
            <div class="card-head"><h2>체크리스트</h2><span class="muted small" id="done-text">${doneN} / ${CHECK_ITEMS.length} 완료 · 눌러서 바꾸기</span></div>
            <div class="checks">${CHECK_ITEMS.map(
              (k) => `<div class="check">
                <button class="check-btn" data-check="${esc(k)}" aria-pressed="${!!checklist[k]?.done}">
                  <span class="box ${checklist[k]?.done ? "on" : ""}">${checklist[k]?.done ? "▣" : "□"}</span><span>${esc(k)}</span></button>
                <input data-check-note="${esc(k)}" placeholder="메모" value="${esc(checklist[k]?.note ?? "")}" />
              </div>`,
            ).join("")}</div>
          </div>
          <div class="card memo-card">
            <label for="memo" class="h2">자유 메모</label>
            <textarea id="memo" name="memo" spellcheck="false">${esc(c.memo)}</textarea>
            <div class="muted small">지금처럼 자유롭게 쓰면 되고, 저장은 자동이에요. 메모 안 글자도 검색됩니다.</div>
          </div>
        </div>
      </div>
    </section>`;

  /* --- 자동 저장 --- */
  const saved = $("#saved");
  const pending: Partial<Customer> = {};
  let timer: number | undefined;
  const flush = async () => {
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
    timer = window.setTimeout(flush, 500);
  };
  flushCurrent = flush;

  $$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name]", content).forEach((el) => {
    const isToggle = el.tagName === "SELECT" || (el as HTMLInputElement).type === "checkbox";
    el.addEventListener(isToggle ? "change" : "input", () => {
      const key = el.name as keyof Customer;
      const val = (el as HTMLInputElement).type === "checkbox" ? ((el as HTMLInputElement).checked ? 1 : 0) : el.value;
      const patch = { [key]: val } as Partial<Customer>;
      if (key === "status" || key === "sub_status" || key === "report_text") patch.changed_at = today();
      queue(patch);
      if (key === "name") $("#title-name").textContent = String(val) || "(이름 없음)";
      if (key === "status") el.className = `status-select st-${val}`;
      if (key === "sub_status" || key === "status") {
        const tmp = { ...c, ...pending } as Customer;
        $<HTMLInputElement>('[name="report_text"]').placeholder = convert(myStatus(tmp), rules);
      }
    });
  });

  /* --- 체크리스트 --- */
  const saveChecklist = () => {
    const next: Checklist = {};
    for (const k of CHECK_ITEMS) {
      const done = $(`[data-check="${k}"]`, content).getAttribute("aria-pressed") === "true";
      const note = $<HTMLInputElement>(`[data-check-note="${k}"]`, content).value;
      if (done || note) next[k] = { done, note };
    }
    $("#done-text").textContent = `${Object.values(next).filter((x) => x.done).length} / ${CHECK_ITEMS.length} 완료 · 눌러서 바꾸기`;
    queue({ checklist: JSON.stringify(next) });
  };
  $$<HTMLButtonElement>("[data-check]", content).forEach((b) =>
    b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(on));
      const box = $(".box", b);
      box.textContent = on ? "▣" : "□";
      box.classList.toggle("on", on);
      saveChecklist();
    }),
  );
  $$("[data-check-note]", content).forEach((el) => el.addEventListener("input", saveChecklist));

  /* --- 반응도 --- */
  $$<HTMLButtonElement>("#reaction [data-r]", content).forEach((b) =>
    b.addEventListener("click", () => {
      const n = Number(b.dataset.r);
      const val = n === c.reaction ? 0 : n;
      $$<HTMLButtonElement>("#reaction [data-r]", content).forEach((x) =>
        x.classList.toggle("on", Number(x.dataset.r) <= val),
      );
      c.reaction = val;
      queue({ reaction: val });
    }),
  );

  /* --- 주민번호 보기/가리기 --- */
  $<HTMLButtonElement>("[data-rrn-toggle]", content).addEventListener("click", (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const input = btn.previousElementSibling as HTMLInputElement;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.textContent = show ? "가리기" : "보기";
  });

  /* --- 견적 --- */
  $("#add-quote").addEventListener("click", async () => {
    await flush();
    await addQuote(c.id);
    await renderDetail(c.id);
  });
  $$<HTMLInputElement>("[data-q]", content).forEach((inp) => {
    let t: number | undefined;
    inp.addEventListener("input", () => {
      clearTimeout(t);
      t = window.setTimeout(() => updateQuote(Number(inp.dataset.q), inp.dataset.col!, inp.value), 400);
    });
  });
  $$<HTMLButtonElement>("[data-del-q]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      await flush();
      await deleteQuote(Number(b.dataset.delQ));
      await renderDetail(c.id);
    }),
  );

  /* --- 접수 이력 --- */
  const addH = async () => {
    const text = $<HTMLInputElement>("#h-text").value.trim();
    const date = $<HTMLInputElement>("#h-date").value || today();
    if (!text) return toast("내용을 입력해 주세요", true);
    await flush();
    await addHistory(c.id, date, text);
    await renderDetail(c.id);
  };
  $("#h-add").addEventListener("click", addH);
  $("#h-text").addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && addH());
  $$<HTMLButtonElement>("[data-del-h]", content).forEach((b) =>
    b.addEventListener("click", async () => {
      await flush();
      await deleteHistory(Number(b.dataset.delH));
      await renderDetail(c.id);
    }),
  );

  /* --- 버튼들 --- */
  $("#back").addEventListener("click", () => go({ kind: "list" }));

  $("#called").addEventListener("click", async () => {
    await flush();
    await updateCustomer(c.id, { last_contact: today() });
    c.last_contact = today();
    $("#last-contact").textContent = shortDate(today());
    toast("마지막 연락일을 오늘로 바꿨어요. 대시보드 연락 목록에서 빠집니다.");
  });

  $("#open-note").addEventListener("click", async () => {
    await flush();
    let n = await noteOfCustomer(c.id);
    if (!n) {
      const fresh = (await getCustomer(c.id))!;
      const nid = await createNote({ customer_id: c.id, body: sampleBody(fresh, await listQuotes(c.id), await listHistory(c.id)) });
      notifyChanged("all");
      await openNoteWindow(nid);
      toast("고객 정보로 새 메모를 만들어 띄웠습니다");
      return;
    }
    await openNoteWindow(n.id);
  });

  $("#folder").addEventListener("click", async () => {
    await flush();
    try {
      const fresh = (await getCustomer(c.id))!;
      const path = await openCustomerFolder(fresh);
      c.folder_path = path;
      $("#folder").title = path;
      $("#folder-path").textContent = path;
      toast("폴더를 열었습니다: " + path);
    } catch (e) {
      toast(String(e), true);
    }
  });

  $("#del").addEventListener("click", async () => {
    const btn = $<HTMLButtonElement>("#del");
    if (btn.dataset.armed !== "1") {
      btn.dataset.armed = "1";
      btn.textContent = "한 번 더 누르면 삭제";
      setTimeout(() => {
        btn.dataset.armed = "";
        btn.textContent = "삭제";
      }, 3000);
      return;
    }
    clearTimeout(timer);
    flushCurrent = null;
    await deleteCustomer(c.id);
    toast(`${c.name || "고객"} 삭제됨 (서류 폴더는 그대로 둡니다)`);
    go({ kind: "list" });
  });
}

/* ================= 설정 ================= */

async function renderSettings() {
  const content = $("#content");
  const dir = await baseDir();
  content.innerHTML = `
    <section class="page narrow">
      <div class="page-head"><h1>설정</h1></div>
      <div class="card">
        <h2>줄임말 → 거래처 보고 문구</h2>
        <p class="muted">고객의 "내 메모 상태"에 왼쪽 말이 들어 있으면, 아침 보고 카톡 문구에서는 오른쪽 말로 바뀌어 들어갑니다.</p>
        <table class="t rules"><thead><tr><th>내 메모 상태(줄임말)</th><th>거래처 보고 문구</th><th style="width:70px"></th></tr></thead>
          <tbody id="rules-body"></tbody>
          <tfoot><tr>
            <td><input id="new-abbr" placeholder="예: 직견" /></td>
            <td><input id="new-report" placeholder="예: 서류준비중" /></td>
            <td><button id="add-rule" class="btn-primary small">추가</button></td>
          </tr></tfoot>
        </table>
      </div>
      <div class="card">
        <h2>메모 글꼴</h2>
        <p class="muted">바탕화면 메모와 목록 메모에 쓸 글꼴입니다. 이 PC에 설치된 글꼴 중에서 고르면 열려 있는 메모에 바로 적용됩니다.</p>
        <div class="row font-row">
          <input id="font-filter" placeholder="글꼴 이름 찾기 (예: 나눔, 맑은)" />
          <select id="font-select" size="8"></select>
          <label>크기 <select id="font-size">${[11, 12, 13, 14, 15, 16, 17, 18, 20]
            .map((n) => `<option value="${n}">${n}</option>`)
            .join("")}</select></label>
        </div>
        <div id="font-preview" class="font-preview">견] 홍길동 (소유자) 800101-1 단독소유 (거래처)<br/>▣ 대지권  □ 전입세대원  가나다 ABC 0123</div>
      </div>
      <div class="card">
        <h2>고객 서류 폴더 위치</h2>
        <p class="muted">"서류 폴더 열기"를 처음 누르면 이 위치 아래에 <code>이름_고객번호</code> 폴더(예: 홍길동_C-0001)가 만들어집니다.
        시험판에서는 실제 고객자료 폴더와 섞이지 않도록 별도 폴더를 씁니다.</p>
        <div class="row"><input id="base" value="${esc(dir)}" /><button id="save-base" class="btn-primary">저장</button></div>
      </div>
      <div class="card">
        <h2>단축키</h2>
        <ul class="keys">
          <li><kbd>Ctrl</kbd> + <kbd>K</kbd> 빠른 검색</li>
          <li><kbd>Ctrl</kbd> + <kbd>N</kbd> 새 고객 등록</li>
          <li><kbd>Esc</kbd> 고객 화면에서 목록으로</li>
        </ul>
      </div>
    </section>`;

  const drawRules = async () => {
    const rules: Rule[] = await listRules();
    const body = $("#rules-body");
    body.innerHTML = rules.length
      ? rules
          .map(
            (r) => `<tr><td>${esc(r.abbr)}</td><td><input data-rule="${esc(r.abbr)}" value="${esc(r.report)}" /></td>
            <td><button class="mini" data-del-rule="${esc(r.abbr)}">삭제</button></td></tr>`,
          )
          .join("")
      : `<tr><td colspan="3" class="muted">규칙이 없습니다</td></tr>`;
    $$<HTMLInputElement>("[data-rule]", body).forEach((inp) =>
      inp.addEventListener("change", async () => {
        if (!inp.value.trim()) return toast("보고 문구를 입력해 주세요", true);
        await saveRule(inp.dataset.rule!, inp.value.trim());
        toast("저장했습니다");
      }),
    );
    $$<HTMLButtonElement>("[data-del-rule]", body).forEach((b) =>
      b.addEventListener("click", async () => {
        await deleteRule(b.dataset.delRule!);
        drawRules();
      }),
    );
  };
  await drawRules();

  // 메모 글꼴
  const fontSel = $<HTMLSelectElement>("#font-select");
  const sizeSel = $<HTMLSelectElement>("#font-size");
  const preview = $("#font-preview");
  let fonts: string[] = [];
  try {
    fonts = await invoke<string[]>("list_fonts");
  } catch {
    fonts = [];
  }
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
  drawFonts("");
  const showPreview = () => {
    preview.style.fontFamily = fontSel.value ? `"${fontSel.value}", "Malgun Gothic", sans-serif` : "";
    preview.style.fontSize = sizeSel.value + "px";
  };
  showPreview();
  $<HTMLInputElement>("#font-filter").addEventListener("input", (e) => drawFonts((e.target as HTMLInputElement).value.trim()));
  const saveFont = async () => {
    showPreview();
    await setSetting("memo_font", fontSel.value);
    await setSetting("memo_font_size", sizeSel.value);
    notifyChanged("font");
  };
  fontSel.addEventListener("change", saveFont);
  sizeSel.addEventListener("change", saveFont);
  const addRule = async () => {
    const a = $<HTMLInputElement>("#new-abbr");
    const r = $<HTMLInputElement>("#new-report");
    if (!a.value.trim() || !r.value.trim()) return toast("두 칸을 모두 입력해 주세요", true);
    await saveRule(a.value.trim(), r.value.trim());
    a.value = "";
    r.value = "";
    await drawRules();

  // 메모 글꼴
  const fontSel = $<HTMLSelectElement>("#font-select");
  const sizeSel = $<HTMLSelectElement>("#font-size");
  const preview = $("#font-preview");
  let fonts: string[] = [];
  try {
    fonts = await invoke<string[]>("list_fonts");
  } catch {
    fonts = [];
  }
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
  drawFonts("");
  const showPreview = () => {
    preview.style.fontFamily = fontSel.value ? `"${fontSel.value}", "Malgun Gothic", sans-serif` : "";
    preview.style.fontSize = sizeSel.value + "px";
  };
  showPreview();
  $<HTMLInputElement>("#font-filter").addEventListener("input", (e) => drawFonts((e.target as HTMLInputElement).value.trim()));
  const saveFont = async () => {
    showPreview();
    await setSetting("memo_font", fontSel.value);
    await setSetting("memo_font_size", sizeSel.value);
    notifyChanged("font");
  };
  fontSel.addEventListener("change", saveFont);
  sizeSel.addEventListener("change", saveFont);
    a.focus();
  };
  $("#add-rule").addEventListener("click", addRule);
  $("#new-report").addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && addRule());
  $("#save-base").addEventListener("click", async () => {
    const v = $<HTMLInputElement>("#base").value.trim();
    if (!v) return toast("폴더 위치를 입력해 주세요", true);
    await setSetting("base_dir", v);
    toast("저장했습니다");
  });
}

/* ================= 단축키 ================= */

document.addEventListener("keydown", async (e) => {
  const k = e.key.toLowerCase();
  if (e.ctrlKey && (k === "k" || k === "f")) {
    e.preventDefault();
    const s = $<HTMLInputElement>("#search");
    s.focus();
    s.select();
  } else if (e.ctrlKey && k === "n") {
    e.preventDefault();
    newStickyNote();
  } else if (e.key === "Escape" && state.view.kind === "detail") {
    go({ kind: "list" });
  }
});

window.addEventListener("beforeunload", () => {
  flushCurrent?.();
});

/* ================= 시작 ================= */

(async () => {
  shell();
  try {
    await openDb();
    await go({ kind: "dash" });
    await restoreStickies();
    // 메모가 바뀌면 지금 보고 있는 화면을 새로 그림 (고객 화면에서 입력 중일 때는 그대로)
    let rt: number | undefined;
    await listen(CHANGED, () => {
      clearTimeout(rt);
      rt = window.setTimeout(() => {
        if (state.view.kind !== "detail" && state.view.kind !== "settings") go(state.view);
      }, 300);
    });
    await listen<{ id: number }>("wm-open-customer", async (e) => {
      const w = getCurrentWindow();
      await w.unminimize().catch(() => {});
      await w.setFocus().catch(() => {});
      await go({ kind: "detail", id: e.payload.id });
    });
  } catch (e) {
    $("#content").innerHTML = `<p class="empty">데이터를 열지 못했습니다: ${esc(e)}</p>`;
  }
})();
