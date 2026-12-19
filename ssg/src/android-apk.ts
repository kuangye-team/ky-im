import { Channel, invoke } from "@tauri-apps/api/core";
import type { AndroidUpdate } from "./android-updates";

type Download = { version: string } & (
  | { status: "downloading"; percent?: number }
  | { status: "ready"; name: string }
  | { status: "failed"; message: string }
);

// Keep the active transfer and its result when About is closed and reopened.
let current: Download | undefined;
const listeners = new Set<() => void>();
export const getApkDownload = () => current;
export function subscribeApkDownload(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish(value: Download) {
  current = value;
  listeners.forEach(listener => listener());
}

export async function downloadApk({ version, url }: Extract<AndroidUpdate, { status: "available" }>) {
  if (current?.status === "downloading") return;
  publish({ version, status: "downloading" });
  try {
    const progress = new Channel<{ percent: number }>();
    progress.onmessage = ({ percent }) => {
      if (current?.status === "downloading" && current.version === version)
        publish({ version, status: "downloading", percent });
    };
    const { name } = await invoke<{ name: string }>("plugin:apk-update|download", { version, url, progress });
    publish({ version, status: "ready", name });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    const message = code === "INVALID_APK" ? "这个安装包与当前应用或更新版本不匹配，请重新检查更新。"
      : code === "STORAGE_DENIED" ? "需要存储权限才能保存更新，也可以用浏览器下载。"
      : "更新包未能下载，请重试或用浏览器下载。";
    publish({ version, status: "failed", message });
  }
}

export function openDownloads() {
  return invoke<void>("plugin:apk-update|open_downloads");
}
