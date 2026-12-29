/* 메모별 이전 내용 보기·되살리기 (12-29 숨형). 기록은 DB 방아쇠(017_note_prev.sql)가 하므로 쓰는 속도에는 손대지 않음 */
import { getDb } from "./db";
import { mdLabel } from "./schedule";

interface Prev {
  id: number;
  body: string;
  written_at: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const when = (s: string) => (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? `${mdLabel(s.slice(0, 10))} ${s.slice(11, 16)}` : "시각 모름");

/** 되살리기 전에 지금 내용도 이전 내용으로 남김 → 잘못 되살려도 다시 돌아올 수 있음 */
async function keepNow(noteId: number, body: string): Promise<void> {
  if (!body.trim()) return;
  await getDb().execute("INSERT INTO note_prev (note_id, body, written_at) SELECT id, $1, updated_at FROM notes WHERE id = $2", [body, noteId]);
}

/** box 안에 이전 내용 창을 겹쳐 띄움. now = 지금 메모 글, apply = 고른 내용을 메모에 넣고 저장 */
export async function openPrev(box: HTMLElement, noteId: number, now: string, apply: (body: string) => Promise<void>): Promise<void> {
  box.querySelector(".s-prev")?.remove();
  const rows = (await getDb().select<Prev[]>("SELECT id, body, written_at FROM note_prev WHERE note_id = $1 ORDER BY id DESC", [noteId])).filter((r) => r.body !== now);
  const el = document.createElement("div");
  el.className = "s-prev";
  el.innerHTML = rows.length
    ? `<div class="pv-h"><b>이전 내용</b><select aria-label="언제 내용">${rows.map((r, i) => `<option value="${i}">${when(r.written_at)}</option>`).join("")}</select><span class="pv-n"></span></div>
       <div class="pv-body"></div>
       <div class="btns"><button class="no">닫기</button><button class="ok">이 내용으로 되살리기</button></div>`
    : `<div class="pv-h"><b>이전 내용</b></div><div class="pv-body">아직 남은 이전 내용이 없습니다.</div><div class="btns"><button class="no">닫기</button></div>`;
  box.appendChild(el);
  const nowLines = new Set(now.split("\n").map((l) => l.trim()));
  const sel = el.querySelector("select");
  const show = () => {
    const lines = rows[Number(sel!.value)].body.split("\n");
    const gone = (l: string) => !!l.trim() && !nowLines.has(l.trim());
    const mine = new Set(lines.map((l) => l.trim()));
    const more = [...nowLines].filter((l) => l && !mine.has(l)).length; // 그 뒤에 새로 쓴 줄
    el.querySelector(".pv-n")!.textContent = [`지금 없는 줄 ${lines.filter(gone).length}`, more ? `새로 쓴 줄 ${more}` : ""].filter(Boolean).join(" · ");
    el.querySelector(".pv-body")!.innerHTML = lines.map((l) => (gone(l) ? `<mark>${esc(l)}</mark>` : esc(l))).join("\n");
  };
  if (sel) {
    sel.addEventListener("change", show);
    show();
  }
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    el.remove();
  });
  const no = el.querySelector<HTMLButtonElement>(".no")!;
  no.addEventListener("click", () => el.remove());
  el.querySelector<HTMLButtonElement>(".ok")?.addEventListener("click", async (e) => {
    (e.currentTarget as HTMLButtonElement).disabled = true;
    const body = rows[Number(sel!.value)].body;
    await keepNow(noteId, now);
    el.remove();
    await apply(body);
  });
  (sel ?? no).focus();
}
