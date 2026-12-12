import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import art from "../content/art-manifest.json" with { type: "json" };
import audio from "../content/audio-manifest.json" with { type: "json" };
import registry from "../content/packs/index.json" with { type: "json" };

const dist = process.argv[2] ?? fileURLToPath(new URL("../dist/", import.meta.url));
const html = await readFile(join(dist, "index.html"), "utf8");
const worker = await readFile(join(dist, "sw.js"), "utf8");
const manifest = JSON.parse(await readFile(join(dist, "manifest.webmanifest"), "utf8"));
const files = await readdir(join(dist, "assets"));

// Count all eagerly requested JS, including any modulepreload dependencies.
// Splitting a large entry into multiple eager files must not bypass the budget.
const links = new Set(Array.from(html.matchAll(/(?:src|href)="(\/[^"]+)"/g), (match) => match[1]));
const scripts = [...links].filter((path) => path.endsWith(".js"));
assert.ok(scripts.length, "No JS entry in index.html.");
let initialBytes = 0;
for (const script of scripts) initialBytes += (await stat(join(dist, script))).size;
assert.ok(initialBytes <= 650000, "Initial JS exceeds 650 kB; review eager dependencies.");

const courses = files.filter((file) => /^course-.*\.js$/.test(file));
assert.equal(
  courses.length,
  // Every edition is a lazy chunk except the bundled default (level 1, English).
  registry.packs.filter((pack) => pack.status !== "planned").length * 2 - 1,
  "Every course edition except the bundled default must be its own lazy chunk.",
);

// Start from source references, not just files present in the build. Otherwise a
// missing clip or illustration also vanishes from the precache without warning.
const required = new Set(["/index.html", ...links, ...manifest.icons.map((icon) => icon.src)]);
for (const { file } of Object.values(art.concepts)) {
  required.add(file);
  required.add(file.replace(/\.webp$/, "@128.webp"));
}
for (const { us, gb } of Object.values(audio.words)) {
  required.add(us);
  required.add(gb);
}
for (const file of files.filter((file) => /\.(js|css)$/.test(file))) {
  required.add(`/assets/${file}`);
  if (file.endsWith(".css")) {
    const css = await readFile(join(dist, "assets", file), "utf8");
    assert.ok(Buffer.byteLength(css) <= 100000, "CSS exceeds 100 kB.");
    for (const [, url] of css.matchAll(/url\(["']?(\/[^)"']+)/g)) required.add(url);
  }
}

const cached = new Set(
  Array.from(worker.matchAll(/\burl["']?\s*:\s*["']([^"']+)["']/g), (match) => `/${match[1]}`),
);
for (const path of required) {
  assert.ok(cached.has(path), `Offline precache missing ${path}`);
  const record = await stat(join(dist, path));
  assert.ok(record.isFile() && record.size > 0, `Invalid or empty offline file ${path}`);
}
console.log(
  `Build boundary PASS: ${courses.length} lazy course editions, ${initialBytes} initial JS bytes, ${required.size} offline assets verified.`,
);
