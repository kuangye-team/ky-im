import { getVersion } from "@tauri-apps/api/app";
import { fetchClientRelease } from "./client-downloads";

export type AndroidUpdate =
  | { status: "unpublished" | "current" }
  | { status: "available"; version: string; url: string };

// Use the same numeric ordering and limits as the APK's versionCode.
function versionCode(version: string) {
  const parts = /^v?(\d+)\.(\d{1,3})\.(\d{1,3})$/.exec(version.trim());
  if (!parts) throw new Error("Invalid Android version");
  const code = Number(parts[1]) * 1_000_000 + Number(parts[2]) * 1000 + Number(parts[3]);
  if (code < 1 || code > 2_100_000_000) throw new Error("Invalid Android version");
  return code;
}

export async function checkAndroidUpdate(installedVersion: string): Promise<AndroidUpdate> {
  const { version, downloads } = await fetchClientRelease();
  if (!downloads.android) return { status: "unpublished" };
  if (versionCode(version) <= versionCode(installedVersion)) return { status: "current" };
  return { status: "available", version: version.trim().replace(/^v/, ""), url: downloads.android };
}

type UpdateState = {
  installed?: string | null;
  update?: AndroidUpdate;
  checking: boolean;
  failed: boolean;
};

let state: UpdateState = { checking: false, failed: false };
const listeners = new Set<() => void>();
export const getAndroidUpdate = () => state;
export function subscribeAndroidUpdate(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function patch(values: Partial<UpdateState>) {
  state = { ...state, ...values };
  listeners.forEach(listener => listener());
}

let lastCheck = -Infinity;
export async function refreshAndroidUpdate() {
  if (state.checking) return;
  lastCheck = Date.now();
  patch({ checking: true, failed: false });
  try {
    const installed = state.installed || await getVersion();
    patch({ installed });
    const update = await checkAndroidUpdate(installed);
    patch({ update, checking: false });
  } catch {
    // A temporary outage shouldn't hide an already discovered APK.
    patch({ installed: state.installed ?? null, checking: false, failed: true });
  }
}

let started = false;
export function startAndroidUpdates() {
  if (started) return;
  started = true;
  const check = () => {
    if (document.visibilityState === "visible" && navigator.onLine && Date.now() - lastCheck >= 60_000)
      void refreshAndroidUpdate();
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
  window.addEventListener("online", check);
  window.setInterval(check, 30 * 60_000);
  check();
  if (!state.checking) {
    // About still shows the installed version when the app starts offline.
    void getVersion().then(installed => patch({ installed }), () => patch({ installed: null }));
  }
}
