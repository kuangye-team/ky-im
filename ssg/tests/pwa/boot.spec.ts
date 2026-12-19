import { expect, type Page } from "@playwright/test";
import { test } from "./release-server";

async function installApp(page: Page) {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test("缓存的旧页面引用已下线的脚本时，重新获取页面并保留原链接", async ({ page }) => {
  await installApp(page);
  // Simulate an old shell in a real, controlling Workbox cache.
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      const key = (await cache.keys()).find((key) => new URL(key.url).pathname === "/index.html");
      if (!key) continue;
      const html = await (await cache.match(key))!.text();
      await cache.put(key, new Response(
        html.replace(/src="\/assets\/index-[^"]+\.js"/, 'src="/assets/obsolete.js"'),
        { headers: { "Content-Type": "text/html" } },
      ));
      return;
    }
    throw new Error("Missing precached page");
  });
  const stale = page.waitForResponse("**/assets/obsolete.js");
  const path = "/history?chat=123456#recent";
  await page.goto(path, { waitUntil: "commit" });
  expect((await stale).status()).toBe(404);
  await expect(page.getByRole("button", { name: "个人资料", exact: true })).toBeVisible();
  await expect(page).toHaveURL(path);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
});

test("脚本和样式误缓存为 HTML 后自动修复，离线仍可重新打开", async ({ page, context }) => {
  await installApp(page);
  await page.evaluate(async () => {
    const name = (await caches.keys()).find((name) => name.startsWith("hummingbird-precache-"));
    const cache = await caches.open(name!);
    for (const file of document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
      'script[type="module"][src], link[data-app-style]',
    )) {
      const url = file instanceof HTMLScriptElement ? file.src : file.href;
      await cache.put(url, new Response("<html></html>", { headers: { "Content-Type": "text/html" } }));
    }
  });
  const retry = page.waitForRequest((request) =>
    request.isNavigationRequest() && new URL(request.url()).searchParams.has("__hb_retry"));
  await page.reload({ waitUntil: "commit" });
  await retry;
  const profile = page.getByRole("button", { name: "个人资料", exact: true });
  await expect(profile).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(profile).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("入口一直返回 HTML 时只自动重试一次，服务恢复后可手动打开", async ({ page }) => {
  const script = "**/assets/index-*.js";
  let attempts = 0;
  await page.route(script, (route) => {
    attempts++;
    return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
  });
  await page.goto("/", { waitUntil: "commit" });
  const reload = page.getByRole("button", { name: "重新加载" });
  await expect(reload).toBeVisible();
  expect(attempts).toBe(2);
  await expect(page).toHaveURL("/");
  await page.unroute(script);
  await reload.click();
  await expect(page.getByRole("button", { name: "个人资料", exact: true })).toBeVisible();
  await expect(page).toHaveURL("/");
});
