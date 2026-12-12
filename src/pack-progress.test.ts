import { describe, expect, it } from "vitest";
import t1 from "../content/packs/t1-finance-news/zh-CN/course.json";
import { loadCourse } from "./course";
import type { Course, LearnerState } from "./domain";
import {
  applyAnswer,
  compactAttempts,
  emptyLearnerState,
  getExercise,
  isFirstEncounter,
  isLessonDone,
  isLessonUnlocked,
  lessonKey,
  paidExerciseIds,
  startSession,
} from "./engine";
import { authoredCourse } from "./test-fixtures/authored-course";

// Lesson completion is scoped to its course pack.
const t1Course = t1 as unknown as Course;

describe("per-pack lesson progress", () => {
  it("stores lesson completion under a pack-qualified key", () => {
    expect(lessonKey(t1Course, "u1l1")).toBe("t1-finance-news/u1l1");
    expect(lessonKey(authoredCourse, "u1l1")).toBe("hedge-or-pledge/u1l1");
  });

  it("does not let one pack's progress unlock another pack's lessons", () => {
    const state = { ...emptyLearnerState(), completedLessonIds: ["t1-finance-news/u1l1"] };

    // T1 moved on.
    expect(isLessonDone(state, t1Course, "u1l1")).toBe(true);
    expect(isLessonUnlocked(state, t1Course, "u1l2")).toBe(true);

    // The hand-written pack did not.
    expect(isLessonDone(state, authoredCourse, "u1l1")).toBe(false);
    expect(isLessonUnlocked(state, authoredCourse, "u1l2")).toBe(false);
  });
});

const environment = {
  now: () => new Date("2026-12-03T09:00:00Z"),
  deviceId: "test",
  eventId: () => "evt",
  random: () => 0.5,
};

describe("per-pack exercise progress", () => {
  it("keeps XP and first-encounter evidence separate for the same exercise id, even after log compaction", async () => {
    const basics = await loadCourse("investing-basics", "en-US");
    const bonds = await loadCourse("t3-bonds-rates", "en-US");
    // Both packs teach bond in their first lesson, against different twins.
    const id = "u1l1-bond-s";
    function answer(course: Course, learner: LearnerState) {
      const session = startSession(course, "u1l1", environment);
      session.index = session.promptIds.indexOf(id);
      const exercise = getExercise(course, id);
      const correct = exercise.options![exercise.answer as number].text;
      return applyAnswer(course, learner, session, correct, environment);
    }

    const first = answer(basics, emptyLearnerState());
    expect(first.attempt.packId).toBe(basics.packId);
    const second = answer(bonds, first.state);
    expect(second.state.xp).toBe(20);
    expect(second.state.mastery["bond::yield"].unseenScenarioCorrect).toBe(true);
    expect(second.state.mastery["bond::stock"].unseenScenarioCorrect).toBe(true);

    const compacted = { ...second.state, attempts: compactAttempts(second.state.attempts, 1) };
    const translated = await loadCourse("investing-basics", "zh-CN");
    expect(paidExerciseIds(compacted, translated)).toEqual([id]);
    expect(paidExerciseIds(compacted, bonds)).toEqual([id]);
    expect(answer(translated, compacted).state.xp).toBe(20);
    expect(
      isFirstEncounter(compacted, getExercise(translated, id), startSession(translated, "u1l1", environment)),
    ).toBe(false);
  });

  it("recognizes old bilingual backups without rewriting them or suppressing another pack's XP", async () => {
    const id = "u1l1-match";
    const learner = emptyLearnerState();
    const session = startSession(t1Course, "u1l1", environment);
    session.index = session.promptIds.indexOf(id);
    const { attempt } = applyAnswer(t1Course, learner, session, "matched", environment);
    const old = { ...attempt, packId: undefined, contentVersion: "2026.10.27-t1" };
    learner.attempts = [old];
    learner.xp = 10;
    const english = await loadCourse(t1Course.packId, "en-US");
    const basics = await loadCourse("investing-basics", "en-US");
    expect(paidExerciseIds(learner, english)).toEqual([id]);
    expect(paidExerciseIds(learner, basics)).toEqual([]);
    expect(applyAnswer(english, learner, session, "matched", environment).state.xp).toBe(10);
    const other = startSession(basics, "u1l1", environment);
    other.index = other.promptIds.indexOf(id);
    expect(applyAnswer(basics, learner, other, "matched", environment).state.xp).toBe(20);
    expect(learner.attempts[0]).toBe(old);
    expect(learner.xp).toBe(10);
  });
});
