/* 삭제 확인 팝업 (12-29 숨형): 메모·고객을 지울 때 함께 지워지는 것을 알려 실수를 막음.
   지우기 전에 한 번만 묻고, 처음에는 [취소]가 골라져 있음 */
import "./del-ask.css";
import { getCustomer } from "./db";
import { deletePlan, listBoards, notesOfCustomer } from "./notes-db";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Btn<T> = { label: string; value: T; red?: boolean };

function popup<T>(html: string, btns: Btn<T>[]): Promise<T | null> {
  document.querySelector<HTMLElement & { _cancel?: () => void }>(".del-dim")?._cancel?.();
  return new Promise((resolve) => {
    const dim = document.createElement("div") as HTMLDivElement & { _cancel?: () => void };
    dim.className = "del-dim";
    dim.innerHTML = `<div class="del-ask" role="alertdialog" aria-modal="true"><div class="in-body">${html}</div><div class="btns">${btns
      .map((b, i) => `<button data-i="${i}"${b.red ? ` class="red"` : ""}>${esc(b.label)}</button>`)
      .join("")}<button data-no>취소</button></div></div>`;
    const done = (v: T | null) => {
      window.removeEventListener("keydown", onKey, true);
      dim.remove();
      resolve(v);
    };
    // 팝업이 떠 있는 동안 ESC = 취소 (메모 창이 닫히지 않게), 그 밖의 단축키는 뒤로 넘기지 않음
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === "Escape") return done(null);
      if (e.key === "Tab") {
        e.preventDefault();
        const all = [...dim.querySelectorAll("button")];
        const at = all.indexOf(document.activeElement as HTMLButtonElement);
        all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      } else if (!dim.contains(document.activeElement)) e.preventDefault();
    };
    dim._cancel = () => done(null);
    dim.addEventListener("contextmenu", (e) => e.preventDefault());
    dim.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (b) done(b.dataset.i ? btns[Number(b.dataset.i)].value : null);
    });
    window.addEventListener("keydown", onKey, true);
    document.body.appendChild(dim);
    dim.querySelector<HTMLButtonElement>("[data-no]")!.focus();
  });
}

const KEEP = `<p class="foot">휴지통에 30일 보관됩니다.</p>`;

/** 메모를 지우기 전에 물음. "both" = 메모가 안 남는 고객도 함께, "notes" = 메모만, null = 취소 */
export async function askDeleteNotes(ids: number[]): Promise<"both" | "notes" | null> {
  const { last, kept, keptCustomers } = await deletePlan(ids);
  const many = ids.length > 1;
  if (!last.length) {
    const rest = many
      ? keptCustomers
        ? `<p>다른 메모가 남아 있어 고객 ${keptCustomers}명의 정보는 그대로 남습니다.</p>`
        : ""
      : kept
        ? `<p>이 고객의 다른 메모 <b>${kept}개</b>와 고객 정보는 그대로 남습니다.</p>`
        : "";
    const title = many ? `메모 ${ids.length}개를 삭제할까요?` : kept ? "이 메모만 지웁니다" : "이 메모를 삭제할까요?";
    return popup(`<h4>${title}</h4>${rest}${KEEP}`, [{ label: many ? `메모 ${ids.length}개 삭제` : "메모 삭제", value: "notes" as const, red: true }]);
  }
  const html = many
    ? `<h4>메모 ${ids.length}개를 삭제할까요?</h4><p>이 중 <b>고객 ${last.length}명</b>은 남는 메모가 없습니다.<br>고객 정보도 함께 지울까요?</p>
       <div class="what">남는 메모 없음: ${last.length}명${keptCustomers ? `<br>다른 메모가 있어 고객은 남음: ${keptCustomers}명` : ""}</div>${KEEP}`
    : `<h4>마지막 메모입니다</h4><p><b>${esc(last[0].name || "(이름 없음)")}</b> 고객 정보도 함께 지울까요?</p>
       <div class="what">함께 지워짐: 고객 정보 · 대출 한도 · 이력<br>그대로 있음: 서류 폴더</div>${KEEP}`;
  return popup(html, [
    { label: many ? `메모·고객 ${last.length}명 삭제` : "메모·고객 모두 삭제", value: "both" as const, red: true },
    { label: "메모만 삭제", value: "notes" as const },
  ]);
}

/** 고객을 지우기 전에 물음: 함께 지워질 메모를 보여 줌 */
export async function askDeleteCustomer(id: number): Promise<boolean> {
  const [c, notes, boards] = await Promise.all([getCustomer(id), notesOfCustomer(id), listBoards()]);
  const SHOW = 5;
  const lines = notes.slice(0, SHOW).map((n) => {
    const b = boards.find((x) => x.id === n.board_id);
    return `${esc(n.created_at.slice(2, 10).replace(/-/g, "."))} 메모${b ? ` · ${esc(b.title)}` : ""}`;
  });
  if (notes.length > SHOW) lines.push(`외 ${notes.length - SHOW}개`);
  const html = `<h4>${esc(c?.name || "(이름 없음)")} 고객을 삭제할까요?</h4>${
    notes.length ? `<p class="warn">연결된 스티커 메모 ${notes.length}개도 함께 삭제됩니다.</p><div class="what">${lines.join("<br>")}</div>` : `<p>연결된 스티커 메모는 없습니다.</p>`
  }<p class="foot">휴지통에 30일 보관됩니다. 서류 폴더는 그대로 있습니다.</p>`;
  return !!(await popup(html, [{ label: notes.length ? "고객·메모 모두 삭제" : "고객 삭제", value: true, red: true }]));
}
