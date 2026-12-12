import { useEffect, useRef, useState } from "react";
import { prefersGeneratedArt, TermArt } from "../art";
import { speak, stopSpeech } from "../audio";
import { Icon, Mascot } from "../chrome";
import type { Concept, Course, LearnerState } from "../domain";
import { isLessonDone, isLessonUnlocked } from "../engine";
import { conceptOf } from "../flow";
import { coursePairs, duePairs, isPairMet, lessonPairs, nextLessonIndex } from "../pairs";
import type { UiText } from "../ui";

export interface LevelInfo {
  level: number;
  title: string;
  goal: string;
}

const WELCOME_KEY = "kachi-welcomed";

function PairPreview({
  a,
  b,
  t,
  generated,
  tip,
}: {
  a: Concept;
  b: Concept;
  t: UiText;
  generated: boolean;
  tip: string;
}) {
  const compact = a.term.length + b.term.length > 13;
  const [active, setActive] = useState<Concept | null>(null);
  useEffect(() => stopSpeech, []);
  return (
    <>
      <div className="duo">
        <svg className="duo-sparks" viewBox="0 0 440 180" aria-hidden="true">
          <g fill="white" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
            <path d="M30 106q0 17 15 20-14 2-17 19-1-17-15-20 15-2 17-19Zm375-88q3 17 17 19-14 3-16 18-3-15-17-17 14-4 16-20Z" />
            <path
              d="m28 42 12 12M16 63l17 4m10-43 9 19m347 77 20-9m-21 23 19 3m-27 11 10 13"
              fill="none"
              strokeWidth="5"
            />
          </g>
        </svg>
        {[a, b].map((word, index) => (
          <button
            key={word.id}
            type="button"
            className={`duo-card ${index ? "r" : "l"}`}
            aria-label={t.lesson.speakAria(word.term)}
            aria-pressed={active === word}
            onClick={() => {
              setActive(word);
              void speak(word.term, { conceptId: word.id });
            }}
          >
            <TermArt id={word.id} size="hero" preferGenerated={generated} />
            <span className="duo-audio">
              <Icon name="speaker" size={17} />
            </span>
          </button>
        ))}
        <span className="vs" aria-hidden="true">
          vs
        </span>
      </div>
      <h1
        id="today-title"
        className={`today-title display${compact ? " compact" : ""}`}
        lang="en"
        aria-label={`${a.term} / ${b.term}`}
      >
        <span>{a.term}</span>
        <span className="slash" aria-hidden="true">
          /
        </span>
        <span>{b.term}</span>
      </h1>
      <p className="today-copy" role="status">
        {active ? (
          <>
            <b lang="en">{active.term}</b> {active.caption}
          </>
        ) : (
          tip
        )}
      </p>
    </>
  );
}

export function LearnHome({
  state,
  course,
  t,
  level,
  nextLevel,
  now,
  onStart,
  onReview,
  onLevels,
}: {
  state: LearnerState;
  course: Course;
  t: UiText;
  level: LevelInfo;
  nextLevel?: LevelInfo;
  now: Date;
  onStart: (lessonId: string) => void;
  onReview: () => void;
  onLevels: () => void;
}) {
  const generated = prefersGeneratedArt(course);
  const pairs = coursePairs(course);
  const completed = course.lessons.filter((lesson) => isLessonDone(state, course, lesson.id)).length;
  const currentButton = useRef<HTMLButtonElement>(null);
  const due = duePairs(state, course, now).length;
  const nextIndex = nextLessonIndex(state, course);
  const finished = nextIndex < 0;
  const featured = course.lessons[finished ? 0 : nextIndex];
  const candidates = lessonPairs(course, featured.id);
  const featuredPair = candidates.find((pair) => !isPairMet(state, pair)) ?? candidates[0];
  // First visit: show how to preview a word. Keep the tip until
  // dismissed or until the first lesson is finished.
  const [welcome, setWelcome] = useState(() => {
    try {
      return state.completedLessonIds.length === 0 && localStorage.getItem(WELCOME_KEY) !== "1";
    } catch {
      return false;
    }
  });
  const dismissWelcome = () => {
    setWelcome(false);
    try {
      localStorage.setItem(WELCOME_KEY, "1");
    } catch {
      /* private mode: the card returns next visit, nothing else breaks */
    }
  };
  const a = featuredPair ? conceptOf(course, featuredPair.a) : undefined;
  const b = featuredPair ? conceptOf(course, featuredPair.b) : undefined;

  return (
    <div className="screen home">
      <button type="button" className="level-btn" onClick={onLevels} aria-haspopup="dialog">
        <span className={`level-badge l${level.level}`} role="img" aria-label={t.home.levelOf(level.level)}>
          {level.level}
        </span>
        <span className="grow">
          <b>{level.title}</b>
          <small>{level.goal}</small>
        </span>
        <span className="level-progress">
          <span>{t.home.lessonCount(completed, course.lessons.length)}</span>
          <span className="level-track" aria-hidden="true">
            <i style={{ width: `${(100 * completed) / course.lessons.length}%` }} />
          </span>
        </span>
        <span className="course-change">
          <span>{t.levels.title}</span>
          <Icon name="chevron" size={18} />
        </span>
      </button>

      <div className="learn-layout">
        <div className="learn-overview">
          {finished && (
            <section className="cleared">
              <Mascot mood="cheer" size={88} />
              <h1 className="cleared-title">
                {nextLevel ? t.home.nextLevel(nextLevel.title) : t.home.allDone}
              </h1>
              {nextLevel && (
                <button type="button" className="btn btn-ink" onClick={onLevels}>
                  {nextLevel.title}
                  <Icon name="arrow" size={18} />
                </button>
              )}
            </section>
          )}

          {!finished && (
            <section className="today" aria-labelledby="today-title">
              <div className="today-meta">
                <span>
                  <Icon name={featured.review ? "trophy" : "star"} fill={!featured.review} size={17} />
                  {featured.review ? t.home.bossRound : t.home.upNext}
                </span>
                <span>{t.home.questions(featured.prompts.length)}</span>
              </div>
              {a && b && !featured.application ? (
                <PairPreview
                  key={`${course.packId}-${course.locale}-${featured.id}-${a.id}`}
                  a={a}
                  b={b}
                  generated={generated}
                  t={t}
                  tip={`${t.mixTypes[featuredPair.type].tip} ${t.home.canYou}`}
                />
              ) : (
                <>
                  <Mascot mood="think" size={124} />
                  <h1 id="today-title" className="today-title display">
                    {featured.title}
                  </h1>
                </>
              )}
              <button type="button" className="btn btn-ink btn-block" onClick={() => onStart(featured.id)}>
                <Icon name="play" size={20} fill />
                {t.home.play}
              </button>
            </section>
          )}

          {due > 0 && (
            <section className="review-card">
              <Mascot mood="think" size={64} />
              <div className="grow">
                <b>{t.home.review(due)}</b>
                <small>{t.home.reviewCopy}</small>
              </div>
              <button type="button" className="btn btn-white btn-sm" onClick={onReview}>
                <Icon name="refresh" size={18} />
                {t.home.reviewGo}
              </button>
            </section>
          )}

          {welcome && a && b && !featured.application && !finished && (
            <section className="welcome" aria-labelledby="welcome-title">
              <Mascot mood="happy" size={76} />
              <div className="grow">
                <h2 id="welcome-title" className="display">
                  {t.home.welcomeTitle}
                </h2>
                <p>{t.home.welcomeCopy}</p>
              </div>
              <button
                type="button"
                className="sheet-close"
                aria-label={t.home.welcomeOk}
                onClick={dismissWelcome}
              >
                <Icon name="close" size={18} />
              </button>
            </section>
          )}
          {nextIndex > 0 && (
            <button
              type="button"
              className="jump-current"
              onClick={() => {
                currentButton.current?.focus({ preventScroll: true });
                currentButton.current?.scrollIntoView({ block: "center" });
              }}
            >
              {t.home.jump} <Icon name="chevron" size={16} />
            </button>
          )}
        </div>
        <div className="learn-curriculum">
          {course.units.map((unit) => {
            const lessons = course.lessons
              .map((lesson, index) => ({ lesson, index }))
              .filter(({ lesson }) => lesson.unit === unit.id);
            const unitPairs = pairs.filter((pair) => pair.unit === unit.id);
            const done = lessons.filter(({ lesson }) => isLessonDone(state, course, lesson.id)).length;
            return (
              <section
                className={`unit${!finished && unit.id === featured.unit ? " active" : ""}`}
                key={unit.id}
                aria-labelledby={`unit-${unit.id}`}
              >
                <header className={`unit-head${done === lessons.length ? " complete" : ""}`}>
                  <span className="unit-no" role="img" aria-label={t.home.unit(unit.id)}>
                    {unit.id}
                  </span>
                  <div className="grow">
                    <h2 id={`unit-${unit.id}`} className="display">
                      {unit.title}
                    </h2>
                    <p>{unit.blurb}</p>
                  </div>
                  <span className="unit-count">{t.home.unitProgress(done, lessons.length)}</span>
                  {unitPairs.length > 0 && (
                    <ul className="pair-chips">
                      {unitPairs.map((pair) => {
                        const left = conceptOf(course, pair.a);
                        const right = conceptOf(course, pair.b);
                        if (!left || !right) return null;
                        return (
                          <li key={pair.id} className={isPairMet(state, pair) ? "met" : ""}>
                            <TermArt id={left.id} size="xs" preferGenerated={generated} />
                            {left.term}
                            <i aria-hidden="true">/</i>
                            {right.term}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </header>
                <ol className="trail">
                  {lessons.map(({ lesson, index }) => {
                    const isDone = isLessonDone(state, course, lesson.id);
                    const unlocked = isLessonUnlocked(state, course, lesson.id);
                    const current = index === nextIndex;
                    const name = !unlocked
                      ? t.home.locked(lesson.title)
                      : isDone
                        ? t.home.done(lesson.title)
                        : lesson.title;
                    return (
                      <li key={lesson.id}>
                        <button
                          type="button"
                          className={`node${isDone ? " done" : ""}${current ? " current" : ""}${unlocked ? "" : " locked"}${lesson.review ? " boss" : ""}`}
                          ref={current ? currentButton : undefined}
                          aria-label={name}
                          aria-current={current ? "step" : undefined}
                          disabled={!unlocked}
                          onClick={() => onStart(lesson.id)}
                        >
                          <span className="step-icon">
                            <Icon
                              name={isDone ? "check" : lesson.review ? "trophy" : !unlocked ? "lock" : "star"}
                              size={18}
                              fill={unlocked && !lesson.review && !isDone}
                            />
                          </span>
                          <span className="node-title">{lesson.title}</span>
                          {unlocked && <Icon name={isDone ? "refresh" : "arrow"} size={19} />}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>
      </div>
      <p className="fineprint">{t.home.disclaimer}</p>
    </div>
  );
}
