---
name: git-workflow
description: How to branch, commit, merge, tag, push and clean up in Contour's repo - master, the plan branches, one folder for all work, and the cleanup after a merge. Use before any git commit, branch, worktree, merge, tag, push or cleanup, and when asked about git practice or tidying branches.
---

# Git workflow

The record of the work is git and the plan, so both must stay clean. Merging, pushing and deploying happen only on Al-khair's own word.

## The shape

| Branch | What it is | How it moves |
|---|---|---|
| `master` | What is live, or about to be | Only by fast-forward, after a merge check says Ready |
| `plan-vNN` | One per plan, made from `master` | Takes the tracks as merge commits |
| `plan-vNN-trackN` | One per track, when a plan is built in tracks | Small commits by that track only |
| A short job outside a plan | Named for what it does, like `home-bento` | Same rules as a plan |
| `backup/<what>` | A safety copy before something risky, like `backup/master-before-clean` | Kept until Al-khair says |

- **Tags** mark a hand-off between tracks, like `v15-api` (the API contract is ready).

## One folder

Al-khair's decision of 2 Jan 2027. Before it, each track made its own folder, and 49 had piled up in Documents.

- **On the laptop, all work happens in `Documents\contour`, on a branch:** `git switch -c plan-v41 master`. No `git worktree add`, no `git clone`, no copied folder. This wins over any older plan that says to work in `../contour-vNN`.
- **Before you switch branches:**
  1. Commit your own work. Leave Al-khair's unsaved files alone. If git won't switch because of them, stop and ask.
  2. Check that no other session works in this folder (`ListAgents`), and that the app isn't running from it (ports 8000 and 5173). A switch changes the files under both. If one is there, ask first.
  3. After the switch, run `npm ci` in `engine/frontend/` if `package-lock.json` changed, and `uv sync` in `engine/backend/` if `uv.lock` changed.
- **Two sessions at once:** the second one goes to a cloud session. If it must be on the laptop, ask Al-khair first. Then make one worktree (a branch opened in its own folder) inside this folder: `git worktree add .claude/worktrees/v41-t2 -b plan-v41-track2 plan-v41`. It needs `npm ci`, and a copy of `projects/leads/research/COMPANIES.xlsx` (kept off GitHub). Remove it at the merge.
- **A cloud session** may use a worktree for each lane, because its computer goes away at the end. Its branches stay on GitHub, so delete them after the merge.
- **A branch with a migration** uses its own local database, like `leadfinder_v41`. Set `POSTGRES_DB` to it in that terminal before you start the app. Starting the app applies the migration, and `master` can't start on a database that is ahead of it.
- **Between jobs,** the folder is on `master`.

## Commits

1. **Check the branch:** `git branch --show-current`.
2. **Look before you stage:** `git status`, then stage files by name. No `git add -A` or `git add .`.
3. **Never stage:** `engine/.env` or any key, `COMPANIES.xlsx`, `plan/shots/` (screenshots can show a real client), or `plan/PLAN-V1.md` (Al-khair's own edit).
4. **Small commits,** one idea each.
5. **The message** says what changed, in plain words, with the plan step:
   - code: `PLAN-V15 T1-6: safe deploys and limits`
   - a plan tick: `Plan: PLAN-V15 T1-8 done, Track 1 ready to merge`
   - outside a plan: `Website: a failed preload never reloads the page`
   - End it with the attribution lines your session gives.
6. **The pre-commit hook** runs Ruff, mypy and the fast tests. Never skip it with `--no-verify`. If it fails, fix the cause and commit again.
7. **Generated files** (`engine/frontend/openapi.json` and `src/api/schema.d.ts`): run `uv run engine openapi`, then `npm run types`. Never edit them by hand, even in a merge conflict.

## Merging

Only on Al-khair's word (the go signal `merge vNN`), and only after the `merge-check` skill says Ready.

1. Work on `plan-vNN`.
2. Merge each track in the plan's order, as a merge commit: `git merge --no-ff plan-vNN-track1 -m "Merge plan-vNN-track1 into plan-vNN: <what it brings>"`.
3. Fix the joins the plan lists: one migration chain, both sides of the route lists, and the generated files made again.
4. Run all the checks again on the joined branch.
5. Move `master`: `git switch master`, then `git merge --ff-only plan-vNN`. If it won't fast-forward, stop and ask. Never a merge commit or a reset on `master`.

## Pushing and deploying

Only on Al-khair's word (the go signal `deploy vNN`).

- `git push origin master`. Never force-push `master`, and never rewrite history that has been pushed.
- **Since 1 Dec 2026 a push to `master` deploys the live app** (PLAN-V30's Log), and since 30 Dec 2026 the demo site too (PLAN-V39's Log), although `.do/app.yaml` still says `deploy_on_push: false`. So `merge vNN` moves `master` at the laptop without pushing, and the push is `deploy vNN`.

## Cleaning up

A merge isn't finished until this is done. Do it once the deploy is checked live. It needs no new word from Al-khair for a branch that is fully in `master` (2 Jan 2027).

1. **Check it's all in `master`:** `git branch --merged master`, and for GitHub `git branch -r --merged origin/master`.
2. **Remove its folder,** if it had one: `git worktree remove .claude/worktrees/<name>`, then `git worktree prune`. Git refuses if there is unsaved work: then stop and ask. It deletes ignored files (screenshots, `engine/.env`) with no warning, so move those first.
3. **Delete it here,** from `master`: `git branch -d plan-vNN`. The small d refuses unmerged work.
4. **Delete it on GitHub:** `git push origin --delete plan-vNN`, and the cloud session's own `claude/...` branch.

**Ask first** for a branch that isn't in `master` (`git branch -D`), a `backup/` branch or a tag.

**From before 2 Jan 2027:** the old branches and screenshots are in `backup/` in the main folder, on this laptop only. To get a branch back: `git fetch backup/branches.bundle refs/heads/<name>:refs/heads/<name>`.

## When something goes wrong

- **Back up first:** `git branch backup/<what>-<date>`.
- **Undo a pushed commit** with `git revert`, never by rewriting history.
- **`git reset --hard`** only on a branch that was never pushed, after a backup, on Al-khair's word.
- **A conflict you don't understand:** stop, show both sides, and ask.
