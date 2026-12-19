import { expect, type Page } from "@playwright/test";
import { test } from "./release-server";
import { capture } from "../browser/helpers";
import { THEME_CONFIG } from "../../src/theme-config";

async function openApp(page: Page) {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "切换主题", exact: true }),
  ).toBeVisible();
}

test("生产清单、安装图标和浏览器安装检查有效", async ({ page }) => {
  await openApp(page);
  const session = await page.context().newCDPSession(page);
  const manifest = await session.send("Page.getAppManifest");
  expect(manifest.errors).toEqual([]);
  expect(manifest.url).toMatch(/^data:application\/manifest\+json,/);
  const data = JSON.parse(manifest.data!);
  expect(data).toMatchObject({
    id: new URL("/", page.url()).href,
    scope: new URL("/", page.url()).href,
    start_url: new URL("/", page.url()).href,
    display: "standalone",
    theme_color: "#f2f5ff",
    background_color: "#f8f9ff",
  });
  expect(data.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", type: "image/png" }),
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    ]),
  );
  const appleTouch = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  for (const icon of [...data.icons, { src: appleTouch, sizes: "180x180", type: "image/png" }]) {
    expect(icon.src).toMatch(icon.type === "image/png" ? /^data:image\/png;base64,/ : /^data:image\/svg\+xml,/);
    const dimensions = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return `${img.naturalWidth}x${img.naturalHeight}`;
    }, icon.src);
    if (icon.sizes !== "any") expect(dimensions).toBe(icon.sizes);
  }
  const { installabilityErrors } = await session.send(
    "Page.getInstallabilityErrors",
  );
  // Playwright's isolated contexts are incognito and cannot actually install.
  expect(
    installabilityErrors.filter((error) => error.errorId !== "in-incognito"),
  ).toEqual([]);
});

test("切换主题和刷新后，侧栏图标随主题变色，标签页图标保持原色", async ({ page }) => {
  await openApp(page);
  const icon = await checkBrandIcons(page);
  expect(decodeURIComponent(icon)).toContain('color="#4b61ee"');
  for (const theme of THEME_CONFIG.options) {
    await page.getByRole("button", { name: "切换主题", exact: true }).click();
    await page.getByRole("button", { name: theme.name, exact: true }).click();
    await page.getByRole("button", { name: "就用这个", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.id);
    expect(await checkBrandIcons(page)).toBe(icon);
    await capture(page, `pwa-theme-${theme.id}.png`);
  }
  await page.reload();
  expect(await checkBrandIcons(page)).toBe(icon);
});

test("离线可重新打开应用并显示主题色蜂鸟图标，信令接口不回退到页面", async ({
  page,
  context,
}) => {
  await openApp(page);
  const icon = await checkBrandIcons(page);
  await page.evaluate(() =>
    navigator.serviceWorker.ready.then(() => undefined),
  );
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await page.locator(".welcome .courier").evaluate((img: HTMLImageElement) => img.decode());
  await expect(
    page.getByRole("button", { name: "切换主题", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "切换主题", exact: true }).click();
  await page.getByRole("button", { name: "青柠花园", exact: true }).click();
  await page.getByRole("button", { name: "就用这个", exact: true }).click();
  expect(await checkBrandIcons(page)).toBe(icon);
  const assets = await page.evaluate(async () => {
    const cacheNames = await caches.keys();
    const urls = (
      await Promise.all(
        cacheNames.map(async (name) =>
          (await (await caches.open(name)).keys()).map(
            (request) => request.url,
          ),
        ),
      )
    ).flat();
    let apiAvailable = false;
    try {
      apiAvailable = (await fetch("/api/health")).ok;
    } catch {
      /* Network only. */
    }
    return { urls, apiAvailable };
  });
  const packs = assets.urls.filter(url => url.endsWith(".zip"));
  expect(packs).toHaveLength(THEME_CONFIG.options.length);
  for (const { id } of THEME_CONFIG.options) {
    expect(packs.some(url => url.includes(`/assets/${id}-`))).toBe(true);
  }
  expect(assets.urls.some(url => url.endsWith(".webp"))).toBe(false);
  const avatar = page.locator(".my-profile .avatar-art");
  await expect(avatar).toHaveAttribute("src", /^blob:/);
  await avatar.evaluate((img: HTMLImageElement) => img.decode());
  await expect(page.locator(".welcome .delivery")).toBeVisible();
  await page.locator(".welcome .delivery").evaluate((img: HTMLImageElement) => img.decode());
  await page.getByRole("button", { name: "切换主题", exact: true }).click();
  await page.getByRole("button", { name: "星落海湾", exact: true }).click();
  await page.getByRole("button", { name: "就用这个", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  const artwork = page.locator(".welcome img");
  await expect(artwork).toHaveCount(5);
  await artwork.evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).decode())));
  expect(assets.apiAvailable).toBe(false);
  expect(assets.urls.some((url) => /\/(?:icons\/|favicon\.svg|manifest\.webmanifest)/.test(new URL(url).pathname))).toBe(false);
  expect(
    assets.urls.some((url) => new URL(url).pathname.startsWith("/api/")),
  ).toBe(false);
  await capture(page, "pwa-offline.png");
});

async function checkBrandIcons(page: Page) {
  const logo = page.locator(".brand-mark svg");
  await expect(logo).toBeVisible();
  const primary = await page.locator("html").evaluate(root => getComputedStyle(root).getPropertyValue("--primary").trim());
  const rgb = primary.match(/[a-f\d]{2}/gi)!.map(hex => parseInt(hex, 16));
  await expect(logo.locator("rect")).toHaveCSS("fill", `rgb(${rgb.join(", ")})`);
  const favicon = await page.locator('link[rel="icon"]').getAttribute("href");
  expect(favicon).toMatch(/^data:image\/svg\+xml,/);
  return favicon!;
}

test("首次加载和 PWA 预缓存不再请求独立图标，深链接保留安装根路径", async ({ page, context }) => {
  const requests: string[] = [];
  context.on("request", (request) => {
    if (/^https?:/.test(request.url())) requests.push(new URL(request.url()).pathname);
  });
  await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.goto("/history");
  await expect(page.getByRole("button", { name: "切换主题", exact: true })).toBeVisible();
  const session = await context.newCDPSession(page);
  const manifest = await session.send("Page.getAppManifest");
  expect(manifest.errors).toEqual([]);
  expect(JSON.parse(manifest.data!).start_url).toBe(new URL("/", page.url()).href);
  expect(requests.filter((path) => /\/(?:icons\/|favicon\.svg|manifest\.webmanifest)/.test(path))).toEqual([]);
});
