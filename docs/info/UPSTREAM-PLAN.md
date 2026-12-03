# Upstream plan — what to send back to phc4rdoso/vgc-planner, in what order, and how

> Audience: the owner, future Claude sessions, and (by way of the PR descriptions it drafts) the upstream maintainers. Status: TRACKED (fork-only; this file is never sent upstream, like everything under docs/). Last verified: 2026-10-11 ~17:50 Phoenix — re-checked: `gh repo view skymitch9/vgc-planner --json isFork,parent` (isFork true, parent phc4rdoso/vgc-planner); `git fetch upstream` + `git log --oneline 6dcd633..upstream/main` (2 new upstream commits); `gh pr list -R phc4rdoso/vgc-planner --state all` (still empty); for candidates D–G `gh pr view N -R skymitch9/vgc-planner --json mergeCommit,commits`, `git show --stat` per commit, and the `import` lines of the new files (dependencies); `git cat-file -e upstream/main:<path>` for the files those imports need. The PR 0 / A / B / C rows are from 2026-10-10 (hashes re-confirmed to exist; file lists not re-derived). NOT checked: whether any cherry-pick applies cleanly to upstream `main` (nothing cherry-picked), `npm run check` on an upstream-based branch, D–H conflict size, and whether the maintainers want any of it.

Owner instruction (2026-10-10): *"I want to be able to commit as much of this back to the main code base as possible. lets make a plan for that after everything is working. save architecture questions for them."* Rule for every PR here: [access/CONTRIBUTING-UPSTREAM.md](../access/CONTRIBUTING-UPSTREAM.md) — no docs/ changes upstream, and the PR description says so.

## The upstream repository

| | |
|---|---|
| Repo | **https://github.com/phc4rdoso/vgc-planner** — "VGC Gameplan Planner: flowchart gameplans for Pokémon Champions with turn-by-turn damage (vgcplanner.app)", MIT, owner `phc4rdoso` (matches `LICENSE`: "Copyright (c) 2026 phc4rdoso") |
| Default branch | `main`, head `f29911d` (2026-11-11), measured 2026-12-03 after `git fetch upstream` (was `44792e8` on 2026-10-24). No Reg M-D support upstream as of that head. |
| Our base | **`f29911d` once planner PR #16 (`sync/upstream-2026-12`) is merged, as a MERGE commit (a squash would drop upstream's ancestry and leave the base at `44792e8`)**; **`44792e8` since 2026-10-24** (planner PR #11 merged upstream into our `main`). Before that it was `7c75463` "Merge branch 'docs/readme-demos'" (`git merge-base main upstream/main`). Since 2026-10-10 18:55 skymitch9/vgc-planner IS a real GitHub fork (`isFork: true`, parent phc4rdoso/vgc-planner), so PR branches are pushed to `origin` and opened against the parent. |
| Upstream has moved | **2026-10-24: MERGED.** Planner PR #11 is a true merge of upstream `main` through `44792e8`: all 23 commits since `7c75463`, i.e. binding/trapping moves, the mobile layout, the What's new box (server migration 0006), server-side gameplan `created_at` (migration 0007), reopen after sign-in, turn copy / scroll into view. 0 commits behind as of that merge. ⚠️ The conflict predictions for candidates A–J below were written against the old base; re-derive them when a candidate is actually cut (`actions.ts`, `events.ts`, `store.ts`, `team-view.ts` and `state.ts` all moved). History of this row: **Re-checked 2026-10-11: 10 commits ahead of `7c75463`** (upstream `main` = `ffca430`; 33 files, +662/−55 since our base). The two new ones (2026-10-11 ~05:1x UTC) are BUG FIXES our fork lacks: `90167eb` negative priority (Trick Room, Roar, Counter… move last again) — touches `src/domain/simulation/{engine,state,tables,turn}.ts`, `src/domain/move-effects.ts`, `scripts/fetch-move-effects.mjs`, `src/ui/views/drawer.ts`, `tests/helpers/stub-calc.ts`, `tests/mechanics.test.ts`; `ffca430` Floette-Mega "isn't in the calculator's data" + Aegislash — touches `src/domain/showdown.ts`, `src/domain/simulation/{calc-types,engine,state,turn}.ts`, `tests/species.test.ts`. ⚠️ `drawer.ts` is also touched by PR A and candidate F. Whether to merge upstream into our `main` is an owner question (TODO). As of 2026-10-10 it was **8 commits ahead of `7c75463`, 0 behind** (`gh api .../compare/7c75463...main`): `f46e0fc` copy a turn; `ebd0ccb`, `d2017e1` keep a turn in view beside the editor; `299c54f`, `00537e3`, `5a4fdcc`, `43bdadd`, `6dcd633` the "What's new" news box (incl. server migration `0006_news_seen.sql`). They touch `src/ui/actions.ts`, `src/ui/events.ts`, `src/domain/model.ts`, `tests/codec.test.ts` — files our PRs also touch, so expect small conflicts. |
| Upstream PRs | none, open or closed (`gh pr list -R phc4rdoso/vgc-planner --state all` is empty, re-checked 2026-10-11) — ours would be the first. Upstream has 0 GitHub Actions workflows. |

How it was found: `gh search repos vgc-planner` and `gh search repos "VGC Gameplan Planner"` both return `phc4rdoso/vgc-planner` (the only repo naming vgcplanner.app); `gh repo list phc4rdoso` lists it; its history contains our base `7c75463`. Confidence: high.

## ⚠️ Finding: pre-fork PR #1 (Team builder + Top builds) is NOT upstream — it has to go first

[SPLIT-ARCHITECTURE.md](SPLIT-ARCHITECTURE.md) listed Top builds as "already upstream (PR #1)" (corrected there since). That was wrong: PR #1 was merged into **skymitch9/vgc-planner** (`3d7f466`, commit `7148d22`), and upstream has no `src/data/`, no `src/domain/dex.ts`, no `src/infra/dex-loader.ts` (checked with `gh api .../contents`). Both later PRs import from it:

- PR #2: `src/ui/views/drawer.ts` imports `currentDex, loadDex` from `src/infra/dex-loader.ts` to read move target types from `src/data/champions-mc.json`.
- PR #3: `src/domain/team-feed.ts` imports `spreadLine, toID, type Dex` from `src/domain/dex.ts`; `fillSpreads` uses the usage data from `src/data/usage-mc.json`.

So the order is **PR 0 → A → B → C**, not A → B → C.

## What to send, in what order

| # | Upstream PR | Commits (cherry-pick in this order) | Size | Depends on |
|---|---|---|---|---|
| 0 | **Team builder with Reg M-C legality + Top builds** (pre-fork PR #1, merge `3d7f466`) | `7148d22` | 18 files, +1423 / −108 | — |
| A | **Turn editor offers only legal move targets** (pre-fork PR #2, merge `a438531`) | `4f0a469`, `c743061` | 5 files | PR 0 (dex loader + `champions-mc.json`) |
| B | **`Team.estimatedSpreads` + spread fill-in from usage** (domain half of pre-fork PR #3, merge `287604c`) | `26af519`, `0740c77` | 12 files | PR 0 (`dex.ts`, `usage-mc.json`) |
| C | **Team feed picker ("★ Top teams")** (infra/UI half of pre-fork PR #3) | `4c19d54`, `da4c6b9`, `a6357ee` | 13 files | B |

### Later fork features — further candidates D–H (added 2026-10-11)

Each landed as its own PR on skymitch9/vgc-planner (owner rule: one PR per feature, so each can go upstream alone). Dependencies are from each commit's `import` lines, checked against `upstream/main` (files that exist upstream are not dependencies: `paste-links.ts`, `regulation.ts`, `showdown.ts`, `state/instance.ts`, `ui/icons.ts`).

| # | Upstream PR candidate | Our PR / merge | Code commits (cherry-pick in order) | Files touched | Depends on |
|---|---|---|---|---|---|
| D | **Import dialog: bulk import teams from pastes** (two tabs: "Teams from pastes" + "Backup file (JSON)") | #1 / `20b7636` | `4674e2b` (domain split + tests), `52662c8` (dialog), `7bbc5a5` (README) | `src/domain/bulk-import.ts`, `tests/bulk-import.test.ts`; `index.html`, `src/styles/{builder,components,layout}.css`, `src/ui/{actions,app,bulk-import,events}.ts`; `README.md` | **PR 0** (`writeTeam`, `setProblems`, `teamProblems` from `src/domain/dex.ts`; `loadDex` from `src/infra/dex-loader.ts`) and **B** (`fillSpreads` from `src/domain/team-feed.ts`, `setEstimated` from `model.ts`). A standalone D would need the fill-in step and the legality warnings cut out. |
| E | **Use a saved team as the opponent** (New gameplan / Edit opponent) | #2 / `0b3eb68` | `e839b02`, `96f9f2a` (README) | `src/domain/saved-teams.ts`, `src/ui/saved-teams.ts`, `tests/saved-teams.test.ts`, `src/main.ts`, `src/ui/actions.ts`, `src/styles/canvas.css`; `README.md` | **none** of ours — imports only `showdown.ts`, `types.ts`, `model.ts`, `state/instance.ts`, `dom.ts`, all upstream. ⭐ The smallest independent candidate. `actions.ts` changed upstream since the base, so expect a small conflict. |
| F | **Colour every move name by its type** | #3 / `f51dbdc` | `bf9af5b` | `src/ui/move-type.ts`, `tests/move-type.test.ts`, `src/styles/{builder,components}.css`, `src/ui/{app,builder-html,events,top-builds,top-teams,welcome-previews}.ts`, `src/ui/views/{drawer,plan-view,result-card,team-view}.ts`, `README.md` | **PR 0** (`currentDex` from `dex-loader.ts`; edits `top-builds.ts`, `builder-html.ts`) and **C** (edits `top-teams.ts`). Without them, drop those hunks; the core (`move-type.ts` + drawer/result/plan views) needs only a move→type lookup. `drawer.ts` conflicts likely (upstream `90167eb`, our PR A). |
| G | **Duplicate a team, optionally with its gameplans** | #4 / `31a9cbf` | `98b56c5` | `src/domain/model.ts` (`cloneTeam`), `src/domain/bulk-import.ts` (`copyNameFor`), `src/ui/{actions,events}.ts`, `src/ui/views/team-view.ts`, `tests/clone-team.test.ts`, `README.md` | **D** (`copyNameFor` lives in `bulk-import.ts`) and **B** (copies `estimatedSpreads`). Standalone it needs `copyNameFor` moved next to `cloneTeam` and the `estimatedSpreads` line dropped. |
| H | **Keep the library in sync across tabs** (`storage` events merged per record; revision + savedAt stamp; stale-save check; fixes KI-4) | #8 / `e69049c` | the branch's commits (see `gh pr view 8`) | `src/domain/library-sync.ts`, `src/domain/codec.ts`, `src/infra/repository.ts`, `src/state/{store,instance}.ts`, `src/main.ts`, `tests/{library-sync,repository,codec}.test.ts` | nothing of ours (standalone; touches the codec envelope, so send it with care) |
| I | **Export a team as a Showdown paste** (copy, .txt download, Export-dialog option, sidebar menu) | #6 / `6677f4f` | `a5834f3` | `src/domain/dex.ts` (`showdownPaste`), `src/domain/strings.ts` (`fileName`), `src/ui/views/team-view.ts`, `src/ui/actions.ts` (`downloadText`), `src/ui/events.ts`, `tests/showdown-export.test.ts` | PR 0 (`writeTeam` lives in `dex.ts`); otherwise standalone |
| J | **Import a backup from a URL** (Fetch in the Backup tab; `?import=<url>` deep link that never auto-imports) | #7 / `f7ff6a5` | the branch's commits (see `gh pr view 7`) | `src/infra/backup-url.ts`, `src/ui/bulk-import.ts`, `src/main.ts`, `src/config.ts`, `src/infra/prefs.ts`, `src/state/store.ts`, `src/styles/builder.css`, `tests/backup-url.test.ts`, `tests/repository.test.ts` | D (the Import dialog with two tabs); CSP note for `connect-src` |

Suggested order, if the owner wants them (a suggestion, not a decision): **E** first (independent), then H once built, then 0 → A → B → C → D → G, with F after PR 0 (and C for its last hunk).

Non-docs changes since the base that are **not** in any upstream PR: `431b7be` (README link moved to `docs/info/ARCHITECTURE.md` — upstream keeps `docs/ARCHITECTURE.md`, so their link must stay; plus `package-lock.json` `"peer": true` churn from a different npm version), `45f9d46` (`eslint.config.js` ignores `.claude/` — harmless, upstream does track a `.claude/` folder, but send it only if their lint trips on it), `9fbf0e5` (`.dev.vars.example` YouTube key — see PR C). Full list: `git log --oneline 3d7f466..main -- ':!docs'` plus `7148d22`.

### Exact file lists (from the merged diffs)

**PR 0 — `7148d22`:** `README.md`, `e2e/smoke.mjs`, `package-lock.json`, `package.json`, `scripts/build-champions-data.mjs`, `scripts/fetch-usage.mjs`, `scripts/usage-reduce.mjs`, `src/data/champions-mc.json`, `src/data/usage-mc.json`, `src/domain/dex.ts`, `src/infra/dex-loader.ts`, `src/styles/builder.css`, `src/styles/index.css`, `src/ui/builder-html.ts`, `src/ui/picker.ts`, `src/ui/top-builds.ts`, `src/ui/views/team-view.ts`, `tests/dex.test.ts`.

**PR A — `4f0a469`:** `src/domain/simulation/targets.ts`, `tests/targets.test.ts`. **`c743061`:** `e2e/smoke.mjs`, `src/ui/events.ts`, `src/ui/views/drawer.ts`.

**PR B — `26af519`:** `src/domain/team-feed.ts`, `tests/fixtures/team-feed.json`, `tests/team-feed.test.ts`. **`0740c77`:** `src/domain/codec.ts`, `src/domain/model.ts`, `src/domain/team-feed.ts`, `src/domain/types.ts`, `src/infra/account-repository.ts`, `src/ui/actions.ts`, `src/ui/views/team-view.ts`, `tests/codec.test.ts`, `tests/team-feed.test.ts`.

**PR C — `4c19d54`:** `src/config.ts`, `src/infra/prefs.ts`, `src/infra/team-feed.ts`, `src/state/store.ts`, `src/types/env.d.ts`, `tests/repository.test.ts`, `tests/team-feed-loader.test.ts`. **`da4c6b9`:** `src/domain/model.ts`, `src/styles/builder.css`, `src/ui/actions.ts`, `src/ui/events.ts`, `src/ui/top-teams.ts`, `src/ui/views/team-view.ts`. **`a6357ee`:** `README.md`.

⚠️ **B/C is not a clean cut in our history.** `26af519` puts `readFeed` / `resolvePaste` (feed parsing) in `src/domain/team-feed.ts` next to `fillSpreads`, and `fillSpreads` is only called from `src/ui/top-teams.ts` (C). A standalone B therefore needs two hand edits on the upstream branch, said so in the PR: (1) move `fillSpreads` (+ `stillEstimated`) into its own module (e.g. `src/domain/spread-fill.ts`), leaving the feed parsing for C; (2) give it a caller — the natural one is filling missing spreads (labelled Estimated) when a paste without `EVs:` lines is loaded through the existing paste box / link loader. If that is too much rework, send B and C as one PR after the conversation C needs anyway.

## What the maintainers may push back on, and the suggested answer

**PR 0 — Team builder + Top builds**
- *Two generated JSON files committed to `src/data/`.* Answer: regenerated by `npm run champions-data` / `npm run usage` from Showdown's own validator and Smogon's public usage stats; committing them keeps the build offline and deterministic. They already load lazily through `src/infra/dex-loader.ts`.
- *`package-lock.json` changes.* Answer: regenerate the lock on the upstream branch with their npm version rather than sending ours.
- *Reg M-C hard-coded.* Answer: `FORMAT` in `scripts/build-champions-data.mjs` is the one switch, documented in the README.

**PR A — legal move targets** (small and uncontroversial once PR 0 is in)
- *Why read target types from `champions-mc.json`, not the calculator?* Answer: `@smogon/calc` only knows spread target types and reports the rest as `any`; the simulation only branches on spread types, so it is unaffected; unknown types stay permissive.
- *Existing saved plans with now-illegal targets.* Answer: nothing is migrated or deleted; a saved illegal target shows once flagged "(not a legal target)" until replaced, and saving a new illegal value is refused with a toast.
- *Smoke test change.* Answer: `e2e/smoke.mjs` used to set Earthquake to "Both foes", now impossible; it asserts "All". Say honestly that the smoke test's later turn-result step times out on unmodified code too (our KI-1).

**PR B — `Team.estimatedSpreads` + fill-in**
- *Data-model change on a synced type.* Answer: optional and bounded in the codec, older data loads unchanged, the account record carries it only when non-empty, cleared on a hand edit of that Pokémon's spread or a hand-replaced paste. No D1 migration (it rides inside the team JSON) — ask them to confirm their server stores the team opaquely; we only unit-tested sync against the in-memory store.
- *Is an estimated spread misleading?* Answer: every filled spread carries a visible "Estimated spread" chip; spreads from the paste are never overwritten.

**PR C — team feed picker** (needs a conversation first: open an issue before the PR)
- *A new preference (`teamFeedUrl`) and a new UI surface.* Answer: the production default is empty, so nothing is fetched until a user enters a feed URL. If they prefer, drop the preference and use the build-time `config.teamFeed.defaultUrl` only. See question 3 below.
- *CSP `connect-src`.* `public/_headers` and `deploy/security-headers.inc` allow only `'self'`, cloudflareinsights.com, pokepast.es, vrpaste-backend.vercel.app and replay.pokemonshowdown.com, so on vgcplanner.app **any** feed origin is blocked (our KI-2). Answer: they add the one origin they choose to trust, or the feature is dev-only until they do. Never `connect-src *`.
- *The feed format becomes a public contract.* Answer: it is small (`format`, `generated`, `entries[]` with `paste` and a `spreads` flag; shape in the README section from `a6357ee` and [SPLIT-ARCHITECTURE.md](SPLIT-ARCHITECTURE.md)) and validated like untrusted data (bounded counts, capped strings, whitelisted tiers, same-origin pastes only, malformed entries skipped). Offer a `version` field before it goes public.
- *`.dev.vars.example` `YOUTUBE_API_KEY`.* **Still on `main` as of 2026-10-10** (added by `9fbf0e5`, a docs commit). It is App 2's business; the planner never reads it. It is in none of the commits above, so cherry-picking keeps it out — do not add it upstream. Removing it from this fork's `main` too is a separate one-line cleanup for the owner to decide.
- *Who runs the feed?* Answer: the planner only consumes a static JSON + pastes; the aggregation is a separate repo and not part of the PR (question 1).

## Mechanics

1. ~~One-time: add the `upstream` remote and create a real GitHub fork.~~ DONE 2026-10-10: `upstream` remote configured; skymitch9/vgc-planner was swapped to a real fork (see [CONTRIBUTING-UPSTREAM.md](../access/CONTRIBUTING-UPSTREAM.md)). PR branches push to `origin`.
2. Per PR: `git checkout -b upstream/<topic> upstream/main`, then `git cherry-pick <commits from the table, in order>`. Resolve conflicts against upstream's newer `actions.ts` / `events.ts` / `model.ts` / `codec.test.ts`: keep their behaviour, add ours.
3. docs/: none of the commits above touch `docs/`, so a branch built from `upstream/main` carries none of ours. ⚠️ Never run a `git rm -r --cached docs` step (an early version of [CONTRIBUTING-UPSTREAM.md](../access/CONTRIBUTING-UPSTREAM.md) had one; removed 2026-10-10 18:2x) on a branch based on `upstream/main` — upstream has its own `docs/ARCHITECTURE.md` and `docs/media/` (the README demos), and that step would delete them in the PR. That doc's check still applies unchanged: `git diff --stat upstream/main...HEAD -- docs` must print nothing. Its PR-description line and explicit-staging rule apply as written.
4. `npm ci && npm run check` (typecheck + lint + tests) on the branch; also `npm run build` for PR 0 and C.
5. Push to `origin` and open the PR against `phc4rdoso/vgc-planner:main` (`gh pr create -R phc4rdoso/vgc-planner --head skymitch9:<branch>`), one at a time — wait for the first review before opening the next. **Owner's go required** before the first one.

### PR description template

```markdown
## What
<one paragraph: the user-visible change>

- `<file>`: <what it does>

## Why
<the problem, one or two sentences>

## Verified
- `npm run check`: typecheck + lint clean, <N> tests pass (branch based on upstream main <sha>).
- <browser checks, if any>

## Not verified
- <specific>

docs/ is intentionally excluded from this PR; it lives only in skymitch9/vgc-planner.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

<session link of the session that opens the PR>
```

Cherry-picked commits keep their `Co-Authored-By: Claude …` trailers (upstream's own commits carry the same kind of trailer).

## Architecture questions to save for the maintainers (owner instruction: ask, do not decide)

1. **A separate aggregation app + API + DB.** We run tournament / YouTube / Smogon aggregation as its own repo (vgc-meta: SQLite, CLI, publishes a static `feed.json` + pastes). Would they want the planner to talk to such a service through an API, keep consuming static files, or depend on none at all?
2. **Does a team feed belong in the product?** Or should "load a team" stay pastes + pokepast.es / VR Pastes links, with feeds left to third-party sites that link to pastes?
3. **Where a feed URL lives:** a user preference (what PR C does), a build-time constant they control, or a short curated allow-list (which also settles the CSP question).
4. **Showdown-based simulation outside the planner.** Our full-battle simulator (Pokémon Showdown's engine with its Champions mod, Monte Carlo over leads) lives in vgc-meta and outputs pokepastes; the planner's engine (`src/domain/simulation/`) stays the planned-turn calculator. Would they want sim results surfaced in the planner (e.g. importing a report), or keep the two apart?
5. **The news box** (`src/domain/news.ts`, upstream since `5a4fdcc`): do they want an entry per accepted feature, and written by whom?

## Not upstream material at all

| What | Why it stays here |
|---|---|
| `docs/` (all of it) | Owner rule 2026-10-10; fork-only operating docs. |
| The vgc-meta repo (`..\vgc-meta`) | App 2: scrapers, SQLite, simulator, feed publisher. Its own project. |
| Branches `feature/top-teams`, `feature/top-teams-data` | The in-repo aggregation pipeline (`scripts/fetch-teams.mjs`, source parsers, `src/data/teams-mc.json`, usage cores). Superseded by vgc-meta; kept in this repo as history. |
| `9fbf0e5` `.dev.vars.example` `YOUTUBE_API_KEY` | App 2's secret; the planner never reads it. |
| `431b7be` README link + lockfile churn | Follows our docs move, not theirs. |
| A production feed origin in the CSP (KI-2) | Only meaningful once a public feed exists and they agree to trust it. |
