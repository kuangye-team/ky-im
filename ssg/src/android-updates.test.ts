import { afterEach, expect, it, vi } from "vitest";
import { checkAndroidUpdate } from "./android-updates";
import { CLIENT_CONFIG } from "./config";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.0.0" }));

const apk = "https://cdn.example.com/ky-im-android-arm.apk";
function release(version: string, android?: string) {
  return { ok: true, json: async () => ({ version, downloads: { android, windows: "https://example.com/app.exe" } }) };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("fetches a fresh manifest from the public site for every manual check", async () => {
  vi.stubEnv("VITE_ANDROID", "true");
  vi.stubEnv("VITE_API_LATEST", "/api/latest");
  const fetch = vi.fn().mockResolvedValueOnce(release("1.9.9", apk)).mockResolvedValueOnce(release("v1.10.0", apk));
  vi.stubGlobal("fetch", fetch);
  await expect(checkAndroidUpdate("1.9.9")).resolves.toEqual({ status: "current" });
  await expect(checkAndroidUpdate("1.9.9")).resolves.toEqual({ status: "available", version: "1.10.0", url: apk });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith(new URL("/api/latest", CLIENT_CONFIG.webUrl).href,
    expect.objectContaining({ credentials: "omit", cache: "no-store" }));
});

it("uses an explicit manifest URL and never offers a downgrade", async () => {
  vi.stubEnv("VITE_ANDROID", "true");
  const url = "https://releases.example.com/stable.json";
  vi.stubEnv("VITE_API_LATEST", url);
  const fetch = vi.fn().mockResolvedValue(release("2.0.9", apk));
  vi.stubGlobal("fetch", fetch);
  await expect(checkAndroidUpdate("2.0.10")).resolves.toEqual({ status: "current" });
  expect(fetch).toHaveBeenCalledWith(url, expect.anything());
});

it.each([undefined, "https://example.com/desktop.exe", "http://example.com/app.apk"])(
  "does not offer a desktop-only release or unusable APK: %j", async (android) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(release("2.0.0", android)));
    await expect(checkAndroidUpdate("1.0.0")).resolves.toEqual({ status: "unpublished" });
  },
);

it("allows retry after a network error or invalid version", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(release("invalid", apk)).mockResolvedValueOnce(release("1.0.1", apk)));
  await expect(checkAndroidUpdate("1.0.0")).rejects.toThrow("offline");
  await expect(checkAndroidUpdate("1.0.0")).rejects.toThrow("Invalid Android version");
  await expect(checkAndroidUpdate("1.0.0")).resolves.toMatchObject({ status: "available" });
});

async function autoChecks(online = true) {
  vi.resetModules();
  vi.useFakeTimers();
  const window = Object.assign(new EventTarget(), { setInterval });
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const navigator = { onLine: online };
  const fetch = vi.fn().mockResolvedValue(release("1.0.1", apk));
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("navigator", navigator);
  vi.stubGlobal("fetch", fetch);
  const app = await import("./android-updates");
  app.startAndroidUpdates();
  app.startAndroidUpdates();
  await vi.advanceTimersByTimeAsync(0);
  return { app, window, document, navigator, fetch };
}

it("checks once on startup, throttles resume events and skips background polling", async () => {
  const { app, window, document, fetch } = await autoChecks();
  expect(app.getAndroidUpdate().update).toMatchObject({ status: "available", version: "1.0.1" });
  window.dispatchEvent(new Event("focus"));
  expect(fetch).toHaveBeenCalledOnce();
  document.visibilityState = "hidden";
  await vi.advanceTimersByTimeAsync(30 * 60_000);
  expect(fetch).toHaveBeenCalledOnce();
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(30 * 60_000);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("shows the installed version offline, checks on reconnect and shares manual results with the badges", async () => {
  const { app, window, navigator, fetch } = await autoChecks(false);
  expect(app.getAndroidUpdate().installed).toBe("1.0.0");
  expect(fetch).not.toHaveBeenCalled();
  navigator.onLine = true;
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(0);
  expect(app.getAndroidUpdate().update?.status).toBe("available");
  fetch.mockRejectedValueOnce(new Error("timeout"));
  await app.refreshAndroidUpdate();
  expect(app.getAndroidUpdate()).toMatchObject({ failed: true, update: { status: "available" } });
  fetch.mockResolvedValueOnce(release("1.0.0", apk));
  await app.refreshAndroidUpdate();
  expect(app.getAndroidUpdate()).toMatchObject({ failed: false, update: { status: "current" } });
});
