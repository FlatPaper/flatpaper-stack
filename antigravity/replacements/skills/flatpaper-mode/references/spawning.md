# Spawning subagents

Follow this for every subagent. A skill names a role, such as the `how explorer` role. This file says which model that role runs on.

## The call

Call `invoke_subagent` with one entry in `Subagents` for each subagent. Put independent subagents in one call, so they run at the same time.

| Field | Value |
|---|---|
| `Prompt` | The brief. Its first line is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the `flatpaper-mode` skill folder |
| `Role` | A distinct job title of 2 to 5 words, such as `Parser bug fixer` |
| `TypeName` | The agent type, from the next section |
| `Workspace` | `inherit` for one writer or any reader. `branch` gives the subagent its own Git worktree. Use it when two or more subagents write at the same time |
| `Model` | `flash` or `pro` from the role table. Leave it out for `inherit`, and when the tool does not offer the field or the value |

A subagent starts with no memory of this conversation and cannot ask the user anything. Give it file paths, not pasted files. It runs in the background and sends its result when it finishes, so continue with other work and do not poll.

Use `send_message` to steer a running subagent. Use `manage_subagents` to list or stop subagents. Subagents can nest only a few levels deep, so tell a subagent not to spawn its own unless its brief needs that.

## Stopping a subagent

Stopping a subagent deletes its `Workspace: branch` worktree and every uncommitted edit in it. Save the work before you stop or replace one. Save each subagent under a name of its own, `<topic>-<subagent>-saved`. `<subagent>` is a short name that no other subagent shares. If that branch or patch file already exists, choose another name and never overwrite it.

1. Send it a message to stop writing. If it does not answer, go on without the answer.
2. In its worktree, run `git status --short`. Commit the edits as one `wip:` commit. If the project's rules do not let you commit there, run `git add -N .` and write the output of `git diff --binary HEAD` to `<topic>-<subagent>-saved.patch`, in a folder outside every worktree.
3. From your own checkout, run `git branch <topic>-<subagent>-saved <sha>`, with the last commit of that worktree. Your branch keeps the commits after the worktree is gone.
4. Stop the subagent. Name the saved branch or patch file in the brief of its replacement.

A subagent that wrote nothing, or that used `Workspace: inherit`, needs only step 4.

## Agent types

| `TypeName` | Use it for |
|---|---|
| `flatpaper-agent` | Work inside a playbook step. Its brief also gives the absolute path of flatpaper-mode's `SKILL.md` and a `Role: <role>` line |
| `research` | Built in. Searching and tracing code, with no edits |
| `browser` | Built in. Driving a web page and taking screenshots |
| `self` | Built in. A copy of you, for panel members, investigators, and workers that need all your tools |
| `comment-sicko` | The reviewer that the **no-comments** skill uses |
| `thermo-nuclear-review-subagent`, `thermo-nuclear-code-quality-review-subagent` | The two reviewers that the **thermos** skill uses |

Tell a reviewer, judge, or explorer to change no files. If a type is missing, use `self` and say so.

## Model for each role

`inherit` is the model this chat runs on. `flash` is faster and uses less quota. `pro` is the strongest tier.

| Role | Model |
|---|---|
| `feature, refactoring` | inherit |
| `bug-fix` | inherit |
| `perf-issue` | inherit |
| `hillclimb` | inherit |
| `trivial edits` | flash |
| `judgment and prose` | inherit |
| `hardest tasks` | pro |
| `pr critical reviewer` | pro |
| `pr deep reviewer` | inherit |
| `pr triage reviewer` | flash |
| `thermos reviewers` | inherit |
| `comment sicko` | flash |
| `how explorer` | flash |
| `how explainer` | inherit |
| `history explorers` | flash |
| `trail reviewer` | inherit |
| `arena runners` | inherit, flash |
| `arena cross-judge pool` | pro |
| `swarm workers` | flash |
| `swarm hard workers` | inherit |
| `interrogate reviewers` | inherit, flash |

A role with a list runs one subagent for each entry.

A model that the user names in the chat wins. Next comes a line for that role in `~/.gemini/flatpaper-stack/models.md`, which the **setup-flatpaper-stack** skill writes. Read that file once before your first spawn, if it exists. A line there reads `<role>: <model>` with `inherit`, `flash`, or `pro`, or a comma-separated list for `arena runners` and `interrogate reviewers`. Ignore a line that has any other value, and say so.

If a spawn fails on quota or an unavailable model, tell the user which role failed. Do not switch to a stronger model on your own.

There is no thinking level for each subagent. For hard work, choose a stronger model and write a sharper brief.

## Independent review

A reviewer is always a fresh subagent that wrote none of the work under review. Prefer a model tier that did not write it. The `flash` and `pro` tiers are normally from one model family, so they can share blind spots. Report the review as `same-family review` and name the tier. A review by the agent that wrote the work never counts.
