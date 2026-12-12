import { useEffect, useRef, useState } from "react";
import { prefersGeneratedArt, TermArt } from "../art";
import { speak, stopSpeech } from "../audio";
import { Icon, Mascot } from "../chrome";
import { ConceptInfo, TermAliases } from "../components/ConceptInfo";
import type { Course, LearnerState, MixUpType } from "../domain";
import { conceptOf } from "../flow";
import { ipaFor } from "../ipa";
import { zhTermFor } from "../localization";
import { coursePairs, duePairs, isPairMet, nextLessonIndex, type Pair, pairStrength } from "../pairs";
import type { Lang, UiText } from "../ui";
import { Sheet } from "./Sheet";

/**
 * The pair album. It replaces the old glossary, knowledge map and practice
 * tab: what a learner wants to look up is "which two words do I mix up", and
 * collecting those pairs is a goal a twelve-year-old understands without a
 * legend. Unmet pairs show as silhouettes, so the album also previews the road.
 */
export function PairsScreen({
  state,
  course,
  t,
  lang,
  onStart,
  onShare,
  onPractice,
}: {
  state: LearnerState;
  course: Course;
  t: UiText;
  lang: Lang;
  onStart: (id: string) => void;
  onShare: (conceptIds: string[]) => void;
  onPractice: (conceptIds: string[]) => void;
}) {
  const generated = prefersGeneratedArt(course);
  const pairs = coursePairs(course);
  const [filter, setFilter] = useState<MixUpType | "all" | "unlocked">("all");
  const [openId, setOpen] = useState<string | null>(null);
  const open = pairs.find((pair) => pair.id === openId);
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const query = search.normalize("NFKC").trim().toLowerCase();
  const met = pairs.filter((pair) => isPairMet(state, pair)).length;
  const visiblePairs = pairs.filter((pair) => {
    if (filter === "unlocked" && !isPairMet(state, pair)) return false;
    if (filter !== "all" && filter !== "unlocked" && pair.type !== filter) return false;
    if (!query) return true;
    if (!isPairMet(state, pair)) return false;
    return [pair.a, pair.b].some((id) => {
      const concept = conceptOf(course, id);
      return (
        concept &&
        [concept.term, zhTermFor(concept), ...(concept.aliases ?? [])].some((term) =>
          term?.normalize("NFKC").toLowerCase().includes(query),
        )
      );
    });
  });
  const dueIds = new Set(duePairs(state, course, new Date()).map((pair) => pair.id));
  const next = course.lessons[nextLessonIndex(state, course)];
  const types = (Object.keys(t.mixTypes) as MixUpType[]).filter((type) =>
    pairs.some((pair) => pair.type === type),
  );

  return (
    <div className="screen pairs">
      <h1 className="page-title display">{t.pairs.title}</h1>
      {met === 0 && next ? (
        <div className="album-start">
          <Mascot size={60} />
          <p className="grow">{t.pairs.lockedHint}</p>
          <button type="button" className="btn btn-ink btn-sm" onClick={() => onStart(next.id)}>
            {t.pairs.start}
          </button>
        </div>
      ) : (
        <p className="page-copy">{t.pairs.copy}</p>
      )}
      <div
        className="meter"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={pairs.length}
        aria-valuenow={met}
        aria-label={t.pairs.count(met, pairs.length)}
      >
        {met > 0 && <i style={{ width: `${(met / Math.max(pairs.length, 1)) * 100}%` }} />}
      </div>
      {met > 0 && (
        <search className="pair-search">
          <input
            ref={searchInput}
            type="search"
            aria-label={t.pairs.search}
            placeholder={t.pairs.search}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          {search && (
            <button
              type="button"
              className="btn btn-white"
              onClick={() => {
                setSearch("");
                searchInput.current?.focus();
              }}
            >
              {t.pairs.clearSearch}
            </button>
          )}
        </search>
      )}
      <fieldset className="filters" aria-label={t.pairs.filterByType}>
        <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
          {t.pairs.all}
        </button>
        {met > 0 && (
          <button type="button" aria-pressed={filter === "unlocked"} onClick={() => setFilter("unlocked")}>
            <Icon name="check" size={16} />
            {t.pairs.unlocked}
          </button>
        )}
        {types.map((type) => (
          <button type="button" key={type} aria-pressed={filter === type} onClick={() => setFilter(type)}>
            <i className={`dot type-${type}`} aria-hidden="true" />
            {t.mixTypes[type].name}
          </button>
        ))}
      </fieldset>
      {met > 0 && (
        <p className="pair-search-status" role="status">
          {query && (visiblePairs.length ? t.pairs.searchResults(visiblePairs.length) : t.pairs.noResults)}
        </p>
      )}
      {course.units.map((unit) => {
        const list = visiblePairs.filter((pair) => pair.unit === unit.id);
        if (!list.length) return null;
        return (
          <section className="album-unit" key={unit.id}>
            <h2 className="display">
              {unit.title}
              {!query && (
                <small>
                  {list.filter((pair) => isPairMet(state, pair)).length}/{list.length}
                </small>
              )}
            </h2>
            <div className="album-grid">
              {list.map((pair) => {
                const isMet = isPairMet(state, pair);
                const a = conceptOf(course, pair.a);
                const b = conceptOf(course, pair.b);
                if (!a || !b) return null;
                const strength = pairStrength(state.mastery[pair.id]);
                const Card = isMet ? "button" : "div";
                return (
                  <Card
                    key={pair.id}
                    className={`pcard${isMet ? "" : " locked"}`}
                    {...(isMet
                      ? {
                          type: "button",
                          "aria-label": `${a.term} / ${b.term}`,
                          onClick: () => setOpen(pair.id),
                        }
                      : {})}
                  >
                    <span className="pcard-pics" aria-hidden="true">
                      <TermArt id={a.id} size="lg" preferGenerated={generated} />
                      <TermArt id={b.id} size="lg" preferGenerated={generated} />
                    </span>
                    {isMet ? (
                      <b lang="en">
                        {a.term}
                        <i aria-hidden="true"> / </i>
                        {b.term}
                      </b>
                    ) : (
                      <Icon name="lock" size={18} />
                    )}
                    <span className={`tag type-${pair.type}`}>{t.mixTypes[pair.type].name}</span>
                    {isMet && dueIds.has(pair.id) && <span className="due-badge">{t.pairs.due}</span>}
                    {isMet && (
                      <span className="stars" role="img" aria-label={t.pairs.strength[strength]}>
                        {[0, 1, 2].map((n) => (
                          <i key={n} className={n < strength ? "on" : ""} />
                        ))}
                      </span>
                    )}
                  </Card>
                );
              })}
            </div>
          </section>
        );
      })}
      {open && (
        <Sheet
          closeLabel={t.close}
          label={`${conceptOf(course, open.a)?.term} / ${conceptOf(course, open.b)?.term}`}
          onClose={() => setOpen(null)}
        >
          <PairDetail
            pair={open}
            course={course}
            t={t}
            lang={lang}
            strength={pairStrength(state.mastery[open.id])}
            onShare={() => onShare([open.a])}
            onPractice={() => {
              setOpen(null);
              onPractice([open.a, open.b]);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}

function PairDetail({
  pair,
  course,
  t,
  lang,
  strength,
  onShare,
  onPractice,
}: {
  pair: Pair;
  course: Course;
  t: UiText;
  lang: Lang;
  strength: 0 | 1 | 2 | 3;
  onShare: () => void;
  onPractice: () => void;
}) {
  const generated = prefersGeneratedArt(course);
  useEffect(() => stopSpeech, []);
  const sides = [conceptOf(course, pair.a), conceptOf(course, pair.b)];
  return (
    <div className="pair-detail">
      <div className="twins compact">
        {sides.map((concept, index) =>
          concept ? (
            <div key={concept.id} className={`twin twin-${index ? "b" : "a"}`}>
              <div className="twin-art">
                <TermArt id={concept.id} size="hero" preferGenerated={generated} />
              </div>
              <div className={concept.term.length > 9 ? "twin-term long" : "twin-term"} lang="en">
                {concept.term}
              </div>
              <div className="twin-ipa">
                {lang === "zh-CN" && zhTermFor(concept) && (
                  <span className="twin-zh">{zhTermFor(concept)}</span>
                )}
                {ipaFor(concept.id) && <span>{ipaFor(concept.id)}</span>}
                <button
                  type="button"
                  className="speak"
                  aria-label={t.lesson.speakAria(concept.term)}
                  onClick={() => void speak(concept.term, { conceptId: concept.id })}
                >
                  <Icon name="speaker" size={16} />
                </button>
              </div>
              <p className="twin-cap">{concept.definition}</p>
              <TermAliases concept={concept} lang={lang} />
            </div>
          ) : null,
        )}
        <span className="vs" aria-hidden="true">
          vs
        </span>
      </div>
      <div className="trick">
        <span className="trick-icon" aria-hidden="true">
          <Icon name="bulb" size={22} />
        </span>
        <div>
          <b className={`type-label type-${pair.type}`}>
            {t.mixTypes[pair.type].name} · {t.lesson.trick}
          </b>
          <p>{pair.why}</p>
        </div>
      </div>
      <div className="concept-reading">
        {sides.map(
          (concept) =>
            concept && (
              <ConceptInfo key={concept.id} concept={concept} lang={lang} sources={course.sources} />
            ),
        )}
      </div>
      <p className="strength-line">
        <span className="stars">
          {[0, 1, 2].map((n) => (
            <i key={n} className={n < strength ? "on" : ""} />
          ))}
        </span>
        {t.pairs.strength[strength]}
      </p>
      <div className="foot-row">
        <button type="button" className="btn btn-white" onClick={onShare}>
          <Icon name="share" size={18} />
          {t.pairs.share}
        </button>
        <button type="button" className="btn btn-sun btn-grow" onClick={onPractice}>
          {t.pairs.practice}
        </button>
      </div>
    </div>
  );
}
