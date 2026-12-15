# Team-builder parity with championsbattledata.com

> Audience: future Claude sessions and the owner. Status: TRACKED. Last verified: 2026-12-15 15:0x Phoenix. Their site
> was read in the built-in browser with the owner's Froslass six imported (`skymitch-md-froslass-salamence-2026-12-07`,
> Modest Froslass). Our side was read from code: `src/domain/speed-tiers.ts`, `src/ui/*.ts` file list,
> `src/ui/sp-optimizer.ts` header, and vgc-meta's docs README. NOT verified on their site: Auto Build, Tournament Test,
> Suggestions, Optimize and Solver were read as descriptions only, not run. Only Team Evaluation was run (one of its 3
> free tries). The Speed toggles were not exercised, and Speed rows 36–48 were not read.

Owner ask (2026-12-15, in the vgc-meta session): "look at https://championsbattledata.com/team-builder/ with my team in
the team builder. I think i want those features to help us build teams in the future. especially the speed options in the
team overview. I basically want their whole team builder tool" + "and the solver maybe".

**Rule for the build:** this is OUR implementation, on our Dex, calculator and sims. Do not copy their code, wording or
assets. Same approach as the Meta calc (META-CALC.md: "nothing of wispcoach's was copied").

## Their data API (could replace the KI-7 stand-in)

- `https://championsbattledata.com/api`, `/api/rankings`, `/api/pokemon/:name`, `/api/battle/:format/:name`. Uses
  Showdown IDs, Doubles and Singles, seasons `Current`, M9…M1, and daily snapshots. The M9 dailies run from 02_12_2026.
- Rankings list 288 Doubles Pokémon in order: Rillaboom, Sneasler, Heatran, Whimsicott, Primarina…
- Per-Pokémon rows cover moves, items, abilities, natures and Stat Point spreads, each with a %. Example: Froslass
  Blizzard 99.8, Shadow Ball 96.9, Protect 96.5, Aurora Veil 91.3, Haze 3.1.
- **"Current" is Reg M-D.** M-D-only species are near the top: Heatran #3, Regieleki #7, Regidrago #6. Read 2026-12-15.
- **Rules** (`/api-rules/`, read 2026-12-15):
  - Personal, community and commercial use are allowed, with ATTRIBUTION: "Battle data provided by Pokémon Champions
    Battle Data" plus a link.
  - Reasonable caching is allowed.
  - Not allowed: a mirror, an archive, a bulk redistribution or a competing API. No fixed rate limit.
- A dated snapshot generator (like `scripts/fetch-usage.mjs`) writing `src/data/usage-md.json` is caching, not a mirror,
  as long as it is one snapshot that we refresh, and it carries the attribution in the UI.
  - ⚠️ KI-2: the deployed build's CSP blocks new origins at runtime. A build-time snapshot avoids that.

## Feature catalogue → what we have → gap

| Their feature | What it does (as read) | Ours today | Gap |
|---|---|---|---|
| **Team Overview › Speed** | Inline list of your team plus the Top N meta (30 default, selector) on their most common sets, fastest first. Extra rows when a mon often runs Choice Scarf or a Speed ability (Unburden ×2, Chlorophyll, Swift Swim…). Usage rank, nature, Speed SP, ability and item on each row. Controls: weather None/Sun/Rain/Sand/Snow; Trick Room; YOUR Tailwind + stage −6…+6; OPPONENTS' Tailwind + stage −6…+6. | `speed-tiers.ts` dialog (planner). One Tailwind, Trick Room and Scarf toggle each, stage −1/0/+1 only. Top 40 by usage (common spread + max-Speed benchmark). "Meta speed list" view (30/60/100, Min/Max/Max+, Icy Wind, Paralyzed, foe Scarf). | Per-side Tailwind and ±6 stages. Weather plus Speed-ability rows (Chlorophyll, Swift Swim, Sand Rush, Slush Rush, Unburden, Quick Feet…). Per-mon Scarf rows from item usage instead of a global toggle. Inline on the team view, not a dialog. **M-D usage: ours lists M-C's (KI-7), so Regieleki, Regidrago, Heatran and Latias are missing.** **Step 1 state (2026-12-15): built on branch `feat/speed-panel`, [PR #20](https://github.com/skymitch9/vgc-planner/pull/20), merged e3e552f and deployed on docker1 2026-12-15 15:32.** All of the gap above, plus a Min/Max/Max+ benchmark view kept from the old meta list; M-D usage from a rank-based snapshot of their API (KI-9 for what it can't say). Not built: Quick Feet and Surge Surfer rows (no status or terrain control). |
| Team Overview › Offense | Average type multiplier of each attacking type we carry vs the Top N typings. "Average pressure": every damaging move scored by multiplier × power × STAB, averaged per type. | — (Meta calc does one move vs the top 30/60/100) | New, and calc-free: type chart plus base power. |
| Team Overview › Defense | The same, the meta into us (common sets). Shared weaknesses (N weak · M resist per type). | — | New, calc-free. |
| Archetype + title | Archetype picker (14 styles), saved team list with a search and archetype filter. | Team list, titles. | Archetype tags: already the 12-12 idea #3 in TODO. |
| Box | The Pokémon you own; Auto Build can build only from it. | — | New (localStorage). |
| **Team Evaluation** | Four 0–100 scores: Synergy, Offense, Defense, Speed. 13 "Team Building Checks", each GOOD/OK/WATCH: archetype fit, Mega options, speed control, Protect/positioning, spread damage, priority, physical/special, utility, shared weakness, field consistency, coverage gaps, speed spread, lead viability. Threats list: each Top-N mon's OHKO/2HKO pressure on our six, and our best answer with the calc. Speed score = outspeed share under normal, opposing Tailwind and Trick Room. | Meta calc (one move ↔ meta). vgc-meta team-screen gives real sim win rates vs the field. | New. Heuristic scores are cheap. Threat calcs need @smogon/calc, and **KI-8 blocks every M-D newcomer** (0.12.0 is still the latest on npm as of 2026-12-15): the owner's own Heatran cannot be calced. |
| Settings | Top X, items/moves per threat, usage floor, threat spreads (none/1/2/3 most common), accuracy/abilities/items/speed toggles, field (weather, terrain, TR, Tailwind/Reflect/Screen per side), exclusions, stat stages, which checks are on. | Meta calc has some of this. | New, shared by Evaluation/Optimize/Suggestions. |
| Optimize | Per mon: tries SP spreads, every nature, optionally new moves vs the Top N, scored by who moves first and hits-to-KO both ways (incl. own Tailwind/TR/weather), weighted by usage. Keep nature / keep Speed / pin moves. Apply. | `sp-optimizer.ts`: fewest SP to KO one target or survive one hit. vgc-meta spread-search (sims). | Extend the optimizer from one target to the whole meta. |
| Suggestions | Swap candidates for the members the failing checks point at, re-scored vs the team's 8 worst threats, then the full evaluation. | vgc-meta improve / plan-search (sims, offline). | New in the planner. |
| Auto Build | Fills open slots (or a whole new team) by the checks + suggestion score; Fast/Medium/Deep; preferred archetype; Box only; optimize SP. | vgc-meta improve (offline). | New. |
| **Tournament Test** | Plays our team 2v2 vs up to 1,945 real recent tournament teams: 4 played turns + a fixed rest, both sides' bring-4 chosen blind, 50 = even. | **vgc-meta team-screen on the Izzy queue** (full battles, value net, real field). Stronger than theirs, but offline. | A front end: submit/show a team-screen from the planner, or show the latest result. |
| **Solver** ("maybe") | Board editor (both sides' sets, HP, status, stages, field, Tailwind/TR) → simultaneous-move search over N turns → ranked actions. | **vgc-meta coach / bot lookahead** (search + value net) follows a Showdown battle; `capture/` reads a real Champions screen. | A position editor that sends the board to the coach's search. That one belongs in vgc-meta. |
| Import from screenshots | Team from in-game screenshots. | Bulk import (pastes, links). | The 12-12 idea #4 (ReplicaDex), already in TODO. |
| Share as picture | Draws the team as an image plus a link. | `share.ts` (links). | Small. |
| Speed/meta from daily data | Rankings refresh daily. | Monthly Smogon file. | Snapshot script (see API). |

What their evaluation said about the owner's six. These are their heuristics, not our numbers:
- Scores: Synergy 74, Offense 40, Defense 64, Speed 52.
- Speed parts: standard 84, vs opposing Tailwind 83, Trick Room 16.
- 28 of the top 30 threaten a KO in 3 hits or fewer.
- The worst threats: Mega Metagross (0/6 of our team KO it; best answer Heatran Earth Power, 66–79%), Mega Charizard Y,
  Mega Golisopod, LO Kingambit.
- Every check GOOD, except Archetype (WATCH: "reads as Hyper Offense; missing bulky members").

## Proposed order

1. **Speed panel + M-D usage snapshot.** Calc-free, so KI-8 does not block it, and it is what the owner stressed. It
   upgrades the existing Speed tiers instead of adding a second surface. Also gives Offense/Defense their meta data.
2. Offense / Defense overviews: type charts plus pressure, calc-free.
3. Team Evaluation checks and scores (heuristic). Threat calcs carry KI-8 marks the way the Meta calc does.
4. Settings, Optimize (extend the SP optimizer), Suggestions.
5. Box + Auto Build.
6. Tournament Test front end on vgc-meta team-screen; Solver as a coach position editor in vgc-meta.
