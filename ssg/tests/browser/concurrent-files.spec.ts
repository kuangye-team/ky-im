import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { openPeer, setProfile } from "./helpers";

test("多个文件同时等待确认，可追加、独立拒收、交错接收及双向发送", async ({ browser, baseURL }) => {
  const a = await browser.newContext({ locale: "zh-CN" });
  const b = await browser.newContext({ locale: "zh-CN" });
  try {
    const alice = await a.newPage();
    const bob = await b.newPage();
    const errors: string[] = [];
    for (const page of [alice, bob]) page.on("pageerror", (error) => errors.push(error.message));
    await alice.goto(baseURL!);
    await setProfile(alice, "并行发送方");
    await bob.goto(baseURL!);
    await setProfile(bob, "并行接收方");
    await openPeer(alice, "并行接收方");
    await openPeer(bob, "并行发送方");
    const row = (page: Page, name: string) => page.locator(".message-row").filter({ hasText: name });
    const files = ["先保留.txt", "可拒收.txt", "后接收一.bin", "后接收二.bin", "追加.txt"].map((name, index) => ({
      name,
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(384 * 1024 + index, index + 1),
    }));
    await alice.getByLabel("选择文件", { exact: true }).setInputFiles(files.slice(0, 4));
    await expect(bob.getByRole("button", { name: "接收", exact: true })).toHaveCount(4);
    await alice.getByLabel("选择文件", { exact: true }).setInputFiles(files[4]);
    await expect(bob.getByRole("button", { name: "接收", exact: true })).toHaveCount(5);
    await expect(alice.getByText("等待对方确认", { exact: true })).toHaveCount(5);
    for (const [page, name] of [[alice, "sender"], [bob, "receiver"]] as const)
      await page.screenshot({ path: `../temp/screenshot/concurrent-files-${name}.png`, fullPage: true });

    await row(bob, files[1].name).getByRole("button", { name: "拒收", exact: true }).click();
    await expect(row(alice, files[1].name).getByText("发送失败", { exact: true })).toBeVisible();
    for (const file of [files[4], files[3], files[2]])
      await row(bob, file.name).getByRole("button", { name: "接收", exact: true }).click();
    for (const file of files.slice(2)) {
      await expect(row(alice, file.name).getByText("已送达", { exact: true })).toBeVisible();
      const downloading = bob.waitForEvent("download");
      await row(bob, file.name).getByRole("button", { name: `下载 ${file.name}`, exact: true }).click();
      const download = await downloading;
      expect(await readFile((await download.path())!)).toEqual(file.buffer);
    }
    await expect(row(bob, files[0].name).getByRole("button", { name: "接收", exact: true })).toBeEnabled();
    await bob.getByLabel("选择文件", { exact: true }).setInputFiles({
      name: "回复.txt", mimeType: "text/plain", buffer: Buffer.from("双向发送"),
    });
    await row(alice, "回复.txt").getByRole("button", { name: "接收", exact: true }).click();
    await expect(row(bob, "回复.txt").getByText("已送达", { exact: true })).toBeVisible();
    await row(bob, files[0].name).getByRole("button", { name: "接收", exact: true }).click();
    await expect(row(alice, files[0].name).getByText("已送达", { exact: true })).toBeVisible();
    await bob.screenshot({ path: "../temp/screenshot/concurrent-files-completed.png", fullPage: true });
    expect(errors).toEqual([]);
  } finally {
    await a.close();
    await b.close();
  }
});

test("超过八个文件时排队，取消等待项后其余文件依次送达", async ({ page: sender, browser, baseURL }) => {
  const receiver = await browser.newPage({ locale: "zh-CN" });
  try {
    await sender.goto("/");
    await setProfile(sender, "批量发送方");
    await receiver.goto(baseURL!);
    await setProfile(receiver, "批量接收方");
    await openPeer(sender, "批量接收方");
    await openPeer(receiver, "批量发送方");
    const files = Array.from({ length: 12 }, (_, i) => ({
      name: `附件-${String(i + 1).padStart(2, "0")}.txt`,
      mimeType: "text/plain",
      buffer: Buffer.from("内容 " + i),
    }));
    await sender.getByLabel("选择文件", { exact: true }).setInputFiles(files);
    const accept = receiver.getByRole("button", { name: "接收", exact: true });
    await expect(accept).toHaveCount(8);
    await expect(sender.getByText("等待发送", { exact: true })).toHaveCount(4);
    const waiting = sender.locator(".message-row").filter({ hasText: files[8].name });
    await expect(waiting.getByRole("button", { name: "转发消息" })).toBeDisabled();
    await expect(waiting.getByRole("button", { name: /下载/ })).toBeDisabled();
    await waiting.scrollIntoViewIfNeeded();
    await sender.screenshot({ path: "../temp/screenshot/file-queue-waiting.png", animations: "disabled" });
    await waiting.getByRole("button", { name: "取消", exact: true }).click();
    await expect(waiting).toContainText("已取消");
    await expect(sender.getByText("等待发送", { exact: true })).toHaveCount(3);
    await expect(accept).toHaveCount(8);
    for (let i = 0; i < 11; i++) await accept.first().click();
    await expect(sender.getByText("已送达", { exact: true })).toHaveCount(11);
    await expect(sender.getByText("等待发送", { exact: true })).toHaveCount(0);
    await expect(receiver.locator(".message-row")).toHaveCount(11);
    await expect(receiver.getByRole("log")).not.toContainText(files[8].name);
    await expect(sender.getByText("发送失败", { exact: true })).toHaveCount(0);
  } finally {
    await receiver.close();
  }
});
