# Spawning subagents

Follow this for every subagent. A skill names a role, such as the `how explorer` role. This file says which model that role runs on. A role on `inherit`, `flash`, or `pro` runs as a subagent. A role on a `claude/` or `codex/` value runs as a [seat](#seats).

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

Tell an explorer, a judge, or a reviewer that only reports to change no files. If a type is missing, use `self` and say so.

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

A role with a list runs one subagent or seat for each entry.

A model that the user names in the chat wins. Next comes a line for that role in `~/.gemini/flatpaper-stack/models.md`, which the **setup-flatpaper-stack** skill writes. Read that file once before your first spawn, if it exists. A line there reads `<role>: <value>`, or a comma-separated list for `arena runners` and `interrogate reviewers`. A value is one of these.

- `inherit`, `flash`, or `pro`: a subagent through `invoke_subagent`. This is how every Gemini role runs. Do not start an `agy` seat for one.
- `claude/<alias>:<effort>`: a Claude seat, such as `claude/sonnet:high`.
- `codex/<model>:<effort>`: a Codex seat. The models depend on the user's account.

The effort is `low`, `medium`, `high`, `xhigh`, or `max`, and `medium` when the line has none. Ignore a line that has any other value, and say so.

If a subagent fails on quota or an unavailable model, tell the user which role failed. Do not switch to a stronger model on your own.

A subagent has no thinking level of its own. For hard work, choose a stronger model and write a sharper brief.

## Seats

A seat is a run of another company's command-line tool, started with `run_command`. The runner prints the seat's final answer.

```sh
node ~/.gemini/config/plugins/flatpaper-stack/scripts/seat/seat-run.mjs <provider> <cwd> <model> <effort> <prompt-file> [read-only] [--agent <path>]
```

| Part | Value |
|---|---|
| `<provider>` | `claude` or `codex`, the part of the role value before the `/` |
| `<cwd>` | Absolute path of the repository or worktree the seat works in |
| `<model>` | The part after the `/`, or `default` for the tool's own setting |
| `<effort>` | The part after the `:` |
| `<prompt-file>` | Absolute path of the brief. Write it outside the repository, one file for each seat |
| `read-only` | Pass it only for explorers, judges, and reviewers that only report. Without it the seat may write in `<cwd>`. `comment sicko` and `interrogate reviewers` are writers, so never pass it for them: `comment sicko` edits files in place, and `interrogate reviewers` write repros in their own worktree |
| `--agent` | Where the work calls for an agent type, such as `comment-sicko`, the absolute path of that file in the plugin's `agents` folder. Panel members and workers take none |

The brief's first line is `Read <path>/worker.md before anything else.`, as for a subagent. A seat knows nothing about this conversation, so the brief holds the goal, the task, and the file paths.

- **Approval.** Antigravity may ask the user to approve each launch. That is one approval for each seat.
- **Waiting.** Run the command and wait for it. Never detach it with `&`, `nohup`, or `setsid`, because the seat is then killed or its answer is lost.
- **Parallel seats.** Start one `run_command` for each seat with a short `WaitMsBeforeAsync`, so each becomes a background task. Read each task's result when it finishes.
- **Writers.** Give each writing seat its own Git worktree as `<cwd>` when another writer runs at the same time. A writing seat may be unable to commit, so review its diff and commit it yourself.
- **Read-only.** A Codex read-only seat is sandboxed. A Claude read-only seat is held by Claude's own permission rules (`--permission-mode plan`), not by a filesystem sandbox.
- **Tests.** A read-only seat may be unable to run tests that write files. For that, use a write seat in a throwaway detached worktree.
- **Haiku.** A read-only Claude seat on `haiku` runs on Sonnet, because `--permission-mode plan` swaps the model. Do not offer `haiku` for a read-only role.
- **Network.** A Codex seat has no network by default, so do not give one a task that needs `gh`. A Claude seat that may write can be blocked too.
- **Limits.** A seat cannot use `invoke_subagent` or `send_message`. A role that needs them, or the `browser` subagent, runs as a subagent on the default in the table.
- **Claude writers on Linux.** A Claude seat that may write needs `bwrap` and `socat` on `PATH`, and it exits 1 without them. Read-only Claude seats do not need them.

### Answers, logs, and exit codes

The answer is the command's standard output. For `brief.md`, the runner also writes `brief.seat.log` beside it, with the tool's progress and errors. A Codex seat writes `brief.answer.md` too. With `--agent`, that name includes the agent's name.

| Exit code | Meaning |
|---|---|
| 0 | The answer is complete |
| 2 | Bad arguments, or an outdated command-line tool rejected one |
| 3 | The seat answered nothing twice |
| Any other | The tool failed. Read the end of the `.seat.log` |

If the tool is not installed, is not signed in, refuses the model or effort, or cannot start its sandbox, run the role on its default in the table and tell the user which role fell back and why. A seat that failed for another reason did not do its work, so say that and do not count it.

## Independent review

A reviewer is always a fresh subagent or seat that wrote none of the work under review. When the settings name a reviewer from a model family that wrote none of it, prefer that one. In a list, take the first such entry for a role that needs one reviewer. Otherwise prefer a model tier that did not write the work. `inherit` is in the family of the model this chat runs on, and `flash` and `pro` are Gemini. A reviewer from the author's family can share its blind spots, so report that as `same-family review` and name the model. A review by the agent that wrote the work never counts.
