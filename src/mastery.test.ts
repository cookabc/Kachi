import { describe, expect, it } from "vitest";
import { loadCourse, PACKS } from "./course";
import type { AttemptEvent, Course, LearnerState } from "./domain";
import {
  applyAnswer,
  emptyLearnerState,
  isFirstEncounter,
  isVerifiedMastery,
  missHistory,
  startSession,
} from "./engine";
import { coursePairs } from "./pairs";
import { authoredCourse as course } from "./test-fixtures/authored-course";

// "Verified mastery" is a product promise: three correct answers in a row, in
// at least two exercise formats, including a scenario the learner had never
// met. Before this suite existed the promise was unreachable — the "unseen
// scenario" flag read a field no pack ever set (0 of 481 prompts), so the
// predicate was permanently false and nothing caught it because no test ever
// asserted the positive case.
const environment = {
  now: () => new Date("2026-10-27T09:00:00.000Z"),
  random: () => 0.5,
  deviceId: "test-device",
  eventId: (() => {
    let n = 0;
    return () => `evt-${++n}`;
  })(),
};

function correctAnswerFor(exercise: { type: string; answer?: unknown; options?: Array<{ text: string }> }) {
  if (exercise.type === "truefalse") return exercise.answer as boolean;
  if (exercise.type === "fill") return exercise.answer as string;
  if (exercise.type === "match") return "matched";
  const index = exercise.answer as number;
  return exercise.options?.[index]?.text ?? "";
}

/** Play a lesson top to bottom, answering everything correctly. */
function playLessonClean(course: Course, state: LearnerState, lessonId: string) {
  let session = startSession(course, lessonId, environment);
  let working = state;
  const lesson = course.lessons.find((item) => item.id === lessonId)!;
  for (const exercise of lesson.prompts) {
    const result = applyAnswer(course, working, session, correctAnswerFor(exercise), environment);
    working = result.state;
    session = result.session;
  }
  return working;
}

describe("verified mastery is reachable", () => {
  it("marks a scenario the learner has never answered as a first encounter", () => {
    // u1l1-* prompts include scenarios; before any attempts they are all new.
    const session = startSession(course, "u1l1", environment);
    const scenario = course.lessons
      .find((lesson) => lesson.id === "u1l1")
      ?.prompts.find((prompt) => prompt.type === "scenario");
    expect(scenario).toBeDefined();
    if (!scenario) return;
    const fresh = emptyLearnerState();
    expect(isFirstEncounter(fresh, scenario, session)).toBe(true);
  });

  it("does not call the same scenario unseen once it has been answered", () => {
    const session = startSession(course, "u1l1", environment);
    const scenario = course.lessons
      .find((lesson) => lesson.id === "u1l1")
      ?.prompts.find((prompt) => prompt.type === "scenario");
    if (!scenario) return;
    const answered: AttemptEvent = {
      eventId: "e1",
      deviceId: "d",
      contentVersion: course.contentVersion,
      engineVersion: "test",
      exerciseId: scenario.id,
      conceptIds: scenario.termIds,
      confusionPairId: undefined,
      exerciseType: scenario.type,
      answer: "x",
      correct: false,
      hintUsed: false,
      latencyMs: 0,
      occurredAt: "2026-10-01T00:00:00.000Z",
    };
    const state: LearnerState = { ...emptyLearnerState(), attempts: [answered] };
    expect(isFirstEncounter(state, scenario, session)).toBe(false);
  });

  it.each(PACKS)("can verify every pair in $id with first-encounter scenario evidence", async (pack) => {
    for (const lang of ["en-US", "zh-CN"] as const) {
      const published = await loadCourse(pack.id, lang);
      let learner = emptyLearnerState();
      for (const lesson of published.lessons) {
        learner = playLessonClean(published, learner, lesson.id);
      }
      for (const pair of coursePairs(published)) {
        const evidence = learner.mastery[pair.id];
        expect(evidence?.unseenScenarioCorrect, `${lang} ${pair.id} needs a scenario`).toBe(true);
        expect(isVerifiedMastery(evidence), `${lang} ${pair.id}`).toBe(true);
      }
    }
  });

  it("still withholds verified mastery when evidence is one format only", () => {
    const pairId = "hedge::pledge";
    const thin = {
      confusionPairId: pairId,
      consecutiveCorrect: 5,
      lapses: 0,
      evidenceTypes: ["meaning" as const],
      unseenScenarioCorrect: true,
      schedulerVersion: "test",
    };
    expect(isVerifiedMastery(thin)).toBe(false);
  });
});

describe("missHistory (mistake book)", () => {
  it("aggregates failed attempts per concept, worst first, ignoring retries", () => {
    const attempt = (id: string, conceptIds: string[], correct: boolean, at: string, isRetry = false) => ({
      eventId: id,
      deviceId: "d",
      contentVersion: "v",
      engineVersion: "v",
      exerciseId: id,
      conceptIds,
      confusionPairId: undefined,
      exerciseType: "meaning" as const,
      answer: "x",
      correct,
      hintUsed: false,
      latencyMs: 0,
      occurredAt: at,
      isRetry,
    });
    const state = {
      ...emptyLearnerState(),
      attempts: [
        attempt("e1", ["hedge"], false, "2026-10-20T00:00:00Z"),
        attempt("e2", ["hedge"], false, "2026-10-25T00:00:00Z"),
        attempt("e3", ["pledge"], false, "2026-10-26T00:00:00Z"),
        // Retries are practice replays, not fresh evidence of missing it.
        attempt("e4", ["pledge"], false, "2026-10-27T00:00:00Z", true),
        // Correct answers never appear in the mistake book.
        attempt("e5", ["margin"], true, "2026-10-27T01:00:00Z"),
      ],
    };
    const history = missHistory(state);
    expect(history.map((h) => h.conceptId)).toEqual(["hedge", "pledge"]);
    expect(history[0].misses).toBe(2);
    expect(history[0].lastMissedAt).toBe("2026-10-25T00:00:00Z");
  });
});
