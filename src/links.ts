/* 메모 글 속 인터넷 주소: Ctrl+클릭하면 기본 브라우저로 엶 (12-29 숨형)
   그냥 클릭은 글을 고치는 자리 잡기라 그대로 두고, Ctrl을 누른 채 누를 때만 엶 */
import { invoke } from "@tauri-apps/api/core";

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

/** 글의 pos 자리에 걸친 인터넷 주소. 없으면 "" */
export function urlAt(text: string, pos: number): string {
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    // 끝에 붙은 문장 부호·닫는 괄호는 주소가 아님 (여는 괄호가 주소 안에 있으면 남김)
    let u = m[0].replace(/[.,;:!?。、]+$/, "");
    while (/[)\]}]$/.test(u) && (u.match(/[([{]/g)?.length ?? 0) < (u.match(/[)\]}]/g)?.length ?? 0)) u = u.slice(0, -1);
    if (pos >= start && pos <= start + u.length) return /^www\./i.test(u) ? "https://" + u : u;
  }
  return "";
}

/** 메모 칸에 Ctrl+클릭으로 주소 열기를 붙임. onError: 못 열었을 때 알림 */
export function linkClicks(ta: HTMLTextAreaElement, onError?: (msg: string) => void): void {
  ta.addEventListener("click", (e) => {
    if (!(e.ctrlKey || e.metaKey) || ta.selectionStart !== ta.selectionEnd) return;
    const url = urlAt(ta.value, ta.selectionStart);
    if (!url) return;
    e.preventDefault();
    invoke("open_url", { url }).catch((err) => onError?.(`주소를 열지 못했습니다: ${err}`));
  });
  // Ctrl을 누르고 주소 위에 있으면 손가락 모양 (어디가 열리는지 알 수 있게)
  const hand = (on: boolean) => (ta.style.cursor = on ? "pointer" : "");
  ta.addEventListener("keydown", (e) => e.key === "Control" && hand(/(?:https?:\/\/|www\.)\S/i.test(ta.value)));
  ta.addEventListener("keyup", (e) => e.key === "Control" && hand(false));
  ta.addEventListener("blur", () => hand(false));
}
