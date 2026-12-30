---
name: swarm
description: "Fan out N parallel workers, drain them, and return one report. Use for /flatpaper-stack:swarm, 'swarm this', or parallel coverage, races, gauntlets, and exploration."
disable-model-invocation: true
---

# Swarm

## Start

Open a task list (`TaskCreate`) with one entry per phase before launching anything.

1. Frame
2. Fan out
3. Aggregate
4. Report

## Phase A: Frame

1. State the done predicate and the artifact or report the swarm must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Give each worker a model by its piece. Easy pieces (searching, checking, running a command and reporting) use the `swarm workers` role. Pieces that need judgment (fixing, designing, a race between approaches) use the `swarm hard workers` role. Take each from the resolved table per `../flatpaper-mode/references/spawning.md`, unless the user names a model (`sonnet`, `opus`, `haiku`, `fable`, or a Codex model). For a model race, name each arm's model up front. Run a Codex arm with `<plugin>/scripts/seat/seat-run.mjs` per spawning.md. Before you spawn, read `../flatpaper-mode/references/spawning.md` in full and follow it for each spawn's model and effort.
4. Give each worker its own writable output when it writes. When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: Fan out

Spawn all N workers in one message. A Claude worker is an Agent subagent with `subagent_type: general-purpose` and the step 3 model. Run a Codex worker with `<plugin>/scripts/seat/seat-run.mjs` per spawning.md. A Claude worker that edits files also gets `isolation: "worktree"`, and a Codex worker that edits files gets a worktree of its own as `<cwd>`, so each writes in its own checkout. A Gemini worker runs as an Antigravity seat on the same runner, with its own worktree when it edits files.

When a worker must start from a branch other than the current one, its brief names the branch and tells it to run `git switch --detach <branch>` first.

Every brief stands alone. Include the goal, scope, exact slice or race arm, how to verify, and what to report. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first.

If a worker drops out, treat it as a missing result. In a race, proceed with N-1 and note it. For coverage, respawn it once as Phase C says.

## Phase C: Aggregate

Read the terminal results. Drop a result that does not record the SHAs and method its brief names, and respawn that worker once. Respawn a worker that dropped out once too. After a second miss, record a gap. A gap does not count as a pass. For coverage, every required slice needs a result, so the swarm reports `PASS` only when every slice passed. For a race, apply the selection rule declared up front. Use first pass, rank all, or best-of. Do not paste raw worker dumps.

## Phase D: Report

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.
