/* 업데이트: 설정 화면의 [업데이트 확인]을 눌렀을 때만 확인하고, 위쪽 알림 줄의 [지금 설치]로 설치합니다.
   (12-28 숨형: 저절로 확인·설치하지 않게) 고객 자료는 그대로 남습니다. */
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
