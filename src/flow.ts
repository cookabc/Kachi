import type { Concept, Course, Exercise, LearnerState, SessionState } from "./domain";
import { duePairIds, hasAttempted, isLessonUnlocked, pairIdForConcepts, recentMissTermIds } from "./engine";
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
 * Deduplicate contrasts, not words. Seeing rally/selloff also covers
 * selloff/rally, but inflation/interest rate cannot teach interest rate/yield.
 * `covered` carries what earlier lessons in this unit already showed.
 */
function pairLeads(course: Course, ids: string[], covered: Set<string>): string[] {
  const leads: string[] = [];
  for (const id of ids) {
    const twin = twinOf(course, id);
    const key = twin ? pairIdForConcepts(id, twin) : id;
    if (covered.has(key)) continue;
    leads.push(id);
    covered.add(key);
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

// An explicit request wins over scheduled reviews, then recent misses.
// Prioritize prompts that actually update the requested pair. A shared word
// can occur in many other contrasts, or as one chip of a matching exercise.
export function practicePool(
  state: LearnerState,
  course: Course,
  request?: string[] | { pair: string[] },
  roundSize = PRACTICE_ROUND,
  now: Date = new Date(),
  random: () => number = Math.random,
): string[] {
  const pairByTerm = new Map(
    course.concepts.map((term) => [term.id, pairIdForConcepts(term.id, term.mixUp)]),
  );
  const focusIds = Array.isArray(request) ? request : request?.pair;
  const focus = new Set(focusIds?.filter((id) => pairByTerm.has(id)));
  const targets = new Set<string>();
  if (focus.size) {
    // Two missed words may belong to different pairs. Only a pair card
    // requests the exact contrast, even if the identifiers happen to match.
    if (!Array.isArray(request) && focus.size === 2) {
      const [a, b] = focus;
      targets.add(pairIdForConcepts(a, b));
    }
  } else {
    // Preserve overdue order, including observed (noncanonical) mispairs.
    for (const pair of duePairIds(state, now)) {
      const [a, b] = pair.split("::");
      if (!pairByTerm.has(a) || !pairByTerm.has(b)) continue;
      targets.add(pair);
      focus.add(a).add(b);
    }
    if (!focus.size) {
      for (const id of recentMissTermIds(state)) if (pairByTerm.has(id)) focus.add(id);
    }
  }

  const pairFor = (prompt: Exercise) => prompt.termId && pairByTerm.get(prompt.termId);
  const available: Exercise[] = [];
  const known = new Set(state.seenConceptIds);
  course.lessons.forEach((lesson, index) => {
    const unlocked = index < 2 || isLessonUnlocked(state, course, lesson.id);
    for (const prompt of lesson.prompts) {
      if (unlocked) {
        // Only a lesson can earn first-encounter evidence. Even completed
        // lessons may have gained new scenarios in a content update.
        if (prompt.type !== "scenario" || hasAttempted(state, prompt.id, course.packId))
          available.push(prompt);
      } else if (prompt.type === "meaning" && prompt.termId && focus.has(prompt.termId)) {
        // A term met in another course can be due here before its lesson
        // unlocks. Allow its basic definition only, never the locked lesson.
        if (known.has(prompt.termId)) available.push(prompt);
      }
    }
  });

  const shuffled = shuffle(available, random);
  const related = shuffled.filter((prompt) => prompt.termIds.some((id) => focus.has(id)));
  const exact = related.filter((prompt) => {
    const pair = pairFor(prompt);
    return pair && targets.has(pair);
  });
  const pool = exact.length ? exact : related.length ? related : shuffled;

  // A ten-question round should reach ten due pairs before repeating any.
  // If no exercise scores the exact contrast, cover the individual terms.
  const picked = new Set<string>();
  for (const id of exact.length ? targets : focus) {
    const first = pool.find((prompt) => (exact.length ? pairFor(prompt) : prompt.termId) === id);
    if (first) picked.add(first.id);
  }
  for (const prompt of pool) picked.add(prompt.id);
  return [...picked].slice(0, Math.max(0, roundSize));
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
