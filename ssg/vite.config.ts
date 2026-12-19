import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { LANGUAGE_CONFIG, LOADING_CONFIG, rtcMessageSizeFromEnv } from "./src/config";
import { THEME_CONFIG } from "./src/theme-config";
import { pageNames } from "./src/pages";
import { minify } from "html-minifier-terser";
import { VitePWA } from "vite-plugin-pwa";
import { appIcons, brandSvg } from "./build/app-icons";
import { themePacks } from "./build/theme-packs";
import { cloudflareEnv } from "./build/cloudflare-env";

export default defineConfig(({ mode, command }) => {
  // Cloudflare 构建从 Wrangler vars 读取，其余构建使用 ssg/.env*。
  const desktop = mode === "desktop";
  const android = mode === "android";
  const native = desktop || android;
  const cloudflare = mode === "cloudflare";
  const root = fileURLToPath(new URL(".", import.meta.url));
  const env: Record<string, string> = cloudflare ? {} : loadEnv(mode, root, "");
  const cloudflareConfig = cloudflare ? cloudflareEnv(root) : {};
  rtcMessageSizeFromEnv(cloudflare
    ? JSON.parse(cloudflareConfig.define?.["import.meta.env.VITE_RTC_MAX_MESSAGE_SIZE"] ?? "null")
    : env.VITE_RTC_MAX_MESSAGE_SIZE);
  const releaseVersion = String(process.env.RELEASE_VERSION || env.RELEASE_VERSION || JSON.parse(cloudflareConfig.define?.["import.meta.env.RELEASE_VERSION"] || '"0.1.0"')).trim().replace(/^v/, "");
  if (!/^[A-Za-z0-9][A-Za-z0-9.+-]{0,63}$/.test(releaseVersion)) throw new Error("Invalid RELEASE_VERSION");
  const port = native ? 1420 : Number(env.WEB_PORT || 5173);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("WEB_PORT 必须是 1–65535 之间的整数");

  return {
    root,
    ...cloudflareConfig,
    cacheDir: fileURLToPath(new URL(`../temp/cache/vite/${mode}`, import.meta.url)),
    define: {
      ...cloudflareConfig.define,
      "import.meta.env.VITE_DESKTOP": JSON.stringify(desktop),
      "import.meta.env.VITE_ANDROID": JSON.stringify(android),
      "import.meta.env.TAURI_ENV_PLATFORM": JSON.stringify(android ? "android" : desktop ? process.env.TAURI_ENV_PLATFORM || "" : ""),
      "import.meta.env.RELEASE_VERSION": JSON.stringify(releaseVersion),
    },
    plugins: [
      // Cached dependencies now live outside node_modules; skip React transforms for them.
      react({ exclude: [/\/node_modules\//, /\/temp\/cache\//] }),
      appIcons(),
      themePacks(),
      cloudflare && {
        name: "cloudflare-page-routes",
        generateBundle() {
          // Only rewrite known page links. A missing asset must never resolve to HTML.
          this.emitFile({
            type: "asset",
            fileName: "_redirects",
            source: Object.keys(pageNames)
              .flatMap((page) => [`/${page} / 200`, `/${page}/ / 200`])
              .join("\n"),
          });
        },
      },
      VitePWA({
        disable: native,
        // The app prompts before activating an update or reloading an open window.
        registerType: "prompt",
        injectRegister: "auto",
        // The entry bundle supplies the manifest and its Data URL icons.
        manifest: false,
        integration: {
          configureOptions({ root, build }, options) {
            // Workbox verifies the bundles on install and can safely refill a missing cache entry.
            if (!options.workbox) return;
            options.workbox.manifestTransforms = [async (manifest) => {
              for (const entry of manifest) {
                if (!/\.(js|css)$/.test(entry.url)) continue;
                const bytes = await readFile(resolve(root, build.outDir, entry.url));
                entry.integrity = "sha256-" + createHash("sha256").update(bytes).digest("base64");
              }
              return { manifest };
            }];
          },
        },
        workbox: {
          cacheId: "hummingbird",
          // The offline app shell includes a single JS bundle. Workbox measures its uncompressed size.
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          // Control first-time visits too, while updated workers still wait for consent.
          clientsClaim: true,
          globPatterns: ["**/*.{js,css,html,svg,png,webp,woff2,zip}"],
          navigateFallbackDenylist: [
            /^\/(?:api|assets)(?:[/?]|$)/,
            /^\/[^?]*\.[^/?]+(?:\?|$)/,
            /[?&]__hb_retry=/,
          ],
          // Only the application shell is cached; signaling stays on the network.
          runtimeCaching: [],
        },
      }),
      {
        name: "inline-loading-config",
        transformIndexHtml: {
          order: "pre",
          handler: (html) =>
            html
              .replace('/src/main.tsx', android ? '/src/android-main.ts' : '/src/main.tsx')
              .replace("__ANDROID_ZOOM_LIMIT__", android ? ", maximum-scale=1, user-scalable=no" : "")
              .replace("__BOOT_BIRD__", () => brandSvg)
              .replace("__THEME_CONFIG__", () =>
                JSON.stringify(THEME_CONFIG).replace(/</g, "\\u003c"),
              )
              .replace(
                "/* __BOOT_THEME__ */",
                Object.entries(LOADING_CONFIG.theme)
                  .map(([name, value]) => `--boot-${name}: ${value};`)
                  .join("\n"),
              )
              .replace("__BOOT_CONFIG__", () =>
                JSON.stringify({
                  language: LANGUAGE_CONFIG,
                  copy: LOADING_CONFIG.copy,
                  retryFromNetwork: command === "build" && !native,
                }).replace(/</g, "\\u003c"),
              ),
        },
      },
      android && {
        name: "android-webview-compatibility",
        transformIndexHtml() {
          // This also runs on the original Android 7 WebView, which ignores module scripts.
          return [{ tag: "script", injectTo: "body", children: `
            if (!window.BigInt || !window.AbortSignal || typeof AbortSignal.any !== "function") {
              var chinese = /^zh/i.test(navigator.language || "");
              document.getElementById("boot-brand").textContent = chinese ? "蜂鸟" : "Hummingbird";
              document.getElementById("boot-tagline").textContent = "";
              document.getElementById("boot-message").textContent = chinese
                ? "请在应用商店更新 Android System WebView 或 Chrome，然后重新打开蜂鸟。"
                : "Update Android System WebView or Chrome in your app store, then reopen Hummingbird.";
              document.querySelector(".boot-orbit").hidden = true;
            }
          ` }];
        },
      },
      {
        name: "minify-production-html",
        apply: "build",
        transformIndexHtml: {
          order: "post",
          // 在 Vite 完成资源链接替换后，压缩 HTML 和首屏内嵌 CSS/JS。
          handler: (html) => {
            // CSS 异步下载，避免阻塞内嵌 loading 的首次绘制。
            // index.html 会等样式与应用都就绪再移除遮罩，避免无样式闪屏。
            const nonBlockingHtml = html.replace(
              /<link\b[^>]*\brel="stylesheet"[^>]*>/g,
              (tag) =>
                tag.replace(
                  "<link",
                  '<link media="print" data-app-style onload="this.media=\'all\'" onerror="this.dataset.failed=\'true\'"',
                ),
            );
            return minify(nonBlockingHtml, {
              collapseWhitespace: true,
              removeComments: true,
              minifyCSS: true,
              minifyJS: true,
            });
          },
        },
      },
    ],
    server: {
      // 开发服务器：监听局域网，端口占用时直接报错，避免悄悄切换来源。
      port,
      strictPort: true,
      host: android && process.env.TAURI_DEV_HOST ? process.env.TAURI_DEV_HOST : native ? "localhost" : "0.0.0.0",
      proxy: {
        "/api": {
          // 仅开发代理使用；生产信令地址由 VITE_SIGNAL_URL 决定。
          target: env.API_HOST || "http://127.0.0.1:8080",
          ws: true,
        },
      },
    },
    // 静态产物可由 Rust 服务、反向代理或 Cloudflare Workers Static Assets 托管。
    build: {
      outDir: android ? "android-dist" : desktop ? "desktop-dist" : "dist",
      rollupOptions: {
        // 将动态导入合并到入口，网页和桌面构建的 assets 均只输出一个 JS。
        output: { inlineDynamicImports: true },
      },
    },
  };
});
