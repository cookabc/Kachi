/**
 * docs/vocabulary-system.md 里的总数（281/244/8/159）是 content/packs 的派生值。
 * 手写数字会静默过期，所以这里从内容源直接推导并比对；数字漂移时先改内容再改文档，
 * 测试会同时指出两边该是什么。
 */
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";

const root = path.join(__dirname, "..");
const packs = JSON.parse(fs.readFileSync(path.join(root, "content/packs/index.json"), "utf8")).packs;

const countPack = async (id) => {
  const src = path.join(root, "content/packs", id, "source.mjs");
  const generated = path.join(root, "content/packs", id, "en-US/course.json");
  if (fs.existsSync(src)) {
    const mod = await import(src);
    const lessonIds = new Set(
      fs.existsSync(generated)
        ? JSON.parse(fs.readFileSync(generated, "utf8")).lessons.map((l) => l.id)
        : mod.CONCEPTS.map((c) => c.lessonId).filter(Boolean),
    );
    return { concepts: mod.CONCEPTS.length, lessons: lessonIds.size };
  }
  if (fs.existsSync(generated)) {
    const course = JSON.parse(fs.readFileSync(generated, "utf8"));
    return { concepts: course.concepts.length, lessons: course.lessons.length };
  }
  throw new Error(`pack ${id} has neither source.mjs nor generated course.json`);
};

const collectConceptIds = async (id) => {
  const src = path.join(root, "content/packs", id, "source.mjs");
  const generated = path.join(root, "content/packs", id, "en-US/course.json");
  if (fs.existsSync(src)) return (await import(src)).CONCEPTS.map((c) => c.id);
  return JSON.parse(fs.readFileSync(generated, "utf8")).concepts.map((c) => c.id ?? c.conceptId);
};

test("文档总数与内容源一致", async () => {
  let entries = 0;
  let lessons = 0;
  for (const pack of packs) {
    const counted = await countPack(pack.id);
    entries += counted.concepts;
    lessons += counted.lessons;
    if (counted.concepts !== pack.conceptCount) {
      throw new Error(
        `registry conceptCount(${pack.conceptCount}) ≠ 实际(${counted.concepts})，pack=${pack.id}`,
      );
    }
  }
  const distinct = new Set();
  for (const pack of packs) {
    for (const id of await collectConceptIds(pack.id)) distinct.add(id);
  }

  const totals = { entries, distinct: distinct.size, packs: packs.length, lessons };
  const problems: string[] = [];
  // en 与 zh 两个镜像都带总数行，任一过期都算漂移。
  for (const [file, pattern] of [
    [
      "docs/vocabulary-system.md",
      /\*\*(\d+) course entries \/ (\d+) distinct meanings \/ (\d+) packs \/ (\d+) lessons\.\*\*/,
    ],
    [
      "docs/vocabulary-system.zh-CN.md",
      /\*\*(\d+) 条课程概念记录 \/ (\d+) 个独立词义 \/ (\d+) 个课包 \/ (\d+) 节课。\*\*/,
    ],
  ] as const) {
    const doc = fs.readFileSync(path.join(root, file), "utf8");
    const claimed = doc.match(pattern);
    if (!claimed) {
      problems.push(`${file} 缺少总数行`);
      continue;
    }
    const [docEntries, docDistinct, docPacks, docLessons] = claimed.slice(1).map(Number);
    if (
      docEntries !== totals.entries ||
      docDistinct !== totals.distinct ||
      docPacks !== totals.packs ||
      docLessons !== totals.lessons
    ) {
      problems.push(
        `${file} 过期：entries ${docEntries}→${totals.entries}, distinct ${docDistinct}→${totals.distinct}, packs ${docPacks}→${totals.packs}, lessons ${docLessons}→${totals.lessons}`,
      );
    }
  }
  if (problems.length) throw new Error(`文档总数过期：${problems.join("; ")}`);
});

test("registry conceptCount 与各 pack 内容源一致", async () => {
  for (const pack of packs) {
    const counted = await countPack(pack.id);
    if (counted.concepts !== pack.conceptCount) {
      throw new Error(`pack ${pack.id}: registry ${pack.conceptCount} ≠ 实际 ${counted.concepts}`);
    }
  }
});

test("both READMEs count the prompts and word pairs in each published language", () => {
  const english = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const chinese = fs.readFileSync(path.join(root, "README.zh-CN.md"), "utf8");
  for (const locale of ["en-US", "zh-CN"]) {
    const contrasts = new Set<string>();
    let prompts = 0;
    for (const { id, status } of packs) {
      if (status === "planned") continue;
      const course = JSON.parse(
        fs.readFileSync(path.join(root, "content/packs", id, locale, "course.json"), "utf8"),
      );
      for (const lesson of course.lessons) prompts += lesson.prompts.length;
      const ids = new Set(course.concepts.map((concept) => concept.id));
      for (const { id, mixUp } of course.concepts) {
        if (ids.has(mixUp) && id !== mixUp) contrasts.add([id, mixUp].sort().join("::"));
      }
    }
    const pairs = contrasts.size;
    if (
      !english.includes(`${prompts.toLocaleString("en-US")} prompts`) ||
      !chinese.includes(`${prompts} 道题`) ||
      !english.includes(`${pairs} confusion pairs`) ||
      !chinese.includes(`${pairs} 组易混词对`)
    ) {
      throw new Error(`README totals do not match ${locale}: ${prompts} prompts, ${pairs} pairs`);
    }
  }
});
