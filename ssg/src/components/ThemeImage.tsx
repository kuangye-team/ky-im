import { useSyncExternalStore } from "react";
import { themePacks } from "virtual:theme-packs";
import type { ThemeId } from "../theme-config";

const downloads = new Map<ThemeId, Promise<Blob>>();

async function download(theme: ThemeId) {
  const { url, size } = themePacks[theme];
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Theme ${theme}: HTTP ${response.status}`);
  const archive = await response.blob();
  if (archive.size !== size) throw new Error(`Incomplete theme: ${theme}`);
  return archive;
}

// Share the in-flight download across all icons, avatars, previews and stickers.
export async function themeBlob(theme: ThemeId, name: string) {
  const range = themePacks[theme].files[name];
  if (!range) throw new Error(`Missing artwork: ${theme}/${name}`);
  let archive = downloads.get(theme);
  if (!archive) {
    archive = download(theme).catch(error => {
      downloads.delete(theme);
      throw error;
    });
    downloads.set(theme, archive);
  }
  return (await archive).slice(range[0], range[1], "image/webp");
}

function createImage(theme: ThemeId, name: string) {
  let url: string | undefined;
  const listeners = new Set<() => void>();
  async function load() {
    try {
      const blob = await themeBlob(theme, name);
      if (!listeners.size || url) return;
      url = URL.createObjectURL(blob);
      for (const notify of listeners) notify();
    } catch {
      // Keep the emoji fallback and retry when connectivity returns.
      if (listeners.size) window.addEventListener("online", load, { once: true });
    }
  }
  return {
    snapshot: () => url,
    subscribe(notify: () => void) {
      listeners.add(notify);
      if (listeners.size === 1) void load();
      return () => {
        listeners.delete(notify);
        if (listeners.size) return;
        window.removeEventListener("online", load);
        if (url) URL.revokeObjectURL(url);
        url = undefined;
      };
    },
  };
}

const images = new Map<string, ReturnType<typeof createImage>>();

export function ThemeImage({ theme, name, className, alt = "" }: {
  theme: ThemeId;
  name: string;
  className?: string;
  alt?: string;
}) {
  const key = `${theme}/${name}`;
  let image = images.get(key);
  if (!image) {
    image = createImage(theme, name);
    images.set(key, image);
  }
  const url = useSyncExternalStore(image.subscribe, image.snapshot);
  if (!url) return alt ? <span>{alt}</span> : null;
  return <img src={url} alt={alt} className={className} />;
}

export function ThemeCourier({ theme }: { theme: ThemeId }) {
  const name = theme === "mint" ? "delivery" : "courier";
  return <ThemeImage className={name} theme={theme} name={name} />;
}

export function SkyClouds() {
  return <>
    <ThemeImage className="cloud west" theme="sky" name="west" />
    <ThemeImage className="cloud east" theme="sky" name="east" />
  </>;
}

export function TideScene({ decorated = false }: { decorated?: boolean }) {
  return <span className="tide-scene" aria-hidden="true">
    <ThemeImage className="tide-stars" theme="tide" name="stars" />
    {decorated && <>
      <ThemeImage className="tide-stamp" theme="tide" name="stamp" />
      <ThemeImage className="tide-planet" theme="tide" name="ringed-planet" />
    </>}
    <ThemeImage className="tide-coast" theme="tide" name="coast" />
  </span>;
}
