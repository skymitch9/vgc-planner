# Sending work back to the main project — leave docs/ out

> Audience: future Claude sessions and the owner. Status: TRACKED. Last verified: 2026-12-03 Phoenix for the merge-base line (branch `sync/upstream-2026-12` merges upstream through `f29911d`; once it lands on `main`, `git merge-base main upstream/main` = `f29911d`; before it, `44792e8` after PR #11); the rest 2026-10-11 ~17:50 Phoenix — `git remote -v` (`upstream` = phc4rdoso/vgc-planner), `gh repo view skymitch9/vgc-planner --json isFork,parent` (isFork true, parent phc4rdoso/vgc-planner), `gh repo set-default --view` (skymitch9/vgc-planner), `git fetch upstream` (upstream `main` = ffca430). NOT checked: the procedure below has never been run — no upstream PR has been opened; no cherry-pick tried.

**Owner rule (2026-10-10), verbatim:** "we can post the docs to our github but make a note that when we do the fork pr back to the main we leave a note to exclude docs in the commit."

| Where | docs/ allowed? |
|---|---|
| This repo, `origin` = https://github.com/skymitch9/vgc-planner (all branches, PRs within it) | Yes — docs/ is tracked and pushed here |
| A PR from this repo back to the main / upstream project | **No** — the PR must not add, change or delete anything under `docs/`, and the PR description must say so |

## How to open an upstream PR without docs/

⚠️ **Corrected 2026-10-10 18:2x.** The earlier version said `git rm -r --cached docs`; that would DELETE upstream's own `docs/ARCHITECTURE.md` and `docs/media/` in the PR. Never do that. The right shape:

1. Branch from upstream's default branch and cherry-pick only the code commits:
   ```bash
   git fetch upstream                      # upstream = https://github.com/phc4rdoso/vgc-planner.git
   git checkout -b upstream/<topic> upstream/main
   git cherry-pick <commit>...             # the commits listed per PR in docs/info/UPSTREAM-PLAN.md; none touch docs/
   git diff --stat upstream/main...HEAD -- docs   # MUST print nothing
   npm run check
   ```
2. Put this line in the PR description: *"docs/ is intentionally excluded from this PR; it lives only in skymitch9/vgc-planner."*
3. Never `git add -A` on an upstream branch; stage explicit paths.

## Repo shape — this repo IS a real GitHub fork (since 2026-10-10 18:55)

- `origin` = https://github.com/skymitch9/vgc-planner is a **GitHub fork of phc4rdoso/vgc-planner** (owner order: "Swap to real fork then delete clone repo"). The earlier standalone clone was renamed, replaced by the fork under the same name, and deleted. Verified: `fork=true parent=phc4rdoso/vgc-planner`, `main` = 4aa60bc on both sides before the delete; branches `feature/top-teams` and `feature/top-teams-data` pushed too.
- `upstream` = https://github.com/phc4rdoso/vgc-planner (identified 2026-10-10 18:2x; how: [UPSTREAM-PLAN.md](../info/UPSTREAM-PLAN.md)). Remote configured in this checkout.
- ⚠️ **Our `main` is NOT upstream's `main`.** Since planner PR #11 (2026-10-24) upstream is MERGED into our `main` up to `44792e8`, which is the new merge base (`git merge-base main upstream/main`; it was `7c75463` before). Our `main` still carries all our feature and docs commits on top, so upstream PR branches are still cut from `upstream/main`, never from our `main`. To take later upstream work, repeat the PR #11 shape: a worktree branch off `origin/main`, `git merge upstream/main`, resolve conflicts keeping both sides, check, one PR (DONE 2026-10-24 22:0x; again 2026-12-03 on `sync/upstream-2026-12` through `f29911d`: upstream's own `src/domain/dex.ts` (names from the calculator) collided with ours and lives at `src/domain/calc-dex.ts` in this fork; the team screen keeps BOTH editors, ours as "Builder" and upstream's card editor as "Cards").
- Because it is a real fork, an upstream PR is a branch pushed to `origin` and opened against `phc4rdoso/vgc-planner:main` (`gh pr create -R phc4rdoso/vgc-planner --head skymitch9:<branch>`). Opening one is outward-facing: **owner's go first**.
- ⚠️ **`gh` defaults to the PARENT on a fork.** `gh pr create` / `gh pr list` without a target can act on phc4rdoso's repo. `gh repo set-default skymitch9/vgc-planner` is set in this checkout; on any new clone set it again, and pass `-R skymitch9/vgc-planner` (or `--repo`) explicitly for PRs meant for our own repo.
- Lost in the swap, by design: the PR *pages* for the PRE-fork PR #1–#3 (Top builds, legal move targets, team feed; their commits and merge commits are intact in history). PR numbering in the fork restarted: today's #1–#4 are bulk import, saved team as opponent, move type colours, duplicate team.
