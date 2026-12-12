# Kachi

**English** · [简体中文](README.zh-CN.md)

Kachi teaches finance English **in pairs**: rally / selloff, revenue / earnings,
coupon / yield, hedge / pledge. In a headline, one wrong word flips the story,
so every word arrives beside the twin it gets confused with, and every question
is decided by the difference.

**1 foundation pack + 7 reading levels · 281 entries (244 distinct meanings) · 167 confusion pairs · 159 lessons · 2,032 prompts.**
Offline PWA, no account, progress stays on the device. English interface by
default, 中文 one tap away. Live at [kachi-game.vercel.app](https://kachi-game.vercel.app).

<p align="center">
  <img src="docs/images/home.png" width="880" alt="Kachi home on desktop: the level picker, the next pair (rally vs selloff) and the learning path with lesson progress">
</p>
<p align="center">
  <img src="docs/images/teach.png" width="300" alt="A twin teach card: rally and selloff side by side with art, IPA and audio, the trick that separates them, and an example for each word">
</p>

## How it works

- **Try a pair.** Tap either illustration on the home screen to hear the word
  and preview its meaning. Start a lesson to add the pair to your album.
- **Twin teach cards.** Each word has an illustration, IPA, audio and a short
  definition. A tip and two example sentences show how the words differ.
  Each pair carries one of seven labels, including Opposites, Look-alikes
  and Sentence buddies.
- **Questions decided by the twin.** Meaning, scenario and true/false items
  always offer the twin as a distractor, and fill-in word banks always contain
  it. A lesson interleaves its words (rally, selloff, slump, then round two)
  instead of asking about one word four times in a row. Answer options are words
  only: a picture next to "rally" would give the answer away.
- **Eight exercise types:** meaning, scenario, true/false, fill-in, match,
  listen, read-the-news headlines (levels 1–4) and spot-the-flaw audits (level 5).
- **Research and quant practice.** Level 5 has 36 original English report cases: 24
  in lessons and 12 fresh cases leading the six reviews. Diagnose flawed claims,
  check calculations, choose validation methods and judge what the evidence supports.
- **Try again.** A missed question comes back once at the end of the lesson.
  Correct retries earn no XP or mastery credit. The lesson summary shows
  your best combo. The Effects slider controls the hedgehog’s animations,
  feedback sounds and vibrations.
- **Spaced review.** Mastery is tracked per pair on a 1, 3, 7, 14, 30, 60-day
  ladder. Due pairs appear on the home screen and are badged in the album.
  Practice from a pair card targets that contrast. New scenario questions
  stay in the lesson until the learner has attempted them.
- **Three tabs.** _Learn_ is the path, with the next pair up front. _Pairs_ is
  an album of every confusion pair; unmet ones show as silhouettes. _Me_ holds
  your streak, the pairs you slip on most, language, effects and your data.
- **Pair cards.** Any pair you've met can be exported as a 1080×1440 PNG card.

## Levels

Levels follow what you are reading, not which discipline a word belongs to.
Every course is open; level 1 remains the default. The optional level 0 foundation covers investment products, fund costs, and US stock orders.

| Level | Pack                  | When it's done, you can…                          | Concepts |
| ----- | --------------------- | ------------------------------------------------- | -------- |
| 0     | `investing-basics`    | Distinguish fund costs, stock quotes, and orders  | 21       |
| 1     | `t1-finance-news`     | Understand any finance app's headlines            | 42       |
| 2     | `t2-company-earnings` | Tell whether a quarterly release is good news     | 48       |
| 3     | `t3-bonds-rates`      | Follow yield, auction and maturity stories        | 38       |
| 4     | `t4-forex-macro`      | Read currency, central-bank and policy news       | 37       |
| 5     | `t5-quant-research`   | Spot which backtest claim does not hold           | 32       |
| 6     | `hedge-or-pledge`     | Read private-bank and structured-product material | 40       |
| 7     | `t7-options`          | Follow the option chain and basic strategy terms  | 23       |

Every word must appear in the level's source corpus before it is taught
(`content/corpus`, enforced at build time). Course text is original: each pack
ships `zh-CN` and `en-US` `course.json` files, generated from `source.mjs` for
the foundation and levels 1–5 and 7, and hand-written for level 6. The validator keeps the two locales
structurally identical. Original headline drills live in
`content/packs/*/headlines.mjs`; level 5's bilingual report cases live in
`content/packs/t5-quant-research/audits.mjs`. Their figures are hypothetical,
not quotations or actual fund results. Fill sentences for words whose corpus example
never uses the term itself live in `content/packs/fill-overrides.mjs`.

The 21 foundation entries include original bilingual worked examples, uses, and common traps, expandable in twin cards and pair details. ETF structure and index strategy are separate dimensions. The stock-order unit covers bid and ask, market and limit orders, and stop and stop-limit orders through hypothetical quotes and fills. Sources are traceable short Investor.gov excerpts, with US-specific mutual-fund usage labelled. Aliases share one identity; profit margin and trading collateral have separate ids. New headwords ship with MP3s recorded using installed macOS Samantha (US) and Daniel (GB) voices; existing recordings are reused.

Level 7's terminology excerpts come from public investor-education material by the SEC, FINRA, OIC, Cboe and SIFMA, all traceable short quotes; numeric examples are hypothetical. The options words level 6 already teaches (`call`, `put`, `option`, `premium`) keep their identities untouched; level 7 expands them under new two-word entries (`call option` and friends).

## Commands

```bash
pnpm install
pnpm run dev              # vite dev server
pnpm run test             # vitest
pnpm run check            # biome + content validation + tsc + vitest + vite build + build boundaries
pnpm test:e2e             # production build + Playwright (desktop and mobile)
pnpm run generate:course  # regenerate content/packs/*/{zh-CN,en-US}/course.json from source.mjs
pnpm run generate:art     # draw missing term art (then strips the white ground)
pnpm run strip:art        # make term art transparent; idempotent
pnpm run generate:icons   # rebuild PNG icons from public/icon.svg (needs rsvg-convert)
```

## Notes

- **Offline first.** Level 1's English edition is in the main bundle (about
  542 kB of initial JS, including the shared runtime, against a 650 kB budget), so the first screen always
  renders. Every other edition, including level 1 in Chinese, is a lazy chunk
  that the service worker precaches. If a stored Chinese preference cannot load,
  the app temporarily uses the bundled English edition and keeps the saved preference.
- **Switching is atomic.** Level and language switch together only after the
  course has loaded. A failure keeps the current course and offers a retry
  inside the level picker. The chosen level and language are remembered.
- **Your data.** Progress lives in IndexedDB on this device. Export and import
  are under _Me_. You can compare completed lessons and XP before replacing
  existing progress. If another tab has saved changes, export the current
  session before reloading to avoid losing your work.
- **Art.** Term art is transparent WebP. Generated images get their white
  ground removed by `scripts/strip-art-background.mjs`; interior whites survive
  and the drop shadow becomes translucent ink.
- **Type.** Fonts are self-hosted: Bricolage Grotesque for display, Figtree for
  text. Chinese uses the system CJK face.
- **No dark mode, on purpose.** The warm-paper, ink-outline look is the brand.
  Revisit only for a real night-reading use case.
- CI (`.github/workflows/ci.yml`) runs `pnpm run check` on every push and PR.
  Lefthook runs biome on staged files.

## Docs

The vocabulary guide is bilingual; the shared constraint reference is in Chinese.

| English                                                  | 中文                                                               | What it covers                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| [docs/vocabulary-system.md](docs/vocabulary-system.md)   | [docs/vocabulary-system.zh-CN.md](docs/vocabulary-system.zh-CN.md) | Foundation, reading tiers, meaning identities, aliases, migration and content gates |
| [docs/design-constraints.md](docs/design-constraints.md) | [docs/design-constraints.md](docs/design-constraints.md)           | Current product, storage, asset and release constraints                             |

## License

- Code: [AGPL-3.0-only](LICENSE).
- Original course and teaching content (`content/`): CC-BY-SA-4.0.
- Third-party news quotations, links and brands keep their own rights and are
  not relicensed with the course pack.
