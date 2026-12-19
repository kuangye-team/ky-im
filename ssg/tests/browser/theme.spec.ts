import { expect, test, type Page } from "@playwright/test";
import { capture, expectNoHorizontalOverflow, openPeer, sendText, setProfile } from "./helpers";

async function expectTwoThemesPerRow(page: Page) {
  const cards = page.locator(".theme-grid .theme-card");
  await expect(cards).toHaveCount(4);
  const [first, second, third, fourth] = await cards.evaluateAll(items =>
    items.map(item => item.getBoundingClientRect().top));
  expect(first).toBe(second);
  expect(third).toBeGreaterThan(first);
  expect(third).toBe(fourth);
}

test("主题即时应用、覆盖弹窗与页面，并在刷新后保留", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "切换主题", exact: true });
  const logo = page.locator(".brand-mark svg");
  await expect(trigger).toHaveText("晴空信使");
  await expect(page.locator(".welcome .courier")).toBeVisible();
  await expect(page.locator(".sidebar-courier")).toBeHidden();
  const palettes = [
    { name: "晴空信使", id: "paper", primary: "rgb(75, 97, 238)", surface: "rgb(255, 255, 255)", chosen: "rgb(75, 97, 238)" },
    { name: "海上灯塔", id: "sky", primary: "rgb(75, 114, 150)", surface: "rgb(255, 255, 255)", chosen: "rgb(223, 234, 243)" },
    { name: "星落海湾", id: "tide", primary: "rgb(164, 217, 255)", surface: "rgb(19, 30, 51)", chosen: "rgb(33, 57, 96)" },
    { name: "青柠花园", id: "mint", primary: "rgb(50, 120, 94)", surface: "rgb(255, 254, 250)", chosen: "rgb(217, 239, 227)" },
  ];
  for (const palette of palettes) {
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "换一种心情" });
    await expect(dialog.locator(".theme-card")).toHaveCount(palettes.length);
    const option = dialog.getByRole("button", {
      name: palette.name,
      exact: true,
    });
    await option.click();
    await expect(option).toHaveAttribute("aria-pressed", "true");
    await expect(
      dialog.locator('.theme-card[aria-pressed="true"]'),
    ).toHaveCount(1);
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      palette.id,
    );
    await expect(dialog).toHaveCSS("background-color", palette.surface);
    await expect(page.locator("html")).toHaveCSS("color-scheme", palette.id === "tide" ? "dark" : "light");
    await expect(page.locator(".conversation-list")).toHaveCSS(
      "background-color",
      palette.surface,
    );
    await expect(dialog.getByRole("status")).toHaveText(
      `正在使用 ${palette.name}`,
    );
    if (palette.id === "tide") {
      await expect(option.locator(".tide-scene img")).toHaveCount(2);
      await expect(option.locator(".tide-stamp, .tide-planet")).toHaveCount(0);
    }
    await capture(page, `theme-picker-${palette.id}.png`);
    await dialog.getByRole("button", { name: "就用这个", exact: true }).click();
    await expect(trigger).toHaveText(palette.name);
    await expect(logo.locator("rect")).toHaveCSS("fill", palette.primary);
    await expect(logo.locator("path").first()).toHaveCSS("fill", palette.id === "tide" ? "rgb(16, 31, 58)" : "rgb(255, 255, 255)");
    await expect(trigger).toBeFocused();
    await expect(page.locator(".main-nav .active")).toHaveCSS(
      "background-color",
      palette.chosen,
    );
    const artwork = page.locator(palette.id === "mint" ? ".welcome .delivery" : ".welcome .courier");
    await expect(artwork).toBeVisible();
    await artwork.evaluate((image: HTMLImageElement) => image.decode());
    await expect(page.locator(".welcome .coastal-scene img")).toHaveCount(palette.id === "sky" ? 3 : 0);
    await expect(page.locator(".welcome .tide-scene img")).toHaveCount(palette.id === "tide" ? 4 : 0);
    if (palette.id === "tide") {
      await expect(page.locator(".welcome .tide-stamp")).toBeVisible();
      await expect(page.locator(".welcome .tide-planet")).toBeVisible();
    }
    await capture(page, `theme-${palette.id}-desktop.png`);
  }
  await page.reload();
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveText("青柠花园");
  await expect(logo.locator("rect")).toHaveCSS("fill", "rgb(50, 120, 94)");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mint");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await page.getByRole("button", { name: "存储管理", exact: true }).click();
  await expect(page.locator(".workspace")).toHaveCSS(
    "background-color",
    "rgb(255, 254, 250)",
  );
  await capture(page, "theme-mint-storage.png");
  await page.getByRole("button", { name: "个人资料", exact: true }).click();
  await expect(page.locator(".form-input").first()).toHaveCSS(
    "background-color",
    "rgb(244, 243, 238)",
  );
  await capture(page, "theme-mint-profile.png");
});

test("每个主题只请求一个资源包，头像选择和预览共用图片", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.protocol === "http:" && /\.(zip|webp)$/.test(url.pathname)) requests.push(url.pathname);
  });
  await page.goto("/");
  const profile = page.getByRole("button", { name: "个人资料", exact: true });
  await expect(profile.locator(".avatar-art")).toHaveAttribute("src", /^blob:/);
  expect(requests).toEqual(["/assets/paper.zip"]);
  for (const [theme, value] of [["晴空信使", "🚀"], ["海上灯塔", "🐼"], ["青柠花园", "🌈"], ["星落海湾", "🐳"]]) {
    if (theme !== "晴空信使") {
      await page.getByRole("button", { name: "切换主题", exact: true }).click();
      await page.getByRole("button", { name: theme, exact: true }).click();
      await page.getByRole("button", { name: "就用这个", exact: true }).click();
    }
    await profile.click();
    const options = page.locator(".avatar-options .avatar-art");
    await expect(options).toHaveCount(12);
    const urls = await options.evaluateAll(async items => Promise.all(items.map(async item => {
      const img = item as HTMLImageElement;
      await img.decode();
      return img.src;
    })));
    expect(new Set(urls).size).toBe(12);
    expect(urls.every(url => url.startsWith("blob:"))).toBe(true);
    const choice = page.getByRole("button", { name: `头像 ${value}`, exact: true });
    await choice.click();
    const src = await choice.locator("img").getAttribute("src");
    await expect(page.locator(".profile-identity .avatar-art")).toHaveAttribute("src", src!);
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(profile.getByRole("img", { name: value })).toHaveAttribute("src", /^blob:/);
  }
  expect(requests.sort()).toEqual(["/assets/mint.zip", "/assets/paper.zip", "/assets/sky.zip", "/assets/tide.zip"]);
  requests.length = 0;
  await page.reload();
  await expect(profile.locator(".avatar-art")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator(".welcome .tide-coast")).toBeVisible();
  expect(requests).toEqual(["/assets/tide.zip"]);
});

test("侧栏收起时隐藏个人文字，保留头像与状态", async ({ page }) => {
  await page.goto("/");
  const profile = page.getByRole("button", { name: "个人资料", exact: true });
  await expect(profile.locator("strong")).toBeVisible();
  await page.getByRole("button", { name: "收起侧栏" }).click();
  const checkCompact = async () => {
    await expect(profile.locator("strong")).toBeHidden();
    await expect(profile.locator("small")).toBeHidden();
    await expect(profile.locator(".avatar")).toBeVisible();
    await expect(page.getByRole("button", { name: "我的状态" })).toBeVisible();
    const offset = await profile.evaluate(el => {
      const avatar = el.querySelector(".avatar")!.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return avatar.left + avatar.width / 2 - bounds.left - bounds.width / 2;
    });
    expect(Math.abs(offset)).toBeLessThan(1);
  };
  await checkCompact();
  await page.getByRole("button", { name: "系统设置" }).click();
  await expect(page.getByRole("heading", { name: "系统设置" })).toBeVisible();
  await checkCompact();
  await page.getByRole("button", { name: "展开侧栏" }).click();
  await expect(profile.locator("strong")).toBeVisible();
  await page.setViewportSize({ width: 820, height: 820 });
  await checkCompact();
});

test("主题弹窗支持键盘、关闭后焦点恢复，以及中英文小屏布局", async ({
  page,
}) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "切换主题", exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectTwoThemesPerRow(page);
  await page.getByRole("button", { name: "青柠花园", exact: true }).focus();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mint");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.locator(".modal-overlay").click({ position: { x: 8, y: 8 } });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.setViewportSize({ width: 800, height: 600 });
  await trigger.click();
  await expectTwoThemesPerRow(page);
  const confirm = page.getByRole("dialog").getByRole("button", { name: "就用这个" });
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 842, height: 548 });
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/me");
  for (const language of ["zh-CN", "en"]) {
    if (language === "en") {
      await page.getByRole("button", { name: "语言", exact: true }).click();
      await page
        .getByRole("menuitemradio", { name: "English", exact: true })
        .click();
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator(".theme-trigger > span")).toBeVisible();
    await expect(page.locator(".theme-trigger > span")).toHaveText(
      language === "en" ? "Lighthouse at Sea" : "青柠花园",
    );
    await expectNoHorizontalOverflow(page);
    await page
      .getByRole("button", {
        name: language === "en" ? "Change theme" : "切换主题",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expectTwoThemesPerRow(page);
    await expect(dialog.getByRole("button", { name: language === "en" ? "Sky Courier" : "晴空信使" })).toBeVisible();
    const tide = dialog.getByRole("button", { name: language === "en" ? "Starfall Bay" : "星落海湾" });
    await expect(tide).toBeVisible();
    await expect(tide.locator("small")).toHaveText(language === "en" ? "Soft blue starlight" : "冰蓝夜色，星光如水");
    const bounds = await dialog.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(812);
    await expectNoHorizontalOverflow(page);
    await capture(page, `theme-picker-mobile-${language}.png`);
    await page.setViewportSize({ width: 360, height: 640 });
    await expectNoHorizontalOverflow(page);
    await dialog
      .getByRole("button", {
        name: language === "en" ? "Lime Garden" : "海上灯塔",
        exact: true,
      })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", language === "en" ? "mint" : "sky");
    expect(
      await dialog.evaluate(
        (element) => element.scrollHeight <= element.clientHeight + 1,
      ),
    ).toBe(true);
    await capture(page, `theme-picker-small-${language}.png`);
    await page.keyboard.press("Escape");
  }
});

test("保存的主题在应用加载前生效，未知偏好和受限存储不阻止使用", async ({
  page,
}) => {
  await page.route("**/src/main.tsx", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "" }),
  );
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await expect(page.locator("#boot-loading")).toHaveCSS("background-color", "rgb(242, 245, 255)");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f2f5ff");
  await capture(page, "theme-paper-loading.png");
  await page.evaluate(() => localStorage.setItem("hummingbird.theme", "forest"));
  await page.reload();
  await expect(page.locator("#boot-loading")).toBeVisible();
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /^data:image\/svg\+xml,/);
  await expect(page.locator("#boot-loading .boot-symbol rect")).toHaveCSS("fill", "rgb(75, 97, 238)");
  const favicon = await page.locator('link[rel="icon"]').getAttribute("href");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mint");
  await expect(page.locator("#boot-loading")).toHaveCSS(
    "background-color",
    "rgb(247, 245, 239)",
  );
  await capture(page, "theme-mint-loading.png");
  await page.evaluate(() => localStorage.setItem("hummingbird.theme", "tide"));
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator("#boot-loading")).toHaveCSS("background-color", "rgb(13, 20, 37)");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0d1425");
  await capture(page, "theme-tide-loading.png");
  await page.unroute("**/src/main.tsx");
  await page.evaluate(() =>
    localStorage.setItem("hummingbird.theme", "unknown"),
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: "切换主题", exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", favicon!);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await page.reload();
  await expect(page.locator(".theme-trigger")).toHaveText("晴空信使");
  await page.getByRole("button", { name: "切换主题", exact: true }).click();
  await page.getByRole("button", { name: "青柠花园", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mint");
});

test("主题替换沿用相近配色，旧值与未知值在启动后写回", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".theme-trigger")).toBeVisible();
  for (const [saved, expected] of [
    ["forest", "mint"], ["sunset", "sky"], ["night", "sky"], ["sky", "sky"], ["unknown", "paper"],
  ]) {
    await page.evaluate(value => localStorage.setItem("hummingbird.theme", value), saved);
    await page.reload();
    await expect(page.locator(".theme-trigger")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", expected);
    expect(await page.evaluate(() => localStorage.getItem("hummingbird.theme"))).toBe(expected);
  }
});

test("聊天中换主题保留草稿，薄荷贴纸由另一端确认接收", async ({ page, browser, baseURL }) => {
  const receiver = await browser.newPage({ locale: "zh-CN" });
  try {
    await page.goto("/");
    await receiver.goto(baseURL!);
    await setProfile(page, "贴纸发送方");
    await setProfile(receiver, "贴纸接收方");
    await openPeer(page, "贴纸接收方");
    await openPeer(receiver, "贴纸发送方");
    const draft = page.getByRole("textbox", { name: "消息内容" });
    await draft.fill("还没写完");
    await expect(page.locator(".sidebar-courier")).toBeVisible();
    await expect(page.locator(".send-button")).toHaveCSS("background-color", "rgb(75, 97, 238)");
    await page.getByRole("button", { name: "切换主题" }).click();
    await page.getByRole("button", { name: "青柠花园" }).click();
    await page.getByRole("button", { name: "就用这个" }).click();
    await expect(page.locator(".sidebar-courier")).toHaveCount(0);
    await expect(draft).toHaveValue("还没写完");
    await page.getByRole("button", { name: "选择表情" }).click();
    await expect(page.locator(".stickers > button")).toHaveCount(10);
    // Coffee doubles as an avatar. The attachment must contain only the original sticker.
    const coffee = page.getByRole("button", { name: "发送贴纸 喝一杯" });
    await expect(coffee.locator("img")).toHaveAttribute("src", /^blob:/);
    await coffee.click();
    const log = receiver.getByRole("log");
    await log.getByRole("button", { name: "接收", exact: true }).click();
    const sticker = log.getByRole("img", { name: "hummingbird-coffee.webp" });
    await expect(sticker).toBeVisible();
    await expect(log.locator(".sticker-bubble")).toBeVisible();
    await expect(receiver.locator(".peer-copy")).toContainText("贴纸 · 喝一杯");
    await sticker.evaluate((image: HTMLImageElement) => image.decode());
    await expect(page.getByRole("log")).toContainText("已送达");
    await expect(draft).toHaveValue("还没写完");
  } finally {
    await receiver.close();
  }
});

test("星落海湾在桌面和手机聊天中显示深色气泡、文件和草稿，切回海上灯塔后恢复", async ({ page, browser, baseURL }) => {
  const peer = await browser.newPage({ locale: "zh-CN" });
  try {
    await page.goto("/");
    await peer.goto(baseURL!);
    await setProfile(page, "小满");
    await setProfile(peer, "林屿");
    await openPeer(page, "林屿");
    await openPeer(peer, "小满");
    await sendText(peer, "周末去海边看日落，怎么样？");
    const received = page.locator(".message-row:not(.mine) .text-bubble");
    await expect(received).toBeVisible();
    await sendText(page, "好呀，还去上次那个灯塔吗？");
    await expect(peer.getByRole("log")).toContainText("灯塔");
    const draft = page.getByRole("textbox", { name: "消息内容" });
    await draft.fill("我带上相机。");
    const switchTheme = async (name: string) => {
      await page.getByRole("button", { name: "切换主题" }).click();
      await page.getByRole("button", { name, exact: true }).click();
      await page.getByRole("button", { name: "就用这个" }).click();
      await expect(draft).toHaveValue("我带上相机。");
    };
    await switchTheme("星落海湾");
    await peer.getByLabel("选择文件", { exact: true }).setInputFiles({
      name: "海边散步路线.txt", mimeType: "text/plain", buffer: Buffer.from("沿海边小路走到灯塔。"),
    });
    await page.getByRole("button", { name: "接收", exact: true }).click();
    await expect(page.getByRole("button", { name: "下载 海边散步路线.txt" })).toBeEnabled();
    for (const viewport of [{ width: 1320, height: 840 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await expect(page.locator(".chat-panel .tide-scene img")).toHaveCount(2);
      await expect(page.locator(".chat-panel :is(.tide-stamp, .tide-planet)")).toHaveCount(0);
      await expect(received).toHaveCSS("background-color", "rgb(30, 45, 72)");
      await expect(page.locator(".attachment-bubble")).toHaveCSS("background-color", "rgb(30, 45, 72)");
      await expect(page.locator(".mine .text-bubble")).toHaveCSS("color", "rgb(249, 251, 255)");
      await expect(page.locator(".send-button")).toHaveCSS("color", "rgb(16, 31, 58)");
      await expectNoHorizontalOverflow(page);
      await capture(page, `theme-tide-chat-${viewport.width}.png`);
    }
    await switchTheme("海上灯塔");
    await expect(page.locator(".tide-scene")).toHaveCount(0);
    await expect(received).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await switchTheme("晴空信使");
    await expect(page.locator(".mine .text-bubble")).toHaveCSS("background-color", "rgb(223, 230, 255)");
    await expect(page.locator(".send-button")).toHaveCSS("background-color", "rgb(75, 97, 238)");
    await expectNoHorizontalOverflow(page);
  } finally {
    await peer.close();
  }
});
