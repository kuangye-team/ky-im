import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { downloadApk, getApkDownload, openDownloads, subscribeApkDownload } from "./android-apk";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));
const update = { status: "available", version: "1.2.5", url: "https://example.org/update.apk" } as const;
const call = vi.mocked(invoke);

beforeEach(() => call.mockReset());

it("keeps progress across subscriptions and only opens the downloads list on request", async () => {
  let finish!: (result: { name: string }) => void;
  call.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const changed = vi.fn();
  const close = subscribeApkDownload(changed);
  const pending = downloadApk(update);
  close();
  const { progress } = call.mock.calls[0][1] as { progress: { onmessage(value: { percent: number }): void } };
  progress.onmessage({ percent: 65 });
  expect(changed).toHaveBeenCalledTimes(1);
  expect(getApkDownload()).toMatchObject({ status: "downloading", percent: 65 });
  await downloadApk(update);
  expect(call).toHaveBeenCalledTimes(1);
  progress.onmessage({ percent: 100 });
  expect(getApkDownload()?.status).toBe("downloading");
  const name = "ky-im-1.2.5-android-universal (1).apk";
  finish({ name });
  await pending;
  progress.onmessage({ percent: 99 });
  expect(getApkDownload()).toEqual({ status: "ready", version: update.version, name });
  expect(call).toHaveBeenCalledTimes(1);
  await openDownloads();
  expect(call).toHaveBeenLastCalledWith("plugin:apk-update|open_downloads");
});

it.each([
  ["INVALID_APK", "不匹配"],
  ["STORAGE_DENIED", "存储权限"],
  ["NETWORK", "重试"],
])("allows retry after %s without opening any files", async (code, message) => {
  call.mockRejectedValueOnce({ code }).mockResolvedValueOnce({ name: "update.apk" });
  await downloadApk(update);
  expect(getApkDownload()).toMatchObject({ status: "failed", message: expect.stringContaining(message) });
  expect(call).toHaveBeenCalledTimes(1);
  await downloadApk(update);
  expect(getApkDownload()).toMatchObject({ status: "ready", name: "update.apk" });
});
