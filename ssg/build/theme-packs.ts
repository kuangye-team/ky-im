import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from "@zip.js/zip.js";
import { normalizePath, type Plugin } from "vite";
import { AVATAR_FILES } from "../src/config";
import { THEME_CONFIG, type ThemeId } from "../src/theme-config";

const root = fileURLToPath(new URL("../src/assets/themes/", import.meta.url));
const avatarSources: Partial<Record<ThemeId, ThemeId>> = { paper: "mint", tide: "sky" };

export async function buildThemePack(directory: string, avatarDirectory?: string) {
  // Sorted names and a fixed ZIP timestamp keep unchanged packs cacheable across builds.
  const artwork = new Map((await readdir(directory)).filter(name => name.endsWith(".webp"))
    .map(name => [name, join(directory, name)]));
  // Bundle shared avatars with the scene so a cold start only needs one theme pack.
  if (avatarDirectory) {
    for (const avatar of AVATAR_FILES.values()) {
      const name = `${avatar}.webp`;
      if (!artwork.has(name)) artwork.set(name, join(avatarDirectory, name));
    }
  }
  const names = [...artwork.keys()].sort();
  if (!names.length) throw new Error(`No theme artwork in ${directory}`);
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    level: 0, useWebWorkers: false, extendedTimestamp: false, lastModDate: new Date(2000, 0, 1),
  });
  for (const name of names) {
    await writer.add(name, new Uint8ArrayReader(await readFile(artwork.get(name)!)));
  }
  const bytes = await writer.close();

  // Let zip.js validate each local header and CRC at build time. STORE entries can
  // then be read directly with Blob.slice without parsing the ZIP on the client.
  const files: Record<string, [number, number]> = {};
  const reader = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false, checkSignature: true });
  try {
    for (const entry of await reader.getEntries()) {
      if (entry.directory || entry.compressionMethod !== 0) throw new Error(`Expected STORE: ${entry.filename}`);
      await entry.arrayBuffer();
      const start = entry.localDirectory!.dataOffset;
      files[entry.filename.slice(0, -5)] = [start, start + entry.uncompressedSize];
    }
  } finally {
    await reader.close();
  }
  return { bytes, files };
}

export function themePacks(): Plugin {
  const moduleId = "virtual:theme-packs";
  const devPacks = new Map<string, Uint8Array>();
  let dev = false;
  return {
    name: "hummingbird-theme-packs",
    configureServer(server) {
      dev = true;
      server.middlewares.use((req, res, next) => {
        const bytes = devPacks.get(req.url ?? "");
        if (!bytes) return next();
        res.writeHead(200, { "Content-Type": "application/zip", "Cache-Control": "no-store" });
        res.end(bytes);
      });
    },
    resolveId(id) {
      if (id === moduleId) return `\0${id}`;
    },
    async load(id) {
      if (id !== `\0${moduleId}`) return;
      const definitions = await Promise.all(THEME_CONFIG.options.map(async ({ id }) => {
        const directory = join(root, id);
        // Vite already watches src in dev and treats extra watch files as imports.
        if (!dev) this.addWatchFile(directory);
        const avatars = avatarSources[id];
        const { bytes, files } = await buildThemePack(directory, avatars && join(root, avatars));
        const name = `${id}.zip`;
        let url: string;
        if (dev) {
          const path = `/assets/${name}`;
          devPacks.set(path, bytes);
          url = JSON.stringify(path);
        } else {
          const ref = this.emitFile({ type: "asset", name, source: bytes });
          url = `import.meta.ROLLUP_FILE_URL_${ref}`;
        }
        return `${JSON.stringify(id)}:{url:${url},size:${bytes.length},files:${JSON.stringify(files)}}`;
      }));
      return `export const themePacks = {${definitions.join(",")}};`;
    },
    async handleHotUpdate({ file, server }) {
      if (file.startsWith(normalizePath(root)) && file.endsWith(".webp")) await server.restart();
    },
  };
}
