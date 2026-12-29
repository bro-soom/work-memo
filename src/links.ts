/* 메모 글 속 인터넷 주소 (12-29 숨형): 파란 밑줄로 보이고, 누르면 기본 브라우저로 엶.
   메모 칸(textarea)은 글자마다 색을 줄 수 없어서, 같은 자리에 주소만 그린 투명한 층을 위에 겹침(누르기는 아래 메모 칸이 받음).
   주소가 없는 메모는 층을 숨겨 아무 일도 안 함(속도) */
import { invoke } from "@tauri-apps/api/core";

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const HAS_URL = /(?:https?:\/\/|www\.)\S/i;

/** 글 속 주소들: [시작, 끝, 열 주소] */
function urls(text: string): [number, number, string][] {
  const out: [number, number, string][] = [];
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    // 끝에 붙은 문장 부호·짝 없는 닫는 괄호는 주소가 아님
    let u = m[0].replace(/[.,;:!?。、]+$/, "");
    while (/[)\]}]$/.test(u) && (u.match(/[([{]/g)?.length ?? 0) < (u.match(/[)\]}]/g)?.length ?? 0)) u = u.slice(0, -1);
    out.push([start, start + u.length, /^www\./i.test(u) ? "https://" + u : u]);
  }
  return out;
}

/** 글의 pos 자리(글자 앞)가 주소 안이면 그 주소. 없으면 "" */
export function urlAt(text: string, pos: number): string {
  for (const [s, e, u] of urls(text)) if (pos >= s && pos < e) return u;
  return "";
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

/** 메모 칸 뒤 실제 바탕색 (주소 글자 밑을 가릴 때 씀) */
function bgOf(el: HTMLElement | null): string {
  for (; el; el = el.parentElement) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return "#fff";
}

const COPY = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "wordSpacing", "tabSize", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "textIndent"] as const;

/** 메모 칸에 주소 표시·누르면 열기를 붙임. onError: 못 열었을 때 알림 */
export function linkClicks(ta: HTMLTextAreaElement, onError?: (msg: string) => void): void {
  const layer = document.createElement("div");
  layer.className = "url-layer";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position: "absolute",
    pointerEvents: "none",
    overflow: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    wordBreak: getComputedStyle(ta).wordBreak,
    boxSizing: "border-box",
    color: "transparent",
    zIndex: "1",
    display: "none",
  });
  ta.insertAdjacentElement("afterend", layer);
  let last = "";
  const place = () => {
    if (layer.style.display === "none") return;
    const cs = getComputedStyle(ta);
    for (const k of COPY) layer.style[k] = cs[k];
    layer.style.left = ta.offsetLeft + ta.clientLeft + "px";
    layer.style.top = ta.offsetTop + ta.clientTop + "px";
    layer.style.width = ta.clientWidth + "px";
    layer.style.height = ta.clientHeight + "px";
    layer.scrollTop = ta.scrollTop;
  };
  const draw = () => {
    const v = ta.value;
    if (v === last) return;
    last = v;
    if (!HAS_URL.test(v)) {
      layer.style.display = "none";
      layer.textContent = "";
      return;
    }
    const bg = bgOf(ta);
    let html = "";
    let at = 0;
    for (const [s, e] of urls(v)) {
      html += esc(v.slice(at, s)) + `<span style="background:${bg};color:#1a5fd0;text-decoration:underline">${esc(v.slice(s, e))}</span>`;
      at = e;
    }
    // 끝 줄바꿈도 높이에 들어가게 (메모 칸과 같은 줄 수)
    layer.innerHTML = html + esc(v.slice(at)) + "\u200b";
    if (layer.style.display === "none") layer.style.display = "block";
    place();
  };
  // 위치 맞추기: offsetParent가 기준이 되도록 (이미 position이 있으면 그대로)
  const host = ta.parentElement;
  if (host && getComputedStyle(host).position === "static") host.style.position = "relative";
  ta.addEventListener("input", draw);
  ta.addEventListener("scroll", () => (layer.scrollTop = ta.scrollTop));
  new ResizeObserver(place).observe(ta);
  // 다른 곳에서 글을 바꿨을 때(되돌리기·다른 창에서 고침 등)도 맞춤: 메모 칸에 들어오거나 마우스를 올릴 때 한 번
  // 마우스를 올리면 다시 그림(메모 색을 바꿨을 때 바탕색도 맞춤)
  ta.addEventListener("mouseenter", () => {
    last = "\u0000";
    draw();
  });
  // 프로그램이 글을 바꿀 때(다른 창에서 고침·□ 바꾸기·도로명 넣기 등)도 바로 맞춤
  const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!;
  Object.defineProperty(ta, "value", {
    configurable: true,
    get() {
      return desc.get!.call(this);
    },
    set(v: string) {
      desc.set!.call(this, v);
      queueMicrotask(draw);
    },
  });
  draw();

  // 주소를 누르면 엶. 끌어서 고르기·Shift 누르기는 그대로 고르기
  ta.addEventListener("click", (e) => {
    if (e.shiftKey || e.altKey || ta.selectionStart !== ta.selectionEnd) return;
    const url = urlAt(ta.value, ta.selectionStart);
    if (!url) return;
    e.preventDefault();
    invoke("open_url", { url }).catch((err) => onError?.(`주소를 열지 못했습니다: ${err}`));
  });
  // 주소 위에서는 손가락 모양
  ta.addEventListener("mousemove", (e) => {
    if (layer.style.display === "none") return void (ta.style.cursor = "");
    const hit = [...layer.querySelectorAll("span")].some((sp) => [...sp.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom));
    ta.style.cursor = hit ? "pointer" : "";
  });
}
