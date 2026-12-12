import { lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { stopSpeech } from "./audio";
import { FlameGlyph, Icon, Nav, PairGlyph, type Tab, TopBar } from "./chrome";
import { LazyPanel } from "./components/LazyPanel";
import {
  ALL_PACKS,
  courseFor,
  DEFAULT_PACK,
  course as defaultCourse,
  loadCourse,
  loadPackId,
  PACKS,
  savePackId,
} from "./course";
import type { Concept, Course, LearnerState } from "./domain";
import { emptyLearnerState } from "./engine";
import { conceptOf } from "./flow";
import { type FlowEvent, type FlowState, idleState, reduceFlow } from "./flow-machine";
import { canUseShortcut, handleEnterShortcut } from "./keyboard";
import { applyMotion, clampLevel, effectiveLevel, loadMotionLevel, saveMotionLevel } from "./motion";
import { coursePairs, isPairMet } from "./pairs";
import { activateUpdate } from "./pwa";
import { CompleteScreen } from "./screens/CompleteScreen";
import { LearnHome } from "./screens/LearnHome";
import { LessonScreen } from "./screens/LessonScreen";
import { playAnswerSound, playCompleteSound } from "./sfx";
import type { PairCardInput } from "./share-card";
import { loadLearnerState, STALE_LEARNER_STATE, saveLearnerState } from "./storage";
import { type Lang, loadLang, saveLang, UI, type UiText } from "./ui";

const PairsScreen = lazy(() => import("./screens/PairsScreen").then((m) => ({ default: m.PairsScreen })));
const MeScreen = lazy(() => import("./screens/MeScreen").then((m) => ({ default: m.MeScreen })));
const LevelsSheet = lazy(() => import("./screens/LevelsSheet").then((m) => ({ default: m.LevelsSheet })));
const ShareSheet = lazy(() => import("./screens/ShareSheet").then((m) => ({ default: m.ShareSheet })));

const deviceId = crypto.randomUUID();
let eventCounter = 0;
const environment = {
  now: () => new Date(),
  random: () => Math.random(),
  deviceId,
  eventId: () => `${deviceId}-${Date.now()}-${++eventCounter}`,
};

function packLevel(packId: string): number {
  return ALL_PACKS.find((pack) => pack.id === packId)?.level ?? 1;
}

function pairCardInput(course: Course, concept: Concept, t: UiText): PairCardInput {
  const sibling = conceptOf(course, concept.mixUp);
  const unit = course.units.find((item) => item.id === concept.unit);
  return {
    kicker: t.share.kicker(packLevel(course.packId), unit?.title ?? ""),
    termA: concept.term,
    forkA: concept.definition,
    shortForkA: concept.caption,
    termB: sibling?.term ?? concept.mixUp,
    forkB: sibling?.definition ?? "",
    shortForkB: sibling?.caption,
    example: concept.example,
    artA: concept.id,
    artB: sibling?.id,
  };
}

function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("learn");
  const [lang, setLangState] = useState<Lang>(() => loadLang());
  const [packId, setPackIdState] = useState<string>(DEFAULT_PACK);
  const [course, setCourse] = useState<Course>(defaultCourse);
  const [flowState, setFlowState] = useState<FlowState>(() => idleState(emptyLearnerState()));
  const flow = flowState.flow;
  const state = flowState.learner;
  const persisted = useRef<LearnerState | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const courseRequest = useRef(0);
  const [courseFailure, setCourseFailure] = useState<{ packId: string; lang: Lang } | null>(null);
  const [loadingPack, setLoadingPack] = useState<string | null>(null);
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [shareCards, setShareCards] = useState<PairCardInput[] | null>(null);
  const [storageIssue, setStorageIssue] = useState<"read" | "write" | "conflict" | "retrying" | null>(null);
  const [saveAttempt, retrySave] = useState(0);
  const canSave = storageIssue !== "read" && storageIssue !== "conflict";
  const [motion, setMotionState] = useState<number>(() => effectiveLevel(loadMotionLevel()));
  const questionShownAt = useRef(0);

  const t = UI[lang];
  const otherLang = lang === "en-US" ? "zh-CN" : "en-US";

  // Counting starts when the question appears, not on the last selection,
  // match or hint. Only a new presentation (including a retry) resets it.
  useEffect(() => {
    if (flow.phase === "question" && flow.presented) questionShownAt.current = performance.now();
  }, [flow.phase, flow.presented]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.doc.title;
    document.querySelector('meta[name="description"]')?.setAttribute("content", t.doc.description);
  }, [lang, t]);

  // Boot: learner record and course load independently, so one failing never
  // keeps the loading screen up. The default level ships in the bundle; a
  // stored other level is fetched, and falls back to the default if offline.
  useEffect(() => {
    let alive = true;
    const initialLang = loadLang();
    const initialPack = loadPackId() ?? DEFAULT_PACK;
    const learner = loadLearnerState().then(
      (loaded) => ({ loaded, failed: false }),
      () => ({ loaded: emptyLearnerState(), failed: true }),
    );
    const pack = loadCourse(initialPack, initialLang).then(
      (loadedCourse) => ({ loadedCourse, lang: initialLang, packId: initialPack }),
      // Offline on a first visit, or a chunk that failed: the bundled English
      // level 1 always renders. The language follows the course that loaded.
      () => {
        const fallback = courseFor(DEFAULT_PACK, initialLang);
        return fallback
          ? { loadedCourse: fallback, lang: initialLang, packId: DEFAULT_PACK }
          : { loadedCourse: defaultCourse, lang: "en-US" as Lang, packId: DEFAULT_PACK };
      },
    );
    void Promise.all([learner, pack]).then(([learnerResult, packResult]) => {
      if (!alive) return;
      persisted.current = learnerResult.loaded;
      setFlowState((current) => ({ ...current, learner: learnerResult.loaded }));
      setStorageIssue(learnerResult.failed ? "read" : null);
      setCourse(packResult.loadedCourse);
      setPackIdState(packResult.packId);
      setLangState(packResult.lang);
      if (packResult.packId !== initialPack || packResult.lang !== initialLang) {
        // A temporary offline fallback must not replace the learner's preference.
        setCourseFailure({ packId: initialPack, lang: initialLang });
      }
      setReady(true);
    });
    const listener = () => setUpdateReady(true);
    window.addEventListener("kachi-update-ready", listener);
    return () => {
      alive = false;
      ++courseRequest.current;
      window.removeEventListener("kachi-update-ready", listener);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: retry saves the current snapshot again.
  useEffect(() => {
    // Loading and confirmed imports already committed this exact snapshot.
    if (!ready || !canSave || persisted.current === state) return;
    let active = true;
    void saveLearnerState(state).then(
      () => {
        if (active) {
          persisted.current = state;
          setStorageIssue(null);
        }
      },
      (error: unknown) => {
        console.error("Failed to save learning progress", error);
        if (active)
          setStorageIssue(
            error instanceof Error && error.message === STALE_LEARNER_STATE ? "conflict" : "write",
          );
      },
    );
    return () => {
      active = false;
    };
  }, [state, ready, canSave, saveAttempt]);

  useEffect(() => {
    applyMotion(motion);
  }, [motion]);

  // Feedback cues: a chime and a short buzz on phones. Keyed on the session's
  // result count so each graded answer fires exactly once.
  const resultCount = flow.session?.results.length ?? 0;
  const lastCue = useRef(0);
  useEffect(() => {
    if (flow.phase === "feedback" && resultCount > lastCue.current) {
      playAnswerSound(flow.lastCorrect, motion);
      if (motion > 0) navigator.vibrate?.(flow.lastCorrect ? 12 : [30, 40, 30]);
    }
    if (flow.phase === "complete" && lastCue.current !== -1) {
      playCompleteSound(motion);
      lastCue.current = -1;
      return;
    }
    lastCue.current = flow.session ? resultCount : 0;
  }, [flow.phase, flow.lastCorrect, flow.session, resultCount, motion]);

  const setMotion = (value: number) => {
    const level = clampLevel(value);
    setMotionState(level);
    saveMotionLevel(level);
  };

  // Commit course identity and language together. A failed or obsolete request
  // cannot replace a working course, reset the selected level, or change locale.
  const selectCourse = (nextPack: string, nextLang: Lang, onDone?: () => void) => {
    const revision = ++courseRequest.current;
    setCourseFailure(null);
    const commit = (loaded: Course) => {
      if (revision !== courseRequest.current) return;
      setCourse(loaded);
      setPackIdState(nextPack);
      savePackId(nextPack);
      setLangState(nextLang);
      saveLang(nextLang);
      setLoadingPack(null);
      onDone?.();
    };
    const cached = courseFor(nextPack, nextLang);
    if (cached) {
      commit(cached);
      return;
    }
    setLoadingPack(nextPack);
    void loadCourse(nextPack, nextLang).then(commit, () => {
      if (revision !== courseRequest.current) return;
      setLoadingPack(null);
      setCourseFailure({ packId: nextPack, lang: nextLang });
    });
  };
  const setLang = (next: Lang) => selectCourse(packId, next);
  const cancelCourseRequest = () => {
    ++courseRequest.current;
    setLoadingPack(null);
  };
  const closeLevels = () => {
    cancelCourseRequest();
    setLevelsOpen(false);
  };
  const pickLevel = (next: string) => {
    selectCourse(next, lang, () => {
      setLevelsOpen(false);
      setTab("learn");
      window.scrollTo({ top: 0 });
    });
  };

  // The registry lists levels in reading order; counts of already-known words
  // tell a learner how much of a level is genuinely new.
  const levelChoices = useMemo(
    () =>
      [...PACKS]
        .sort((a, b) => a.level - b.level)
        .map((pack) => {
          const loaded = courseFor(pack.id, lang);
          const known = loaded
            ? loaded.concepts.filter((concept) => state.seenConceptIds.includes(concept.id)).length
            : 0;
          return {
            id: pack.id,
            level: pack.level,
            title: lang === "zh-CN" ? pack.title : pack.titleEn,
            goal: lang === "zh-CN" ? pack.goal : pack.goalEn,
            conceptCount: pack.conceptCount,
            known: pack.id === packId ? 0 : known,
          };
        }),
    [lang, state.seenConceptIds, packId],
  );
  const currentLevel = levelChoices.find((item) => item.id === packId) ?? levelChoices[0];
  const nextLevel = levelChoices.find((item) => item.level === currentLevel.level + 1);

  const pairs = useMemo(() => coursePairs(course), [course]);
  const pairCount = pairs.filter((pair) => isPairMet(state, pair)).length;
  const stats = t.statsAria(state.streak, pairCount, pairs.length);

  const openShare = (conceptIds: string[]) => {
    const seenPairs = new Set<string>();
    const cards: PairCardInput[] = [];
    for (const id of conceptIds) {
      const concept = conceptOf(course, id);
      if (!concept) continue;
      const key = [concept.id, concept.mixUp].sort().join("|");
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      cards.push(pairCardInput(course, concept, t));
    }
    if (cards.length) setShareCards(cards);
  };

  // ---- lesson lifecycle: one pure reducer (flow-machine.ts) -------------------

  const dispatch = useCallback(
    (event: FlowEvent) => {
      setFlowState((current) => {
        const out = reduceFlow(current, event, { course, environment });
        const learner = out.seen.some((id) => !out.state.learner.seenConceptIds.includes(id))
          ? {
              ...out.state.learner,
              seenConceptIds: Array.from(new Set([...out.state.learner.seenConceptIds, ...out.seen])),
            }
          : out.state.learner;
        return { flow: out.state.flow, learner };
      });
    },
    [course],
  );

  const latency = useCallback(() => Math.max(0, Math.round(performance.now() - questionShownAt.current)), []);

  const beginLesson = (lessonId: string) => {
    cancelCourseRequest();
    dispatch({ type: "startLesson", lessonId });
    setTab("learn");
  };
  const beginPractice = (focusIds?: string[], pairOnly = false) => {
    cancelCourseRequest();
    dispatch({ type: "startPractice", focusIds, pairOnly });
  };
  const closeLesson = () => {
    dispatch({ type: "close" });
    setTab("learn");
  };

  const onMatch = (side: "left" | "right", id: string) => {
    if (flow.phase !== "question" || !flow.presented?.pairs || flow.locked.includes(id)) return;
    if (side === "left" && flow.selR) {
      dispatch({ type: "submitMatch", leftId: id, rightId: flow.selR, latencyMs: latency() });
      return;
    }
    if (side === "right" && flow.selL) {
      dispatch({ type: "submitMatch", leftId: flow.selL, rightId: id, latencyMs: latency() });
      return;
    }
    dispatch({ type: "selectChip", side, id });
  };

  const answer = useCallback(
    (value: string | boolean) => dispatch({ type: "submit", answer: value, latencyMs: latency() }),
    [dispatch, latency],
  );

  // Keyboard: Enter drives the lesson, 1–4 choose. On the completion screen
  // Enter activates the primary action only when focus is not on a control.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        handleEnterShortcut(event, {
          shareOpen: shareCards !== null,
          phase: flow.phase,
          inSession: flow.session !== null,
          onLessonEnter: () => {
            if (flow.phase === "teach") dispatch({ type: "teachContinue" });
            else if (flow.phase === "question") {
              if (flow.presented?.type !== "match" && flow.selection !== null) answer(flow.selection);
            } else dispatch({ type: "continue" });
          },
        });
        return;
      }
      if (!flow.session || flow.phase !== "question" || !flow.presented) return;
      if (/^[1-4]$/.test(event.key) && canUseShortcut(event)) {
        const index = Number(event.key) - 1;
        if (flow.presented.type === "truefalse") {
          if (index === 0) dispatch({ type: "select", value: true });
          if (index === 1) dispatch({ type: "select", value: false });
        } else if (flow.presented.type === "fill") {
          const word = flow.presented.bank?.[index];
          if (word !== undefined) dispatch({ type: "select", value: word });
        } else if (flow.presented.options?.[index]) {
          dispatch({ type: "select", value: flow.presented.options[index].text });
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [flow, dispatch, answer, shareCards]);

  if (!ready) return <main className="loading">{t.loading}</main>;

  const storageNotice = storageIssue
    ? {
        conflict: t.storageConflict,
        read: t.storageUnavailable,
        write: t.storageSaveFailed,
        retrying: t.saving,
      }[storageIssue]
    : undefined;

  const shareLayer = shareCards && (
    <LazyPanel t={t}>
      <ShareSheet cards={shareCards} t={t} onClose={() => setShareCards(null)} />
    </LazyPanel>
  );

  if (flow.session && flow.phase === "complete" && flow.summary) {
    const session = flow.session;
    return (
      <>
        <CompleteScreen
          storageNotice={storageNotice}
          summary={flow.summary}
          bestCombo={flow.bestCombo}
          isPractice={session.mode === "practice"}
          lessonId={session.lessonId}
          course={course}
          t={t}
          motion={motion}
          blocked={shareCards !== null}
          onStart={beginLesson}
          onPractice={beginPractice}
          onPath={closeLesson}
          onShare={() => {
            const lesson = course.lessons.find((item) => item.id === session.lessonId);
            openShare(lesson ? [...new Set(lesson.prompts.flatMap((prompt) => prompt.termIds ?? []))] : []);
          }}
        />
        {shareLayer}
      </>
    );
  }

  if (flow.session && (flow.phase === "teach" || flow.phase === "question" || flow.phase === "feedback")) {
    const session = flow.session;
    const activeLesson = course.lessons.find((item) => item.id === session.lessonId);
    // Progress counts first-time prompts only: a replayed miss extends the run
    // without moving the bar backwards.
    const firstPass = new Set(session.promptIds).size;
    const answered = new Set(session.results.filter((r) => r.correct || r.isRetry).map((r) => r.exerciseId))
      .size;
    return (
      <LessonScreen
        storageNotice={storageNotice}
        title={session.mode === "practice" ? t.lesson.practiceTitle : (activeLesson?.title ?? "")}
        phase={flow.phase}
        t={t}
        lang={lang}
        course={course}
        teachMode={flow.teachMode}
        teachTerms={flow.teachTerms}
        teachIndex={flow.teachIndex}
        presented={flow.presented}
        selection={flow.selection}
        retry={session.results.at(-1)?.isRetry ?? false}
        lastCorrect={flow.lastCorrect}
        combo={flow.combo}
        answered={answered}
        total={firstPass}
        selL={flow.selL}
        selR={flow.selR}
        locked={flow.locked}
        hintShown={flow.hintShown}
        onPick={(value) => dispatch({ type: "select", value })}
        onSubmit={() => flow.selection !== null && answer(flow.selection)}
        onMatch={onMatch}
        onHint={() => dispatch({ type: "hint" })}
        onTeachContinue={() => dispatch({ type: "teachContinue" })}
        onContinue={() => dispatch({ type: "continue" })}
        onClose={closeLesson}
      />
    );
  }

  return (
    <div className="app">
      <TopBar>
        <Nav
          tab={tab}
          t={t}
          pairCount={pairCount}
          onTab={(next) => {
            stopSpeech();
            setTab(next);
            window.scrollTo({ top: 0 });
          }}
        />
        <div className="header-tools">
          <span className="pill" role="img" aria-label={stats} title={stats}>
            <FlameGlyph />
            {state.streak}
            <PairGlyph />
            {pairCount}/{pairs.length}
          </span>
          {tab !== "me" && (
            <button
              className="language-btn"
              type="button"
              lang={otherLang}
              title={t.me.lang}
              aria-busy={loadingPack === packId}
              onClick={() => setLang(otherLang)}
            >
              <Icon name="globe" size={17} />
              {t.me.langNames[otherLang]}
            </button>
          )}
        </div>
      </TopBar>
      <main className="app-col">
        {updateReady && !storageNotice && (
          <button type="button" className="banner" onClick={activateUpdate}>
            {t.updateBanner}
          </button>
        )}
        {courseFailure && !levelsOpen && (
          <div className="banner alert" role="alert">
            <p>{t.courseLoadFailed}</p>
            <button
              type="button"
              className="btn btn-white btn-sm"
              onClick={() =>
                selectCourse(courseFailure.packId, courseFailure.lang, () => setLevelsOpen(false))
              }
            >
              {t.retryLoad}
            </button>
          </div>
        )}
        {storageNotice && (
          <div className="banner alert" role="alert">
            <p>{storageNotice}</p>
            {!canSave && tab !== "me" && (
              <button type="button" className="btn btn-white btn-sm" onClick={() => setTab("me")}>
                {t.me.data}
              </button>
            )}
            {(storageIssue === "write" || storageIssue === "retrying") && (
              <button
                type="button"
                className="btn btn-white btn-sm"
                disabled={storageIssue === "retrying"}
                onClick={() => {
                  setStorageIssue("retrying");
                  retrySave((n) => n + 1);
                }}
              >
                {t.retrySave}
              </button>
            )}
          </div>
        )}

        {tab === "learn" && (
          <LearnHome
            state={state}
            course={course}
            t={t}
            level={currentLevel}
            nextLevel={nextLevel}
            now={environment.now()}
            onStart={beginLesson}
            onReview={() => beginPractice()}
            onLevels={() => setLevelsOpen(true)}
          />
        )}
        {tab === "pairs" && (
          <LazyPanel t={t}>
            <PairsScreen
              key={packId}
              state={state}
              course={course}
              t={t}
              lang={lang}
              onStart={beginLesson}
              onShare={openShare}
              onPractice={(ids) => beginPractice(ids, true)}
            />
          </LazyPanel>
        )}
        {tab === "me" && (
          <LazyPanel t={t}>
            <MeScreen
              state={state}
              course={course}
              t={t}
              lang={lang}
              motion={motion}
              onLang={setLang}
              onMotion={setMotion}
              onPractice={(ids) => beginPractice(ids)}
              backupActions={{
                canImport: canSave,
                onConflict: () => setStorageIssue("conflict"),
                onRestore: (snapshot) => {
                  persisted.current = snapshot;
                  setFlowState(idleState(snapshot));
                  setStorageIssue(null);
                },
              }}
            />
          </LazyPanel>
        )}

        {levelsOpen && (
          <LazyPanel t={t}>
            <LevelsSheet
              levels={levelChoices}
              current={packId}
              loadingId={loadingPack}
              failedId={courseFailure?.packId ?? null}
              t={t}
              onPick={pickLevel}
              onRetry={() =>
                courseFailure && selectCourse(courseFailure.packId, courseFailure.lang, closeLevels)
              }
              onClose={closeLevels}
            />
          </LazyPanel>
        )}
        {shareLayer}
      </main>
    </div>
  );
}

export default App;
