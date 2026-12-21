/* 자동 업데이트: 새 버전이 있으면 누르지 않아도 알아서 받아 설치하고 다시 켜집니다 (아래 autoUpdate).
   설정 화면의 [업데이트 확인]은 위쪽 알림 줄의 [지금 설치]로 바로 설치. 고객 자료는 그대로 남습니다. */
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getSetting, setSetting } from "./db";

export interface UpdateInfo {
  current: string;
  latest: string | null;
  notes: string;
}

const TOKEN_KEY = "update_token";

export async function getUpdateToken(): Promise<string> {
  return (await getSetting(TOKEN_KEY)) ?? "";
}

export async function setUpdateToken(v: string): Promise<void> {
  await setSetting(TOKEN_KEY, v.trim());
}

export function appVersion(): Promise<string> {
  return getVersion();
}

export async function checkUpdate(): Promise<UpdateInfo> {
  return invoke<UpdateInfo>("check_update", { token: await getUpdateToken() });
}

/** 설치 전에 쓰던 메모가 저장되도록 잠깐 기다린 뒤 설치 (윈도우에서는 설치가 시작되면 프로그램이 저절로 꺼짐) */
export async function installUpdate(beforeInstall?: () => void): Promise<void> {
  beforeInstall?.();
  await new Promise((r) => setTimeout(r, 1500));
  await invoke("install_update", { token: await getUpdateToken() });
}

/** 위쪽 알림 줄: 새 버전 있음 + [지금 설치] [나중에] */
export function showUpdateBar(info: UpdateInfo, beforeInstall?: () => void): void {
  document.querySelector(".update-bar")?.remove();
  const bar = document.createElement("div");
  bar.className = "update-bar";
  const text = document.createElement("span");
  text.textContent = `새 버전 ${info.latest}이 있습니다 (지금 ${info.current}). 설치하면 프로그램이 잠깐 꺼졌다 다시 켜집니다.`;
  const go = document.createElement("button");
  go.className = "btn-primary small";
  go.textContent = "지금 설치";
  const later = document.createElement("button");
  later.className = "mini";
  later.textContent = "나중에";
  bar.append(text, go, later);
  later.addEventListener("click", () => bar.remove());
  go.addEventListener("click", async () => {
    go.disabled = true;
    later.disabled = true;
    text.textContent = "새 버전을 받는 중입니다. 잠시만 기다려 주세요…";
    try {
      await installUpdate(beforeInstall);
    } catch (e) {
      text.textContent = String(e);
      bar.classList.add("error");
      later.disabled = false;
      later.textContent = "닫기";
    }
  });
  document.body.appendChild(bar);
}

/** 자동 업데이트 (숨형 요청: 누르지 않아도 바로 설치).
   - 켤 때 확인해서 새 버전이 있으면 바로 설치
   - 켜 둔 동안 1시간마다 확인. 새 버전이 있으면 2분 동안 키보드·마우스를 안 쓸 때 설치 (쓰는 중에 꺼지지 않게)
   인터넷이 안 되거나 문제가 있으면 조용히 넘어가고 다음에 다시 확인 */
let busy = false;
export async function autoUpdate(atStart: boolean, beforeInstall?: () => void): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const info = await checkUpdate();
    if (!info.latest) return;
    if (!atStart) {
      // 쓰는 중이면 30초마다 다시 보며 2분 쉬기를 기다림
      while ((await invoke<number>("idle_seconds").catch(() => 999)) < 120) await new Promise((r) => setTimeout(r, 30000));
    }
    showInstalling(info);
    await installUpdate(beforeInstall);
  } catch {
    document.querySelector(".update-bar")?.remove();
  } finally {
    busy = false;
  }
}

/** 설치 중 안내 줄 (버튼 없음) */
function showInstalling(info: UpdateInfo): void {
  document.querySelector(".update-bar")?.remove();
  const bar = document.createElement("div");
  bar.className = "update-bar";
  bar.textContent = `새 버전 ${info.latest} 설치 중입니다. 프로그램이 잠깐 꺼졌다 다시 켜집니다. 고객 자료는 그대로입니다.`;
  document.body.appendChild(bar);
}
