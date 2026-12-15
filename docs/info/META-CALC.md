# Meta calc — one move against the whole meta, with a KO ruler

> Audience: future Claude sessions and the owner. Status: TRACKED. Last verified: 2026-12-07 — `npm run check` (405 tests pass, lint and typecheck clean) on branch `feat/meta-calc`; the dialog opened and was used in a real browser (Vite dev server on `http://127.0.0.1:5199`, a fresh origin with a test team: Garchomp, Incineroar, Floette-Eternal, Heatran), both directions, the Intimidate stage, sorting by Damage, a pasted Kingambit @ Choice Band (KI-8 notice shown) and Heatran (the "not in the calculator's data" message shown). NOT verified: the e2e smoke test (KI-1, not run); a phone or a 390 px window (the narrow-layout CSS exists but was never seen); the owner's real M-D teams on `localhost:5173` (not opened, to keep his library untouched, KI-4); any deployed build; the numbers against an outside calculator (they come from the same `@smogon/calc` engine as turn results, checked in tests against direct engine calls).

Idea source: vgc-meta `docs/info/WISP.md`, "Ideas worth borrowing" 3 (owner order 2026-12-07: "Get wisp features"). Our own build; nothing of wispcoach's was copied.

## What it does

From a team page, **Meta calc** (beside Speed tiers) opens a wide dialog:

- **My Pokémon attacks the meta**: one of the team's Pokémon (the Builder's selected slot first) or a pasted set, and one move, against each of the top 30 / 60 / 100 meta sets. A table per meta set: usage, the set's item, the damage range as % of its HP (with a bar), the **KO ruler**, and its build (nature and Stat Points; hover for ability and moves). A summary line: *"Garchomp Earthquake: OHKOs 4 of 30 meta sets (+2 more on a roll), 2HKOs 11; 5 not affected"*.
- **The meta attacks my Pokémon**: the reverse. Each meta set's most damaging move into my Pokémon (fewest hits, then the higher chance, then the more damage), with a "Best move" column.
- Sort by any column (click again to reverse), filter by name.
- Field toggles: weather, terrain, **their own weather / terrain** (on by default: with Weather / Terrain on None, the meta Pokémon's Drought, Drizzle, Sand Stream, Snow Warning or a Surge sets it, a Mega's ability included, else my Pokémon's; `pairField` with the simulator's `ENTRY_WEATHER` / `ENTRY_TERRAIN` tables; Rillaboom's Grassy Surge halves Earthquake), spread move into both foes (the 0.75 cut), Helping Hand, Reflect, Light Screen, Aurora Veil, Friend Guard (the SP optimizer's set, shared from `src/ui/sp-optimizer.ts`), **Intimidate on the attacker** (−1 Atk, only moves that use Attack), the attacker's and the defender's stat stage (−2…+2, on the stat the move uses / hits), and "My Mega as Mega". **No Tera**: Champions has none; a pasted `Tera Type:` line is kept in the paste but nothing in this app calculates it.
- **Meta** selector: the team's regulation by default (Reg M-D for an M-D team), switchable.

## The KO ruler

- `hits`: the fewest uses of the move with any chance to KO (1–4), and `chance`: that chance. Shown as "OHKO", "OHKO 31%", "3HKO 50%", "5HKO+", "No effect".
- `sure`: the fewest hits that KO on every roll, shown beside a chance ("sure 2HKO").
- Each hit is its own roll out of the calculator's 16. The chance is exact: `koChanceN` in `src/domain/sp-optimizer.ts` convolves the roll distribution (totals capped at the HP), checked against brute force in `tests/meta-calc.test.ts`. The optimizer's 1- and 2-hit `koChance` now delegates to it (same results; its tests pass unchanged).
- **Focus Sash and Sturdy** hold the first single hit at 1 HP (the rule `turn.ts` uses, Mold Breaker aware): an OHKO becomes a sure 2HKO with a "Focus Sash" chip.
- The summary counts **guaranteed** KOs: "OHKOs X" = sure in one hit; "+K more on a roll" = a chance in one hit but not sure; "2HKOs Y" = sure in two (and not sure in one). Rows the calculator can't do are left out of N and counted separately; so are meta sets with only status moves in the reverse direction (Sableye and Audino in the top 150: "status moves only").

Not modelled between hits (so a ruler past one hit can be off: recovery makes it too optimistic for the attacker, Multiscale too pessimistic): Leftovers, Sitrus Berry and other recovery, Multiscale / Shadow Shield wearing off after the first hit (the calculator applies it at full HP, so later hits are understated), crits, Intimidate immunities (Clear Body, Defiant… the toggle just sets −1), a second Intimidate, when two weather abilities meet (the meta Pokémon's wins here; in a game Speed decides), stat changes from the move itself (Draco Meteor's drop: every hit is calced at the starting stage).

## Where the meta comes from

`metaSets(dex, N)` in `src/domain/meta-calc.ts`: the regulation's `Dex` usage stats, top N by usage (`dex.usage.mons`, Smogon order), each built with `setFromUsage` (top item or Mega Stone, the ability its base form can have, the four most used legal moves, the **most common spread**). A Mega usage entry (e.g. "Salamence-Mega") is calced as the Mega; others as their base form. This is the same source as Top builds and the Speed tiers meta list.

**For Reg M-D (since PR #20, deployed 2026-12-15) this is `usage-md.json`**: a rank-based snapshot of Pokémon Champions Battle Data's ladder ranking, credited in the dialog, with Heatran, Regidrago, Latias and the other M-D newcomers in the meta; ranks, not percentages (KNOWN_ISSUES KI-9). Until 2026-12-15 it was Reg M-C's Smogon usage standing in (the old KI-7, now in DONE.md).

The vgc-meta team feed (real tournament teams) is NOT used: it is network-only and reachable only where the feed is served (KI-2). A feed-based meta would be a second source; this one needs no server.

## One calc path

Every number goes through `CalcEngine.damage` (the `@smogon/calc` wrapper in `src/domain/simulation/engine.ts`), with the SP optimizer's `monFor` (now exported) to build each Pokémon at full HP and its `fieldOptions` for the field. Stages are set on the `MonState.boosts` the engine already passes to the calculator. Nothing re-implements the damage formula.

## KI-8 (the calculator's missing Reg M-D data)

- My Pokémon missing from the calculator (Heatran and the other M-D newcomers): the dialog says so and that it works once `@smogon/calc` has them.
- A meta set the calculator lacks: its row says "no calc data" (hover for why) and it is left out of N.
- An item the calculator lacks (Choice Band, Choice Specs, Assault Vest…): a notice names it (`ignoredItemsMetaNote` in `src/ui/calc-gaps.ts`), and a meta set holding one is marked "item ignored". The damage is calced as if it weren't held.

## Files

| File | What |
|---|---|
| `src/domain/meta-calc.ts` | `metaSets`, `koRuler`, `rulerLabel`, `metaCalc`, `metaThreats`, `summarize`, `summaryLine`, `sortRows` (pure, no DOM) |
| `src/domain/sp-optimizer.ts` | `koChanceN` (n-hit KO chance), `monFor` (exported) |
| `src/ui/meta-calc.ts` | the dialog (`openMetaCalc`) |
| `src/ui/views/team-view.ts` | the "Meta calc" button (shown when the regulation has usage stats and the team has a Pokémon) |
| `src/styles/builder.css` | `.mc-*` |
| `tests/meta-calc.test.ts` | 16 tests: ruler math vs brute force, Sash, labels, the meta builder, rows vs direct engine calls, toggles (spread, stages, screens, own weather/terrain, Intimidate), missing Pokémon, status-only sets, sorting, the summary counts, the reverse direction, and every one of the 150 usage entries calculating both ways |

Speed: 30 meta sets ≈ 8 ms in Node (measured once, 2026-12-07); the reverse direction does up to 4 calcs per meta set.
