// 관리 창(대시보드·고객 목록·설정) 글꼴과 글자 크기
// 글자 크기는 창 전체 확대·축소(웹뷰 확대 비율)로 바꿔서, 촘촘한 배치는 그대로 두고 글자·칸이 같이 커지고 작아집니다.
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getSetting, setSetting } from "./db";

export const UI_SCALES: [number, string][] = [
  [85, "아주 작게"],
  [90, "작게"],
  [100, "기본"],
  [110, "조금 크게"],
  [120, "크게"],
  [135, "더 크게"],
  [150, "아주 크게"],
];

export async function uiFontSettings(): Promise<{ font: string; scale: number }> {
  const font = (await getSetting("ui_font")) || "";
  const scale = Number(await getSetting("ui_scale")) || 100;
  return { font, scale };
}

export function applyUiFont(font: string, scale: number): void {
  document.body.style.fontFamily = font ? `"${font.replace(/"/g, "")}", "Malgun Gothic", "맑은 고딕", sans-serif` : "";
  void getCurrentWebview()
    .setZoom(scale / 100)
    .catch(() => {});
}

export async function loadUiFont(): Promise<void> {
  const s = await uiFontSettings();
  applyUiFont(s.font, s.scale);
}

export async function saveUiFont(font: string, scale: number): Promise<void> {
  await setSetting("ui_font", font);
  await setSetting("ui_scale", String(scale));
  applyUiFont(font, scale);
}
