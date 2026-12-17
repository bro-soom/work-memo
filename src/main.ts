import {
  openDb,
  listCustomers,
  getCustomer,
  insertCustomer,
  updateCustomer,
  deleteCustomer,
  openCustomerFolder,
  statusCounts,
  baseDir,
  setSetting,
  getSetting,
  listRules,
  saveRule,
  deleteRule,
  reportCustomers,
} from "./db";
import type { Rule } from "./db";
import { reportStatus, autoReport, myStatus, groupByWrapper, kakaoText, summaryText } from "./report";
import { STATUSES, RELATIONS, CHECK_ITEMS, customerNo } from "./types";
import type { Customer, Checklist } from "./types";

type View = { kind: "list" } | { kind: "detail"; id: number } | { kind: "settings" };

const state = {
  view: { kind: "list" } as View,
  query: "",
  status: "",
};

const app = document.querySelector<HTMLDivElement>("#app")!;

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
  setTimeout(() => el.remove(), isError ? 5000 : 2200);
}

/* ---------- 바깥 틀: 왼쪽 메뉴 + 위 검색줄 ---------- */

function shell(): void {
  app.innerHTML = `
    <aside class="side">
      <div class="brand">업무기록 메모<span>시험판</span></div>
      <nav>
        <button class="nav-btn" data-nav="list">고객 목록</button>
        <button class="nav-btn" data-nav="settings">설정</button>
      </nav>
      <div class="side-title">진행 상태</div>
      <div id="status-filter" class="status-filter"></div>
      <div class="side-foot">가짜 데이터로 채워진 시험판입니다</div>
    </aside>
    <section class="main">
      <header class="top">
        <input id="search" type="search" placeholder="이름, 전화 뒷자리, 주소, 메모 내용으로 검색  (Ctrl+F)" autocomplete="off" />
        <button id="new-btn" class="primary">+ 새 고객</button>
      </header>
      <div id="content" class="content"></div>
    </section>`;

  const search = document.querySelector<HTMLInputElement>("#search")!;
  search.value = state.query;
  let t: number | undefined;
  search.addEventListener("input", () => {
    clearTimeout(t);
    t = window.setTimeout(() => {
      state.query = search.value;
      go({ kind: "list" });
    }, 150);
  });
  document.querySelector("#new-btn")!.addEventListener("click", newCustomer);
  document.querySelectorAll<HTMLButtonElement>("[data-nav]").forEach((b) =>
    b.addEventListener("click", () => go({ kind: b.dataset.nav as "list" | "settings" })),
  );
}

async function renderStatusFilter() {
  const counts = await statusCounts();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const box = document.querySelector("#status-filter")!;
  const items = [["", "전체", total] as const, ...STATUSES.map((s) => [s, s, counts[s] ?? 0] as const)];
  box.innerHTML = items
    .map(
      ([v, label, n]) =>
        `<button class="sf ${state.status === v ? "on" : ""}" data-status="${esc(v)}"><span>${esc(label)}</span><b>${n}</b></button>`,
    )
    .join("");
  box.querySelectorAll<HTMLButtonElement>("[data-status]").forEach((b) =>
    b.addEventListener("click", () => {
      state.status = b.dataset.status ?? "";
      go({ kind: "list" });
    }),
  );
  document.querySelectorAll<HTMLButtonElement>("[data-nav]").forEach((b) => {
    b.classList.toggle("on", b.dataset.nav === (state.view.kind === "detail" ? "list" : state.view.kind));
  });
}

async function go(v: View) {
  // 고객 화면을 떠나기 전에 아직 안 저장된 내용을 먼저 저장
  if (flushCurrent) {
    const f = flushCurrent;
    flushCurrent = null;
    await f();
  }
  state.view = v;
  await renderStatusFilter();
  if (v.kind === "list") await renderList();
  else if (v.kind === "detail") await renderDetail(v.id);
  else await renderSettings();
}

/* ---------- 고객 목록 ---------- */

function statusBadge(c: Pick<Customer, "status" | "sub_status">) {
  return `<span class="badge st-${esc(c.status)}">${esc(c.status)}</span>${
    c.sub_status ? `<span class="sub">${esc(c.sub_status)}</span>` : ""
  }`;
}

async function renderList() {
  const rows = await listCustomers(state.query, state.status);
  const content = document.querySelector("#content")!;
  const filterLabel = [state.status && `상태: ${state.status}`, state.query && `검색: "${state.query}"`]
    .filter(Boolean)
    .join(" · ");
  const showReport = !state.query && !state.status;
  content.innerHTML = `
    ${showReport ? '<div id="report"></div>' : ""}
    <div class="list-head">
      <h1>고객 목록 <small>${rows.length}명</small></h1>
      <span class="muted">${esc(filterLabel)}</span>
    </div>
    <div class="table-wrap">
      <table class="list">
        <thead><tr>
          <th>번호</th><th>이름</th><th>진행 상태</th><th>전화</th><th>거래처</th><th>래퍼</th><th>금융사</th><th>반응도</th><th>마지막 연락</th>
        </tr></thead>
        <tbody>
          ${
            rows.length
              ? rows
                  .map(
                    (c) => `<tr data-id="${c.id}" tabindex="0">
              <td class="num">${customerNo(c.id)}</td>
              <td class="name">${esc(c.name) || '<span class="muted">(이름 없음)</span>'}${
                c.provider ? `<div class="muted small">${esc(c.provider)}</div>` : ""
              }</td>
              <td>${statusBadge(c)}</td>
              <td>${esc(c.phone)}</td>
              <td>${esc(c.partner)}</td>
              <td>${esc(c.wrapper)}</td>
              <td>${esc(c.lender)}</td>
              <td>${c.reaction ? "●".repeat(c.reaction) + '<span class="dim">' + "●".repeat(5 - c.reaction) + "</span>" : ""}</td>
              <td>${esc(c.last_contact)}</td>
            </tr>`,
                  )
                  .join("")
              : `<tr><td colspan="9" class="empty">찾는 고객이 없습니다</td></tr>`
          }
        </tbody>
      </table>
    </div>`;
  if (showReport) await renderReport();
  content.querySelectorAll<HTMLTableRowElement>("tr[data-id]").forEach((tr) => {
    const open = () => go({ kind: "detail", id: Number(tr.dataset.id) });
    tr.addEventListener("click", open);
    tr.addEventListener("keydown", (e) => e.key === "Enter" && open());
  });
}

/* ---------- 아침 보고 칸 ---------- */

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
  toast("복사했습니다. 카톡에 붙여 넣으세요");
}

async function renderReport() {
  const box = document.querySelector<HTMLDivElement>("#report");
  if (!box) return;
  const [list, rules, collapsedSetting] = await Promise.all([reportCustomers(), listRules(), getSetting("report_collapsed")]);
  const collapsed = collapsedSetting === "1";
  const groups = groupByWrapper(list);
  const summary = `래퍼 ${groups.length}명 · 고객 ${list.length}명`;
  box.innerHTML = `
    <section class="card report ${collapsed ? "collapsed" : ""}">
      <div class="report-head">
        <button class="fold" id="fold" aria-expanded="${!collapsed}">${collapsed ? "▶" : "▼"} 아침 보고 <small>BNK 직접 진행</small></button>
        <span class="muted">${summary}</span>
        <div class="grow"></div>
        <button class="ghost small" id="copy-all">전체 요약 복사(내 메모용)</button>
      </div>
      ${
        collapsed
          ? ""
          : list.length === 0
            ? `<p class="muted">보고할 고객이 없습니다. 기표 금융사가 BNK이고 서류준비중~기표 상태인 고객이 여기 나옵니다.</p>`
            : `<div class="report-groups">${groups
                .map(
                  ([w, cs], gi) => `<div class="rg">
                  <div class="rg-head"><b>${esc(w)}</b> <small>${cs.length}명</small><div class="grow"></div>
                    <button class="primary small" data-copy="${gi}">카톡 문구 복사</button></div>
                  <table class="rg-table"><thead><tr><th>고객</th><th>내 메모 상태</th><th>거래처 보고 문구</th></tr></thead><tbody>
                  ${cs
                    .map(
                      (c) => `<tr><td><a href="#" data-open="${c.id}">${esc(c.name)}</a></td><td>${esc(myStatus(c))}</td>
                      <td><input data-report="${c.id}" value="${esc(reportStatus(c, rules))}" placeholder="${esc(autoReport(c, rules))}" title="직접 고치면 그 문구로 보냅니다. 지우면 자동 문구로 돌아갑니다" /></td></tr>`,
                    )
                    .join("")}
                  </tbody></table></div>`,
                )
                .join("")}</div>`
      }
    </section>`;

  box.querySelector("#fold")!.addEventListener("click", async () => {
    await setSetting("report_collapsed", collapsed ? "0" : "1");
    renderReport();
  });
  box.querySelector("#copy-all")!.addEventListener("click", () => copyText(summaryText(list)));
  box.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) =>
    b.addEventListener("click", () => copyText(kakaoText(groups[Number(b.dataset.copy)][1], rules))),
  );
  box.querySelectorAll<HTMLAnchorElement>("[data-open]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      go({ kind: "detail", id: Number(a.dataset.open) });
    }),
  );
  box.querySelectorAll<HTMLInputElement>("[data-report]").forEach((inp) => {
    let t: number | undefined;
    inp.addEventListener("input", () => {
      clearTimeout(t);
      t = window.setTimeout(async () => {
        const c = list.find((x) => x.id === Number(inp.dataset.report))!;
        // 자동 문구와 같으면 비워 둬서, 나중에 상태가 바뀌면 자동으로 따라가게 함
        const v = inp.value.trim() === autoReport(c, rules) ? "" : inp.value.trim();
        c.report_text = v;
        await updateCustomer(c.id, { report_text: v });
      }, 400);
    });
  });
}

async function newCustomer() {
  const id = await insertCustomer({ status: "상담", last_contact: new Date().toISOString().slice(0, 10) });
  await go({ kind: "detail", id });
  document.querySelector<HTMLInputElement>('[name="name"]')?.focus();
}

/* ---------- 고객 화면 ---------- */

type Field = { key: keyof Customer; label: string; type?: "text" | "date" | "select" | "rrn"; options?: readonly string[]; wide?: boolean };

const GROUPS: { title: string; fields: Field[] }[] = [
  {
    title: "기본",
    fields: [
      { key: "name", label: "차주" },
      { key: "provider", label: "담보제공자" },
      { key: "rrn", label: "주민번호", type: "rrn" },
      { key: "ownership", label: "소유형태" },
    ],
  },
  {
    title: "연락",
    fields: [
      { key: "phone", label: "전화" },
      { key: "carrier", label: "통신사" },
      { key: "nice", label: "NICE" },
      { key: "kcb", label: "KCB" },
    ],
  },
  {
    title: "영업",
    fields: [
      { key: "partner", label: "거래처" },
      { key: "wrapper", label: "래퍼" },
      { key: "referrer", label: "소개자" },
      { key: "relation", label: "관계", type: "select", options: RELATIONS },
      { key: "last_contact", label: "마지막 연락", type: "date" },
    ],
  },
  {
    title: "진행",
    fields: [
      { key: "received_at", label: "접수일", type: "date" },
      { key: "lender", label: "기표 금융사" },
    ],
  },
  {
    title: "담보물",
    fields: [
      { key: "addr_jibun", label: "지번주소", wide: true },
      { key: "addr_road", label: "도로명주소", wide: true },
      { key: "kb_price", label: "KB시세(만원)" },
      { key: "area", label: "면적" },
      { key: "households", label: "세대수" },
      { key: "built_year", label: "연식" },
    ],
  },
];

function fieldHtml(c: Customer, f: Field): string {
  const v = c[f.key] as string;
  const cls = `field${f.wide ? " wide" : ""}`;
  if (f.type === "select") {
    return `<label class="${cls}"><span>${f.label}</span><select name="${f.key}">${f.options!
      .map((o) => `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${esc(o || "-")}</option>`)
      .join("")}</select></label>`;
  }
  if (f.type === "rrn") {
    return `<label class="${cls}"><span>${f.label}</span><div class="rrn"><input name="${f.key}" type="password" value="${esc(
      v,
    )}" autocomplete="off" /><button type="button" class="ghost small" data-rrn-toggle>보기</button></div></label>`;
  }
  return `<label class="${cls}"><span>${f.label}</span><input name="${f.key}" type="${f.type ?? "text"}" value="${esc(
    v,
  )}" autocomplete="off" /></label>`;
}

async function renderDetail(id: number) {
  const c = await getCustomer(id);
  const content = document.querySelector("#content")!;
  if (!c) {
    content.innerHTML = `<p class="empty">고객을 찾을 수 없습니다.</p>`;
    return;
  }
  let checklist: Checklist = {};
  try {
    checklist = JSON.parse(c.checklist || "{}");
  } catch {
    checklist = {};
  }
  const rules = await listRules();
  const doneCount = CHECK_ITEMS.filter((k) => checklist[k]?.done).length;

  content.innerHTML = `
    <div class="detail">
      <div class="detail-head">
        <button class="ghost" id="back">← 목록</button>
        <h1><span class="no">${customerNo(c.id)}</span> <span id="title-name">${esc(c.name) || "(이름 없음)"}</span></h1>
        <div class="status-edit">
          <select name="status">${STATUSES.map((s) => `<option ${s === c.status ? "selected" : ""}>${s}</option>`).join("")}</select>
          <input name="sub_status" placeholder="내 메모 상태 (예: 직견, 18(금) 기표)" value="${esc(c.sub_status)}" />
          <input name="report_text" title="거래처 보고 문구. 비워 두면 변환 규칙대로 자동" placeholder="보고 문구: ${esc(
            autoReport(c, rules),
          )}" value="${esc(c.report_text)}" />
        </div>
        <span id="saved" class="saved">저장됨</span>
        <div class="grow"></div>
        <button id="folder" class="primary" title="${esc(c.folder_path || "처음 누르면 고객 폴더를 만듭니다")}">서류 폴더 열기</button>
        <button id="del" class="ghost danger">삭제</button>
      </div>
      <div class="detail-body">
        <div class="left">
          ${GROUPS.map(
            (g) => `<section class="card"><h2>${g.title}</h2><div class="grid">
              ${g.fields.map((f) => fieldHtml(c, f)).join("")}
              ${
                g.title === "연락"
                  ? `<div class="field"><span>소통채널</span><div class="chips">
                      <label class="chip"><input type="checkbox" name="ch_sms" ${c.ch_sms ? "checked" : ""}/> 문자</label>
                      <label class="chip"><input type="checkbox" name="ch_kakao" ${c.ch_kakao ? "checked" : ""}/> 카톡</label>
                    </div></div>`
                  : ""
              }
              ${
                g.title === "영업"
                  ? `<div class="field"><span>반응도 (5가 좋음)</span><div class="stars" id="reaction">${[1, 2, 3, 4, 5]
                      .map((n) => `<button type="button" data-r="${n}" class="${n <= c.reaction ? "on" : ""}">${n}</button>`)
                      .join("")}</div></div>`
                  : ""
              }
            </div></section>`,
          ).join("")}
          <p class="muted small">고객 폴더: ${esc(c.folder_path || "아직 없음 (서류 폴더 열기를 누르면 생성)")}<br/>등록 ${esc(
            c.created_at,
          )} · 수정 ${esc(c.updated_at)}</p>
        </div>
        <div class="right">
          <section class="card">
            <h2>체크리스트 <small>${doneCount}/${CHECK_ITEMS.length}</small></h2>
            <div class="checks">
              ${CHECK_ITEMS.map(
                (k) => `<div class="check ${checklist[k]?.done ? "done" : ""}">
                  <label><input type="checkbox" data-check="${esc(k)}" ${checklist[k]?.done ? "checked" : ""}/> ${esc(k)}</label>
                  <input data-check-note="${esc(k)}" placeholder="메모" value="${esc(checklist[k]?.note ?? "")}" />
                </div>`,
              ).join("")}
            </div>
          </section>
          <section class="card memo-card">
            <h2>자유 메모</h2>
            <textarea name="memo" spellcheck="false" placeholder="상담 내용, 견적, 접수 이력 등을 자유롭게 적으세요">${esc(
              c.memo,
            )}</textarea>
          </section>
        </div>
      </div>
    </div>`;

  // 자동 저장
  const saved = document.querySelector<HTMLSpanElement>("#saved")!;
  const pending: Partial<Customer> = {};
  let timer: number | undefined;
  const flush = async () => {
    const patch = { ...pending };
    for (const k of Object.keys(pending)) delete (pending as Record<string, unknown>)[k];
    if (!Object.keys(patch).length) return;
    try {
      await updateCustomer(c.id, patch);
      Object.assign(c, patch);
      saved.textContent = "저장됨";
      saved.classList.remove("busy");
      if ("status" in patch) renderStatusFilter();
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

  content.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name]").forEach((el) => {
    el.addEventListener(el.tagName === "SELECT" || (el as HTMLInputElement).type === "checkbox" ? "change" : "input", () => {
      const key = el.name as keyof Customer;
      const val = (el as HTMLInputElement).type === "checkbox" ? ((el as HTMLInputElement).checked ? 1 : 0) : el.value;
      queue({ [key]: val } as Partial<Customer>);
      if (key === "name") document.querySelector("#title-name")!.textContent = String(val) || "(이름 없음)";
      if (key === "sub_status" || key === "status") {
        const tmp = { ...c, [key]: val } as Customer;
        Object.assign(c, { [key]: val });
        content.querySelector<HTMLInputElement>('[name="report_text"]')!.placeholder = "보고 문구: " + autoReport(tmp, rules);
      }
    });
  });

  const saveChecklist = () => {
    const next: Checklist = {};
    CHECK_ITEMS.forEach((k) => {
      const done = content.querySelector<HTMLInputElement>(`[data-check="${k}"]`)!.checked;
      const note = content.querySelector<HTMLInputElement>(`[data-check-note="${k}"]`)!.value;
      if (done || note) next[k] = { done, note };
      content.querySelector(`[data-check="${k}"]`)!.closest(".check")!.classList.toggle("done", done);
    });
    const h = content.querySelector(".right h2 small")!;
    h.textContent = `${Object.values(next).filter((x) => x.done).length}/${CHECK_ITEMS.length}`;
    queue({ checklist: JSON.stringify(next) });
  };
  content.querySelectorAll("[data-check]").forEach((el) => el.addEventListener("change", saveChecklist));
  content.querySelectorAll("[data-check-note]").forEach((el) => el.addEventListener("input", saveChecklist));

  content.querySelectorAll<HTMLButtonElement>("#reaction [data-r]").forEach((b) =>
    b.addEventListener("click", () => {
      const n = Number(b.dataset.r);
      const val = n === c.reaction ? 0 : n;
      content.querySelectorAll<HTMLButtonElement>("#reaction [data-r]").forEach((x) =>
        x.classList.toggle("on", Number(x.dataset.r) <= val),
      );
      c.reaction = val;
      queue({ reaction: val });
    }),
  );

  content.querySelector<HTMLButtonElement>("[data-rrn-toggle]")?.addEventListener("click", (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const input = btn.previousElementSibling as HTMLInputElement;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.textContent = show ? "가리기" : "보기";
  });

  content.querySelector("#back")!.addEventListener("click", async () => {
    await flush();
    go({ kind: "list" });
  });

  content.querySelector("#folder")!.addEventListener("click", async () => {
    await flush();
    try {
      const fresh = (await getCustomer(c.id))!;
      const path = await openCustomerFolder(fresh);
      c.folder_path = path;
      (content.querySelector("#folder") as HTMLButtonElement).title = path;
      toast("폴더를 열었습니다: " + path);
    } catch (e) {
      toast(String(e), true);
    }
  });

  content.querySelector("#del")!.addEventListener("click", async () => {
    const btn = content.querySelector<HTMLButtonElement>("#del")!;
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
    await deleteCustomer(c.id);
    toast(`${c.name || "고객"} 삭제됨 (서류 폴더는 그대로 둡니다)`);
    flushCurrent = null;
    go({ kind: "list" });
  });
}

let flushCurrent: (() => Promise<void>) | null = null;

/* ---------- 설정 ---------- */

async function renderSettings() {
  const content = document.querySelector("#content")!;
  const dir = await baseDir();
  content.innerHTML = `
    <div class="settings">
      <h1>설정</h1>
      <section class="card">
        <h2>고객 서류 폴더 위치</h2>
        <p class="muted">새 고객의 "서류 폴더 열기"를 처음 누르면 이 위치 아래에 <code>이름_고객번호</code> 폴더가 만들어집니다.
        시험판에서는 실제 고객자료 폴더와 섞이지 않도록 별도 폴더를 씁니다.</p>
        <div class="row"><input id="base" value="${esc(dir)}" /><button id="save-base" class="primary">저장</button></div>
      </section>
      <section class="card">
        <h2>줄임말 → 거래처 보고 문구</h2>
        <p class="muted">고객 화면의 "내 메모 상태"에 왼쪽 말을 쓰면, 아침 보고 카톡 문구에는 오른쪽 말로 바뀌어 들어갑니다.</p>
        <table class="rules"><thead><tr><th>내 메모 상태(줄임말)</th><th>거래처 보고 문구</th><th></th></tr></thead>
          <tbody id="rules-body"></tbody>
          <tfoot><tr>
            <td><input id="new-abbr" placeholder="예: 직견" /></td>
            <td><input id="new-report" placeholder="예: 서류준비중" /></td>
            <td><button id="add-rule" class="primary small">추가</button></td>
          </tr></tfoot>
        </table>
      </section>
      <section class="card">
        <h2>단축키</h2>
        <ul class="keys">
          <li><kbd>Ctrl</kbd>+<kbd>F</kbd> 검색칸으로 이동</li>
          <li><kbd>Ctrl</kbd>+<kbd>N</kbd> 새 고객</li>
          <li><kbd>Esc</kbd> 고객 화면에서 목록으로</li>
        </ul>
      </section>
    </div>`;
  const drawRules = async () => {
    const rules: Rule[] = await listRules();
    const body = content.querySelector("#rules-body")!;
    body.innerHTML = rules.length
      ? rules
          .map(
            (r) => `<tr><td>${esc(r.abbr)}</td><td><input data-rule="${esc(r.abbr)}" value="${esc(r.report)}" /></td>
            <td><button class="ghost small" data-del-rule="${esc(r.abbr)}">삭제</button></td></tr>`,
          )
          .join("")
      : `<tr><td colspan="3" class="muted">규칙이 없습니다</td></tr>`;
    body.querySelectorAll<HTMLInputElement>("[data-rule]").forEach((inp) =>
      inp.addEventListener("change", async () => {
        if (!inp.value.trim()) return toast("보고 문구를 입력해 주세요", true);
        await saveRule(inp.dataset.rule!, inp.value.trim());
        toast("저장했습니다");
      }),
    );
    body.querySelectorAll<HTMLButtonElement>("[data-del-rule]").forEach((b) =>
      b.addEventListener("click", async () => {
        await deleteRule(b.dataset.delRule!);
        drawRules();
      }),
    );
  };
  await drawRules();
  content.querySelector("#add-rule")!.addEventListener("click", async () => {
    const a = content.querySelector<HTMLInputElement>("#new-abbr")!;
    const r = content.querySelector<HTMLInputElement>("#new-report")!;
    if (!a.value.trim() || !r.value.trim()) return toast("두 칸을 모두 입력해 주세요", true);
    await saveRule(a.value.trim(), r.value.trim());
    a.value = "";
    r.value = "";
    drawRules();
    a.focus();
  });

  content.querySelector("#save-base")!.addEventListener("click", async () => {
    const v = content.querySelector<HTMLInputElement>("#base")!.value.trim();
    if (!v) return toast("폴더 위치를 입력해 주세요", true);
    await setSetting("base_dir", v);
    toast("저장했습니다");
  });
}

/* ---------- 단축키 ---------- */

document.addEventListener("keydown", async (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === "f") {
    e.preventDefault();
    const s = document.querySelector<HTMLInputElement>("#search")!;
    s.focus();
    s.select();
  } else if (e.ctrlKey && e.key.toLowerCase() === "n") {
    e.preventDefault();
    await flushCurrent?.();
    newCustomer();
  } else if (e.key === "Escape" && state.view.kind === "detail") {
    await flushCurrent?.();
    go({ kind: "list" });
  }
});

window.addEventListener("beforeunload", () => {
  flushCurrent?.();
});

/* ---------- 시작 ---------- */

(async () => {
  shell();
  try {
    await openDb();
    await go({ kind: "list" });
  } catch (e) {
    document.querySelector("#content")!.innerHTML = `<p class="empty">데이터를 열지 못했습니다: ${esc(e)}</p>`;
  }
})();
