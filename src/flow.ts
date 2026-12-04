import type { Concept, Course, Exercise, LearnerState, SessionState } from "./domain";
import { duePairIds, isLessonUnlocked, recentMissTermIds } from "./engine";
import { findConcept } from "./vocabulary";

export const PRACTICE_ROUND = 10;

/* A presentation copy of a published exercise: shuffled options/bank/columns
   plus the derived correct text. Published content is never mutated. */
export interface PresentedExercise extends Exercise {
  correctText?: string;
  left: Array<{ id: string; text: string }>;
  right: Array<{ id: string; text: string }>;
}

export interface Summary {
  gained: number;
  xpHit: number;
  xpDone: number;
  xpPerfect: number;
  correct: number;
  total: number;
  mix: string[];
}

export type TeachMode = "first" | "recap";

export function conceptOf(course: Course, id: string): Concept | undefined {
  return findConcept(course, id);
}

export function realTermIds(prompt: Exercise, course: Course): string[] {
  return (prompt.termIds ?? []).filter((id) => conceptOf(course, id) !== undefined);
}

function shuffle<T>(arr: T[], random: () => number): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const t = copy[i];
    copy[i] = copy[j];
    copy[j] = t;
  }
  return copy;
}

/**
 * A presentation copy of a published exercise. `random` is injectable so the
 * session reducer can be driven deterministically in tests; production passes
 * the environment's generator.
 */
export function present(prompt: Exercise, random: () => number = Math.random): PresentedExercise {
  const copy: PresentedExercise = { ...prompt, left: [], right: [] };
  if (prompt.type === "match" && prompt.pairs) {
    copy.left = shuffle(
      prompt.pairs.map((pair) => ({ id: pair.id, text: pair.left })),
      random,
    );
    copy.right = shuffle(
      prompt.pairs.map((pair) => ({ id: pair.id, text: pair.right })),
      random,
    );
  }
  if (prompt.options && typeof prompt.answer === "number") {
    copy.correctText = prompt.options[prompt.answer]?.text;
    copy.options = shuffle(prompt.options, random);
  }
  if (prompt.type === "fill" && prompt.bank) copy.bank = shuffle(prompt.bank, random);
  return copy;
}

function primaryTermIds(course: Course, lesson: Course["lessons"][number]): string[] {
  const ids: string[] = [];
  lesson.prompts.forEach((prompt) => {
    if (prompt.termId && conceptOf(course, prompt.termId) && ids.indexOf(prompt.termId) === -1)
      ids.push(prompt.termId);
  });
  return ids;
}

function unitTermIds(course: Course, unit: number): string[] {
  const ids: string[] = [];
  course.concepts.forEach((concept) => {
    if (concept.unit === unit && ids.indexOf(concept.id) === -1) ids.push(concept.id);
  });
  return ids;
}

/** The published twin of a concept, if its declared mix-up resolves. */
export function twinOf(course: Course, id: string): string | undefined {
  const concept = conceptOf(course, id);
  if (!concept || concept.mixUp === id) return undefined;
  return conceptOf(course, concept.mixUp) ? concept.mixUp : undefined;
}

/**
 * Pair leads, in order: the terms that open a teach card. Kachi teaches a word
 * together with the word it gets confused with, so a term whose twin already
 * appeared on an earlier card (selloff, after rally/selloff) needs no card of
 * its own. `covered` carries what earlier lessons already showed.
 */
function pairLeads(course: Course, ids: string[], covered: Set<string>): string[] {
  const leads: string[] = [];
  for (const id of ids) {
    if (covered.has(id)) continue;
    leads.push(id);
    covered.add(id);
    const twin = twinOf(course, id);
    if (twin) covered.add(twin);
  }
  return leads;
}

function coveredBefore(course: Course, lesson: Course["lessons"][number]): Set<string> {
  const covered = new Set<string>();
  const here = course.lessons.findIndex((item) => item.id === lesson.id);
  course.lessons.forEach((item, index) => {
    if (item.unit !== lesson.unit || item.review || index >= here) return;
    pairLeads(course, primaryTermIds(course, item), covered);
  });
  return covered;
}

// A review recaps every pair in the unit; a normal lesson introduces the pairs
// not already shown by earlier lessons of the same unit. `terms` holds pair
// leads — each one is rendered with its twin beside it.
export function teachPlan(
  lesson: Course["lessons"][number],
  course: Course,
): { mode: TeachMode; terms: string[] } {
  if (lesson.application) return { mode: "recap", terms: [] };
  if (lesson.review)
    return { mode: "recap", terms: pairLeads(course, unitTermIds(course, lesson.unit), new Set()) };
  return {
    mode: "first",
    terms: pairLeads(course, primaryTermIds(course, lesson), coveredBefore(course, lesson)),
  };
}

/** Both halves of a teach card, for the "seen" bookkeeping. */
export function withTwins(course: Course, leads: string[]): string[] {
  const out: string[] = [];
  for (const id of leads) {
    out.push(id);
    const twin = twinOf(course, id);
    if (twin) out.push(twin);
  }
  return [...new Set(out)];
}

// The pair a lesson is "about": the first newly taught concept whose declared
// mix-up resolves to a published concept. Drives the complete-screen stamp;
// review lessons fall back to the unit's first resolvable pair.
export function lessonPair(course: Course, lessonId: string): { a: string; b: string } | null {
  const lesson = course.lessons.find((item) => item.id === lessonId);
  if (!lesson) return null;
  for (const id of teachPlan(lesson, course).terms) {
    const concept = conceptOf(course, id);
    if (!concept) continue;
    const sibling = conceptOf(course, concept.mixUp);
    if (sibling) return { a: concept.term, b: sibling.term };
  }
  return null;
}

// Practice pool: focus (explicit, then due confusion pairs, then recent misses)
// sorts weak prompts first; the pool is capped at unlocked lessons, plus the
// first two lessons kept open as the fresh-player seed. `now` is injectable
// for deterministic tests.
//
// The seed is "the first two lessons of this course", not the literal ids
// "u1l1"/"u1l2": hardcoded ids silently produced an empty practice round for
// any pack that names its lessons differently.
export function practicePool(
  state: LearnerState,
  course: Course,
  focusIds?: string[],
  roundSize = PRACTICE_ROUND,
  now: Date = new Date(),
  random: () => number = Math.random,
): string[] {
  const seedIds = new Set(course.lessons.slice(0, 2).map((lesson) => lesson.id));
  const due = new Set(duePairIds(state, now));
  const focus = new Set<string>(focusIds ?? []);
  if (!focus.size) {
    // Pair ids are "a::b" concept-id keys. An observed match mispair may not
    // be any published concept's canonical mixUp pair, so focus both halves
    // directly instead of only mapping canonical pairs back to concepts.
    due.forEach((pairId) => {
      pairId.split("::").forEach((id) => {
        if (conceptOf(course, id)) focus.add(id);
      });
    });
  }
  if (!focus.size)
    recentMissTermIds(state).forEach((id) => {
      focus.add(id);
    });

  const available = course.lessons
    .filter((lesson) => isLessonUnlocked(state, course, lesson.id) || seedIds.has(lesson.id))
    .flatMap((lesson) => lesson.prompts);
  let pool: Exercise[];
  if (focus.size) {
    const weak = available.filter((prompt) => realTermIds(prompt, course).some((id) => focus.has(id)));
    const weakIds = new Set(weak.map((prompt) => prompt.id));
    const rest = available.filter((prompt) => !weakIds.has(prompt.id));
    pool = shuffle(weak, random).concat(shuffle(rest, random));
  } else {
    pool = shuffle(
      course.lessons.filter((lesson) => seedIds.has(lesson.id)).flatMap((lesson) => lesson.prompts),
      random,
    );
  }
  const picked: string[] = [];
  const seenIds = new Set<string>();
  for (const prompt of pool) {
    if (picked.length >= roundSize) break;
    if (seenIds.has(prompt.id)) continue;
    seenIds.add(prompt.id);
    picked.push(prompt.id);
  }
  return picked;
}

// Live match judging: a correct pair locks (the last one judges the prompt
// correct); the first mispair judges the whole prompt wrong.
export function resolveMatch(
  locked: string[],
  pairs: NonNullable<Exercise["pairs"]>,
  leftId: string,
  rightId: string,
): { locked: string[]; judged: "matched" | false | null } {
  if (leftId !== rightId) return { locked, judged: false };
  const nextLocked = [...locked, leftId];
  return { locked: nextLocked, judged: nextLocked.length === pairs.length ? "matched" : null };
}

// Mirrors the engine payout (applyAnswer): +10 the first time an exercise is
// answered correctly, +20 lesson completion once, +20 no-mistake once.
// Practice rounds pay per first correct only. Re-queued prompts are excluded
// from both the accuracy denominator and the XP count.
//
// Sessions built by the flow machine carry `priorPaidExerciseIds` and the
// awarded-bonus flags, so a replay shows what this run actually paid. A
// hand-built session without those fields keeps the historical formula
// (every correct non-retry pays, and a lesson pays both bonuses).
export function sessionSummary(session: SessionState): Summary {
  const results = session.results;
  const graded = results.filter((result) => !result.isRetry);
  const total = graded.length;
  const correct = graded.filter((result) => result.correct).length;
  const isPractice = session.mode === "practice";
  const trackPaid = session.priorPaidExerciseIds !== undefined;
  const paid = new Set(session.priorPaidExerciseIds ?? []);
  let xpHit = 0;
  for (const result of graded) {
    if (!result.correct) continue;
    if (trackPaid && paid.has(result.exerciseId)) continue;
    if (trackPaid) paid.add(result.exerciseId);
    xpHit += 10;
  }
  const xpDone =
    session.awardedCompletion === undefined ? (isPractice ? 0 : 20) : session.awardedCompletion ? 20 : 0;
  const xpPerfect =
    session.awardedPerfect === undefined
      ? !isPractice && total > 0 && correct === total
        ? 20
        : 0
      : session.awardedPerfect
        ? 20
        : 0;
  const mix: string[] = [];
  results.forEach((result) => {
    if (!result.correct) {
      result.conceptIds.forEach((id) => {
        if (mix.indexOf(id) === -1) mix.push(id);
      });
    }
  });
  return {
    gained: xpHit + xpDone + xpPerfect,
    xpHit,
    xpDone,
    xpPerfect,
    correct,
    total,
    // Every missed concept: the completion screen groups them by pair, and
    // the "practice these" round needs all of them, not the first three.
    mix,
  };
}
