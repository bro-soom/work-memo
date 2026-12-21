/** 메모 글 바꾸기를 Ctrl+Z로 되돌릴 수 있게: ta.value 직접 대입은 되돌리기 기록을 지워 버림 → 브라우저 입력처럼 넣음 */
export function replaceText(ta: HTMLTextAreaElement, from: number, to: number, text: string): void {
  ta.focus();
  ta.setSelectionRange(from, to);
  // insertText는 되돌리기 기록에 남고 input 이벤트도 알아서 냄
  if (!document.execCommand("insertText", false, text)) {
    ta.setRangeText(text, from, to, "end");
    ta.dispatchEvent(new Event("input"));
  }
}

/** 스티커 메모 줄 앞 표시 바꾸기: □ → ▣, ▣ → □, 표시 없으면(Ctrl+Enter만) □ 넣기. 커서는 제자리 */
export function toggleMark(ta: HTMLTextAreaElement, mode: "ctrl-enter" | "dblclick"): void {
  const v = ta.value;
  const pos = ta.selectionStart;
  const start = v.lastIndexOf("\n", pos - 1) + 1;
  const ch = v[start];
  if (ch === "□" || ch === "☐") replaceText(ta, start, start + 1, "▣");
  else if (ch === "▣" || ch === "■") replaceText(ta, start, start + 1, "□");
  else if (mode === "ctrl-enter") {
    replaceText(ta, start, start, "□ ");
    ta.setSelectionRange(pos + 2, pos + 2);
    return;
  } else return;
  ta.setSelectionRange(pos, pos);
}

/** 줄 앞에 □ 넣기 (Ctrl+B) */
export function addBox(ta: HTMLTextAreaElement): void {
  const pos = ta.selectionStart;
  const start = ta.value.lastIndexOf("\n", pos - 1) + 1;
  replaceText(ta, start, start, "□ ");
  ta.setSelectionRange(pos + 2, pos + 2);
}
