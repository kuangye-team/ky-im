import { readFile } from "node:fs/promises";
import { expect, test, type Locator } from "@playwright/test";
import { capture, closeContact, expectNoHorizontalOverflow, openContact, openPeer } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".app-shell, .phone-shell")).toBeVisible();
  const samples = await Promise.all(["preview.ogg", "preview.webm"].map(async name =>
    (await readFile(new URL("./fixtures/" + name, import.meta.url))).toString("base64")));
  await page.evaluate(async ([audio, video]) => {
    const { IndexedDBStorageAdapter } = await import("/src/core/storage.ts");
    const store = new IndexedDBStorageAdapter();
    const peer = { ...await store.getProfile(), id: crypto.randomUUID(), name: "影音测试" };
    const now = Date.now();
    await store.saveConversation({ peer, updatedAt: now, unread: 0 });

    await store.saveConversation({ peer: { ...peer, id: crypto.randomUUID(), name: "另一个聊天" }, updatedAt: now - 1, unread: 0 });
    const bytes = (encoded: string) => Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const files = [
      new File([bytes(audio)], "午后.OGG", { type: "application/octet-stream" }),
      new File([bytes(video)], "色彩样片.webm", { type: "video/webm" }),
      new File(["invalid"], "损坏.mp4", { type: "video/mp4" }),
    ];
    for (const [index, file] of files.entries()) {
      const id = crypto.randomUUID();
      await store.saveAttachment(id, file);
      await store.saveMessage({ id, peerId: peer.id, senderId: peer.id, kind: "file", fileName: file.name,
        mimeType: file.type, size: file.size, status: "delivered", createdAt: now + index + 1 });
    }
    for (const extra of [{ fileName: "等待接收.wav", status: "awaiting-acceptance" },
                         { fileName: "已另存.mp4", status: "delivered", attachmentStorage: "external" }]) {
      await store.saveMessage({ ...extra, id: crypto.randomUUID(), peerId: peer.id, senderId: peer.id, kind: "file", createdAt: now });
    }
    await store.close();
  }, samples);
  await page.reload();
  await openPeer(page, "影音测试");
});

async function expectPlaying(media: Locator) {
  await expect.poll(() => media.evaluate((el: HTMLMediaElement) => !el.paused && el.currentTime > 0)).toBe(true);
}

test("图片预览铺满窗口，支持按钮缩放、鼠标和触屏手势", async ({ page, isMobile, context }) => {
  const sample = await readFile(new URL("../../../src-tauri/icons/128x128@2x.png", import.meta.url));
  await page.evaluate(async encoded => {
    const { IndexedDBStorageAdapter } = await import("/src/core/storage.ts");
    const store = new IndexedDBStorageAdapter();
    const { peer } = (await store.getConversations()).find(c => c.peer.name === "影音测试")!;
    const id = crypto.randomUUID();
    const file = new File([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], "蜂鸟.png", { type: "image/png" });
    await store.saveAttachment(id, file);
    await store.saveMessage({ id, peerId: peer.id, senderId: peer.id, kind: "image", fileName: file.name,
      mimeType: file.type, size: file.size, status: "delivered", createdAt: Date.now() });
    await store.close();
  }, sample.toString("base64"));
  await page.reload();
  const preview = page.getByRole("button", { name: "预览 蜂鸟.png" });
  await preview.click();
  const dialog = page.getByRole("dialog", { name: "蜂鸟.png" });
  const image = dialog.getByRole("img", { name: "蜂鸟.png", exact: true });
  await expect(image).toBeVisible();
  const viewport = page.viewportSize()!;
  expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, ...viewport });
  await expect(dialog).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".image-viewer-overlay")).toHaveCSS("background-color", "rgba(0, 0, 0, 0.9)");
  const imageWidth = () => image.evaluate(el => el.getBoundingClientRect().width);
  const fitted = await imageWidth();
  const smaller = dialog.getByRole("button", { name: "缩小" });
  await expect(smaller).toBeDisabled();
  await dialog.getByRole("button", { name: "放大" }).click();
  await expect.poll(imageWidth).toBeCloseTo(fitted * 2, 0);
  await smaller.click();
  await expect(smaller).toBeDisabled();
  const x = viewport.width / 2, y = viewport.height / 2;
  if (isMobile) {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await expect.poll(imageWidth).toBeCloseTo(fitted * 2, 0);
    const touch = await context.newCDPSession(page);
    const fingers = (offset: number) => [{ x: x - offset, y, id: 1 }, { x: x + offset, y, id: 2 }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(35) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(50) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(80) });
    await expect.poll(imageWidth).toBeGreaterThan(fitted * 2.5);
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(35) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(imageWidth).toBeCloseTo(fitted * 2, 0);
    await capture(page, "phone-image-zoom.png");
    await page.goBack();
  } else {
    await page.mouse.dblclick(x, y);
    await expect.poll(imageWidth).toBeCloseTo(fitted * 2, 0);
    await page.mouse.wheel(0, -500);
    await expect.poll(imageWidth).toBeGreaterThan(viewport.height);
    const imageTop = () => image.evaluate(el => el.getBoundingClientRect().top);
    const top = await imageTop();
    await page.mouse.down();
    await page.mouse.move(x, y - 80, { steps: 8 });
    await page.mouse.up();
    await expect.poll(imageTop).toBeLessThan(top - 30);
    const enlarged = await imageWidth();
    await capture(page, "desktop-image-zoom.png");
    await page.mouse.wheel(0, 50);
    await expect.poll(imageWidth).toBeLessThan(enlarged);
    await page.mouse.dblclick(x, y);
    await expect(smaller).toBeDisabled();
    await page.keyboard.press("Escape");
  }
  await expect(dialog).toBeHidden();
  await preview.click();
  await expect.poll(imageWidth).toBeCloseTo(fitted, 0);
  await capture(page, isMobile ? "phone-image-fullscreen.png" : "desktop-image-fullscreen.png");
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(dialog).toBeHidden();
});

test("存储管理可直接预览图片和按普通文件保存的图片", async ({ page, isMobile }) => {
  const sample = await readFile(new URL("../../../src-tauri/icons/128x128@2x.png", import.meta.url));
  await page.evaluate(async encoded => {
    const { IndexedDBStorageAdapter } = await import("/src/core/storage.ts");
    const store = new IndexedDBStorageAdapter();
    const { peer } = (await store.getConversations()).find(c => c.peer.name === "影音测试")!;
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    for (const [kind, fileName, mimeType] of [
      ["image", "蜂鸟.png", "image/png"],
      ["file", "封面.PNG", "application/octet-stream"],
      ["file", "原图.zip", "application/zip"],
    ] as const) {
      const id = crypto.randomUUID();
      await store.saveAttachment(id, new File([bytes], fileName, { type: mimeType }));
      await store.saveMessage({ id, peerId: peer.id, senderId: peer.id, kind, fileName,
        mimeType, size: bytes.byteLength, status: "delivered", createdAt: Date.now() });
    }
    await store.close();
  }, sample.toString("base64"));
  await page.goto("/storage");
  const list = page.getByRole("list", { name: "文件列表" });
  await expect(list.getByText("原图.zip")).toBeVisible();
  await expect(list.getByRole("button", { name: "预览 原图.zip" })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await capture(page, "storage-previews.png");
  for (const name of ["蜂鸟.png", "封面.PNG"]) {
    const preview = list.getByRole("button", { name: "预览 " + name });
    if (isMobile) await preview.tap();
    else await preview.press("Enter");
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog.getByRole("img", { name, exact: true })).toHaveJSProperty("naturalWidth", 256);
    if (isMobile) await page.goBack();
    else await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(list).toBeVisible();
  }
});

test("视频可从消息进入全屏并回到原来的播放位置", async ({ page }) => {
  const log = page.getByRole("log");
  await log.getByRole("button", { name: "播放 色彩样片.webm" }).click();
  const video = log.locator("video");
  await expectPlaying(video);
  const original = await video.elementHandle();
  const before = await video.evaluate((el: HTMLVideoElement) => el.currentTime);
  await log.getByRole("button", { name: "全屏", exact: true }).click();
  const fullscreen = page.locator(".video-skin:fullscreen");
  await expect(fullscreen).toBeVisible();
  expect(await fullscreen.boundingBox()).toEqual({ x: 0, y: 0, ...await page.evaluate(() => ({ width: innerWidth, height: innerHeight })) });
  await capture(page, "video-fullscreen.png");
  await fullscreen.getByRole("button", { name: "退出全屏" }).click();
  await expect(fullscreen).toHaveCount(0);
  await expectPlaying(video);
  expect(await original!.evaluate((el: HTMLVideoElement, time) => el.isConnected && el.currentTime >= time, before)).toBe(true);
});

test("音视频点一次在消息内播放，切换聊天时关闭播放器和画中画", async ({ page, isMobile }) => {
  const log = page.getByRole("log");
  await log.getByRole("button", { name: "播放 午后.OGG" }).click();
  const audio = log.locator("audio");
  await expectPlaying(audio);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await log.getByRole("button", { name: "暂停", exact: true }).click();
  await expect(audio).toHaveJSProperty("paused", true);
  await capture(page, "inline-audio.png");
  await log.getByRole("button", { name: "播放", exact: true }).click();
  await expectPlaying(audio);
  const oldAudio = await audio.elementHandle();
  const audioUrl = await audio.getAttribute("src");

  await log.getByRole("button", { name: "播放 色彩样片.webm" }).click();
  const video = log.locator("video");
  await expectPlaying(video);
  expect(await oldAudio!.evaluate(el => (el as HTMLMediaElement).paused)).toBe(true);
  expect(await page.evaluate(url => fetch(url!).then(() => false, () => true), audioUrl)).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(video).toHaveJSProperty("playsInline", true);
  await expectNoHorizontalOverflow(page);
  await capture(page, "inline-video.png");
  const oldVideo = await video.elementHandle();
  const videoUrl = await video.getAttribute("src");

  if (!isMobile) {
    await video.hover();
    await log.getByRole("button", { name: "画中画", exact: true }).click();
    await expect.poll(() => video.evaluate(el => document.pictureInPictureElement === el)).toBe(true);
  } else {
    await page.getByRole("button", { name: "返回列表" }).click();
  }
  await openPeer(page, "另一个聊天");
  await expect(log.locator("audio, video")).toHaveCount(0);
  expect(await oldVideo!.evaluate(el => (el as HTMLMediaElement).paused && !el.hasAttribute("src"))).toBe(true);
  expect(await page.evaluate(url => fetch(url!).then(() => false, () => true), videoUrl)).toBe(true);
  await expect.poll(() => page.evaluate(() => !!document.pictureInPictureElement)).toBe(false);

  if (isMobile) await page.getByRole("button", { name: "返回列表" }).click();
  await openPeer(page, "影音测试");
  await expect(log.locator("audio, video")).toHaveCount(0);
  await log.getByRole("button", { name: "播放 损坏.mp4" }).click();
  await expect(log.getByRole("alert")).toHaveText("此设备无法播放这个文件");
  await log.getByRole("button", { name: "收起播放器" }).click();
  await expect(log.getByRole("alert")).toHaveCount(0);
  await expect(log.getByRole("button", { name: /播放 (等待接收|已另存)/ })).toHaveCount(0);
  await expect(log.getByRole("button", { name: /^(打开|打开方式)$/ })).toHaveCount(0);
});

test("共享文件在文件下播放，存储管理从文件行和菜单打开音视频弹窗", async ({ page, isMobile }) => {
  const shared = await openContact(page);
  await shared.getByRole("button", { name: "更多文件操作 午后.OGG" }).click();
  await page.getByRole("menuitem", { name: "播放", exact: true }).click();
  await expectPlaying(shared.locator(".shared-file").filter({ hasText: "午后.OGG" }).locator("audio"));
  await capture(page, "inline-shared-audio.png");
  await closeContact(page);
  if (isMobile) {
    await page.getByRole("button", { name: "返回列表" }).click();
    await page.getByRole("link", { name: "我的", exact: true }).click();
    await page.getByRole("link", { name: /存储空间/ }).click();
  } else {
    await page.getByRole("button", { name: "存储管理", exact: true }).click();
  }
  const list = page.getByRole("list", { name: "文件列表" });
  for (const [name, kind] of [["午后.OGG", "audio"], ["色彩样片.webm", "video"]]) {
    const play = list.getByRole("button", { name: "播放 " + name });
    await expect(play).toHaveAttribute("aria-haspopup", "dialog");
    await play.click();
    const dialog = page.getByRole("dialog", { name });
    const media = dialog.locator(kind);
    await expectPlaying(media);
    await expect(page.locator(".large-files-list audio, .large-files-list video")).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await capture(page, "storage-dialog-" + kind + ".png");
    const original = await media.elementHandle();
    if (isMobile) await page.goBack();
    else await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(await original!.evaluate(el => (el as HTMLMediaElement).paused && !el.hasAttribute("src"))).toBe(true);

    await list.getByRole("button", { name: "更多文件操作 " + name }).click();
    await page.getByRole("menuitem", { name: "播放", exact: true }).click();
    await expectPlaying(media);
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(list).toBeVisible();
  }
});
