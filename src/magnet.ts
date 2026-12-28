/* 진행 보드 자석 효과 (숨형 12-23): 고객 줄을 끌면 가장 가까운 자리에 줄이 착 붙어 보이고, 놓으면 그 자리로 들어감.
 * 칸 사이나 칸 아래 빈 곳에 놓아도 가까운 칸으로 붙음 */

const SIDE = 40; // 칸 옆으로 이만큼(px)까지 붙음
const BELOW = 24; // 칸 아래로는 줄 하나만큼 가까이 와야 붙음 (12-28 숨형: 160은 너무 멀리서도 붙음)
const SLIDE_MS = 110;

export interface Spot {
  col: HTMLElement;
  boardId: number;
  /** 이 메모 앞에 넣음 (없으면 맨 끝) */
  beforeId: number | null;
}

export function magnet(root: HTMLElement) {
  let slot: HTMLLIElement | null = null;
  let lifted: number | null = null;

  const rowsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>("li[data-id]:not(.lifted)")];

  /** 자리가 바뀔 때 다른 줄들이 미끄러지듯 비켜나게 */
  const slide = (lists: (HTMLElement | null | undefined)[], change: () => void) => {
    const rows = [...new Set(lists)].flatMap((l) => (l ? rowsOf(l) : []));
    const was = rows.map((r) => r.offsetTop);
    change();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    rows.forEach((r, i) => {
      const d = was[i] - r.offsetTop;
      if (d) r.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: SLIDE_MS, easing: "ease-out" });
    });
  };

  const nearestCol = (x: number, y: number): HTMLElement | null => {
    let best: HTMLElement | null = null;
    let gap = SIDE + 1;
    for (const c of root.querySelectorAll<HTMLElement>(".kb-col[data-bid]:not([data-auto])")) {
      const r = c.getBoundingClientRect();
      const d = Math.max(r.left - x, x - r.right, 0);
      if (d < gap && y >= r.top - SIDE && y <= r.bottom + BELOW) {
        gap = d;
        best = c;
      }
    }
    return best;
  };

  const clear = () => {
    const old = slot;
    const from = lifted === null ? null : root.querySelector<HTMLElement>("li.lifted");
    if (!old && !from) return;
    slide([old?.parentElement, from?.parentElement], () => {
      old?.remove();
      from?.classList.remove("lifted");
    });
    slot = null;
    lifted = null;
  };

  /** 마우스 자리(x, y)에서 가장 가까운 자리에 붙임. noteId = 옮기는 메모 (새 글이면 null). 가까운 칸이 없으면 떼고 null */
  const pull = (x: number, y: number, noteId: number | null): Spot | null => {
    const col = nearestCol(x, y);
    const list = col?.querySelector<HTMLElement>(".kb-list");
    if (!col || !list) {
      clear();
      return null;
    }
    const src = noteId === null ? null : root.querySelector<HTMLElement>(`li[data-id="${noteId}"]:not(.kb-auto)`);
    // 붙은 줄이 늘 마우스 바로 밑에 오게: 붙은 줄·들어 올린 줄이 없다고 보고 마우스가 놓인 줄의 자리.
    // offsetTop은 미끄러지는 중에도 마지막 자리
    const top = list.getBoundingClientRect().top - list.scrollTop - list.offsetTop;
    const rows = rowsOf(list).filter((r) => r !== src);
    const own = slot?.parentElement === list ? slot : null;
    const before =
      rows.find((r) => {
        const pushed = own && own.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING ? own.offsetHeight : 0;
        const lift = src && !src.classList.contains("lifted") && src.parentElement === list && src.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING ? src.offsetHeight : 0;
        return y < top + r.offsetTop - pushed - lift + r.offsetHeight;
      }) ?? null;
    const spot: Spot = { col, boardId: Number(col.dataset.bid), beforeId: before ? Number(before.dataset.id) : null };
    const at = before ?? list.querySelector<HTMLElement>(".drop-end");
    if (slot && slot.parentElement === list && slot.nextElementSibling === at && lifted === noteId) return spot;
    slide([slot?.parentElement, list, src?.parentElement], () => {
      if (!slot || lifted !== noteId || !slot.isConnected) {
        slot?.remove();
        slot = document.createElement("li");
        if (src) {
          slot.innerHTML = src.innerHTML;
          slot.style.cssText = src.style.cssText;
        } else slot.innerHTML = `<div class="kb-row">여기에 넣기</div>`;
        slot.className = "kb-slot";
      }
      src?.classList.add("lifted");
      lifted = noteId;
      list.insertBefore(slot, at);
    });
    return spot;
  };

  /** 놓은 자리에 바로 옮겨 놓음 (저장을 기다리지 않음). 다른 창에서 온 줄·새 글은 다시 그릴 때까지 붙은 줄을 그대로 둠 */
  const land = () => {
    const from = lifted === null ? null : root.querySelector<HTMLElement>("li.lifted");
    if (from && slot?.isConnected) {
      slot.replaceWith(from);
      from.classList.remove("lifted");
    }
    slot = null;
    lifted = null;
  };

  return { pull, clear, land };
}
