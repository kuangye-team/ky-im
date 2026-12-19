import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Keep drive letters out of tar arguments on Windows.
export function createArchive(output, stage, entries) {
  const cwd = dirname(output);
  execFileSync("tar", ["-czf", basename(output), "-C", relative(cwd, stage), ...entries], {
    cwd, env: { ...process.env, COPYFILE_DISABLE: "1" }, stdio: "inherit",
  });
}

// Same format as ky-studio. Only dist/ is public in the IM server.
export async function packResources(web, output, version) {
  output = resolve(output);
  version = version.trim().replace(/^v/, "");
  if (!/^[A-Za-z0-9][A-Za-z0-9.+-]{0,63}$/.test(version)) throw new Error("Invalid release version");
  await mkdir(dirname(output), { recursive: true });
  const work = await mkdtemp(join(dirname(output), "packing-"));
  const stage = join(work, "contents");
  try {
    await cp(web, join(stage, "dist"), {
      recursive: true,
      filter: file => !basename(file).startsWith("."),
    });
    const files = {};
    for (const entry of await readdir(stage, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory()) continue;
      if (!entry.isFile()) throw new Error(`Unexpected resource: ${entry.name}`);
      const path = join(entry.parentPath, entry.name);
      const key = relative(stage, path).split(sep).join("/");
      const bytes = await readFile(path);
      if (!bytes.length) throw new Error(`Empty resource: ${key}`);
      files[key] = createHash("sha256").update(bytes).digest("hex");
    }
    const html = await readFile(join(stage, "dist/index.html"), "utf8");
    for (const key of ["dist/licenses/index.json", ...Array.from(
      html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), match => "dist" + match[1],
    )]) {
      if (!files[key]) throw new Error(`Missing resource: ${key}`);
    }
    await writeFile(join(stage, "manifest.json"), JSON.stringify({ format: 1, version, files }));
    const archive = join(work, "resources.pak");
    createArchive(archive, stage, ["manifest.json", "dist"]);
    await rename(archive, output);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await packResources(resolve(process.argv[2]), process.argv[3], process.argv[4] || process.env.RELEASE_VERSION || "0.1.0");
}
