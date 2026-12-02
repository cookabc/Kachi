import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../content/packs/t7-options/en-US/course.json";
import zh from "../content/packs/t7-options/zh-CN/course.json";
import { artForSize } from "./art";
import { loadCourse, PACKS } from "./course";
import type { Course } from "./domain";
import { fillLeaksAnswer } from "./fill";
import { coursePairs } from "./pairs";
import { validateCourse } from "./schema";
import { findConcept } from "./vocabulary";

describe("t7 options", () => {
  it("registers as level 7 and loads both editions", async () => {
    expect(PACKS.find((p) => p.id === "t7-options")?.level).toBe(7);
    expect((await loadCourse("t7-options", "zh-CN")).packId).toBe("t7-options");
    expect((await loadCourse("t7-options", "en-US")).locale).toBe("en-US");
  });

  for (const raw of [en, zh]) {
    const course = raw as unknown as Course;
    it(`${course.locale} has usable explanations, provenance, art and non-leaking pair exercises`, () => {
      expect(validateCourse(course)).toEqual([]);
      expect(coursePairs(course).length).toBeGreaterThanOrEqual(10);
      for (const c of course.concepts) {
        expect(c.learning, c.id).toBeTruthy();
        expect(c.sourceIds.length, c.id).toBeGreaterThan(0);
        const art = artForSize(c.id, "hero", true);
        expect(art, c.id).not.toContain("joke");
        const src = art.match(/src="([^"]+)"/)?.[1];
        if (src) expect(existsSync(resolve("public", src.slice(1))), c.id).toBe(true);
        const prompts = course.lessons.flatMap((l) => l.prompts).filter((q) => q.termId === c.id);
        const twin = findConcept(course, c.mixUp)!;
        expect(
          prompts.some((q) => q.type === "meaning" && q.options?.some((o) => o.art === twin.id)),
          c.id,
        ).toBe(true);
        for (const q of prompts.filter((q) => q.type === "fill")) {
          expect(q.bank, q.id).toContain(twin.term);
          expect(fillLeaksAnswer(q.story!, q.answer as string), q.id).toBe(false);
        }
      }
      // The pair structure the pack is built around: every lesson split keeps
      // the twins facing each other, so mixUp must resolve in-pack.
      for (const c of course.concepts) {
        expect(
          course.concepts.some((x) => x.id === c.mixUp),
          c.id,
        ).toBe(true);
      }
      if (course.locale === "en-US") {
        const displayContent = JSON.stringify(course, (key, value) => (key === "termZh" ? undefined : value));
        expect(/[\u4e00-\u9fff]/.test(displayContent)).toBe(false);
      }
    });
  }

  it("keeps the alias identities distinct from hedge-or-pledge's options words", () => {
    // call option / put option are new identities; call and put remain the
    // level-6 pack's words, keyed by their own ids.
    expect(findConcept(en as unknown as Course, "call option")?.id).toBe("call option");
    expect(findConcept(zh as unknown as Course, "put option")?.id).toBe("put option");
    expect(findConcept(en as unknown as Course, "call")?.id).toBeUndefined();
    expect(findConcept(en as unknown as Course, "put")?.id).toBeUndefined();
  });
});
