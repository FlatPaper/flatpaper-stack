---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. Use for /flatpaper-stack:arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong shape."
disable-model-invocation: true
---

# Arena

Open a task list (`TaskCreate`) with one entry per phase (Frame, Fan out, Cross-judge, Pick, Graft, Verify) before launching anything.

## Phase A: Frame

Every candidate gets the same prompt, so the prompt is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric, 3-6 concrete gradeable criteria for what success looks like on *this* task. It is the picker's tool in Phase D. Candidates only see the task.
3. Pick the runners. Unless the user names models, use the `arena runners` role from the resolved table per `../flatpaper-mode/references/spawning.md`. Run one runner per entry. A `parent` or `claude` entry is a `general-purpose` Agent subagent, and a `codex` entry runs as a Codex seat with `<plugin>/scripts/seat/seat-run.mjs` per spawning.md. A `gemini` entry runs as an Antigravity seat with the same runner. If an entry's provider isn't available, run that seat on the parent model and say so. Spawn more runners when the arena covers multiple design directions. Use the same model N times when the work is generation-bound rather than judgment-sensitive. Before you spawn, read `../flatpaper-mode/references/spawning.md` in full and follow it for each spawn's model and effort.
4. Give each candidate its own output location (a git worktree where possible, otherwise `/tmp/arena-<slug>/candidate-<n>/`), per the **separate-before-serializing-shared-state** principle skill (`../principle-separate-before-serializing-shared-state/SKILL.md`).

## Phase B: Fan out

Spawn all N subagents in one message, with `isolation: "worktree"` when the output lives in the repo (a Codex or Antigravity runner gets its candidate's worktree as `<cwd>` instead), each with the task, the path to the shared grounding, its own output path, and instructions to produce the artifact and a short rationale naming the alternatives it considered and what it rejected.

If a candidate produces no output, proceed with N-1 and note the dropout.

## Phase C: Cross-judge

After all Phase B candidates complete, spawn one judge subagent from the `arena cross-judge pool` role, from the resolved table per spawning.md, in list order. Take the first available entry from a family other than the parent's. If there is none, take the first available entry whose model differs from the parent and from every runner, and report it as a same-family judge. Effort does not count, so `claude/opus:max` and an Opus parent are the same model. A `parent` entry never judges. A `claude` judge is a `general-purpose` Agent subagent, and a `codex` judge uses `<plugin>/scripts/seat/seat-run.mjs` with `read-only`. A `gemini` judge is a read-only Antigravity seat on the same runner. Tell the judge to read and score only. If no entry qualifies, skip the judge, pick the base alone in Phase D, and say so. The judge sees the rubric and the candidates by path label, scores each criterion, and recommends a base with rationale. It runs in parallel with your reading in Phase D. Don't spawn it while candidates are still writing.

## Phase D: Pick a base

Read every candidate end to end before picking. Score each against the rubric criterion by criterion, not on holistic feel, and compare with the cross-judge when Phase C ran one. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding.

Pick the base a future maintainer can extend most easily without breaking invariants. When two feel tied, prefer the cleaner boundary or smaller API, per the Laziness Protocol (`../principle-laziness-protocol/SKILL.md`).

## Phase E: Graft

Walk each losing candidate once more for what is worth porting into the base, usually one or two things per candidate, not most of it. When the arena runs inside a playbook step that delegates implementation, a fresh delegate on that step's role folds the grafts into the base's worktree, briefed with the base and the graft list. Otherwise, you fold them in. Either way, fold each graft in by hand, per the **redesign-from-first-principles** principle skill (`../principle-redesign-from-first-principles/SKILL.md`), so the result stays coherent under one mental model. Don't paste mechanically.

If the candidates converge on one shape, that is strong agreement. Note it and ship the consensus shape. No graft is needed. If they wildly diverge, Phase A was under-specified. Reframe and re-run rather than averaging the divergence.

## Phase F: Verify

Verify the synthesized artifact like any other output, per the **prove-it-works** principle skill (`../principle-prove-it-works/SKILL.md`). If verification finds a problem the arena missed, either Phase A was wrong (re-frame and re-run) or a candidate caught it and you missed the graft (go back to Phase E). Don't paper over it.

## Outputs

One synthesized artifact, with a short synthesis note alongside naming the base and why, the cross-judge's verdict (labelled same-family when it was) or that Phase C skipped the judge, each graft with its source candidate, what was rejected and why, any convergence or dropouts, and the verification result.
