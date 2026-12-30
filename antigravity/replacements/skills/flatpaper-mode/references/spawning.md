# Spawning subagents

Follow this for every subagent. A skill names a role, such as the `how explorer` role. The role table gives that role a value, and the value decides how it runs. Claude Code, Codex, and Antigravity read the same table, and it applies the same way whichever one is in charge. [Where main agents differ](#where-main-agents-differ) lists the exceptions.

## The role table

Before your first spawn, run this once from the repository.

```sh
node ~/.gemini/config/plugins/flatpaper-stack/scripts/resolve-models.mjs --outside-claude
```

It prints one `<role>: <value>` line for each role, then the lines it skipped and why. The layers are the plugin's `models.json`, your `~/.claude/flatpaper-stack/models.md`, and the repository's `.agents/models.md`. The most specific usable line wins. The **setup-flatpaper-stack** skill writes the last two. Never read the models files directly. Tell the user about a skipped line. If the script cannot run, use `parent` for every role and say so.

| Value | How it runs here |
|---|---|
| `parent:<effort>` | A subagent through `invoke_subagent`, on the model this chat runs on. A subagent takes no effort level, so for hard work write a sharper brief |
| `claude/<alias>:<effort>` | A Claude [seat](#seats) |
| `codex/<model>:<effort>` | A Codex seat. For `codex/matched`, pass `default` |
| `gemini/<model>:<effort>` | An Antigravity seat, through the runner's `agy` provider. Not `invoke_subagent`, although this chat may run on Gemini too |

A list runs one subagent or seat for each entry. `none` means no entries. A model that the user names in the chat wins over the table.

Where a skill says to start a subagent for a role whose value is not `parent`, start the seat instead. [Agent types](#agent-types) and the `invoke_subagent` fields apply only to `parent`. A seat cannot use `invoke_subagent` or `send_message`. A role that needs them, your MCP tools, or the `browser` subagent runs on `parent`, and you say so.

## The call

Call `invoke_subagent` with one entry in `Subagents` for each subagent. Put independent subagents in one call, so they run at the same time.

| Field | Value |
|---|---|
| `Prompt` | The brief. Its first line is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the `flatpaper-mode` skill folder |
| `Role` | A distinct job title of 2 to 5 words, such as `Parser bug fixer` |
| `TypeName` | The agent type, from the next section |
| `Workspace` | `inherit` for one writer or any reader. `branch` gives the subagent its own Git worktree. Use it when two or more subagents write at the same time |

Set no model field. A subagent runs on this chat's model.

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

## Seats

A seat is a run of a model's command-line tool, started with `run_command`. The runner prints the seat's final answer.

```sh
node ~/.gemini/config/plugins/flatpaper-stack/scripts/seat/seat-run.mjs <provider> <cwd> <model> <effort> <prompt-file> [read-only] [--agent <path>]
```

| Part | Value |
|---|---|
| `<provider>` | `claude`, `codex`, or `agy`. A `gemini/` value uses `agy` |
| `<cwd>` | Absolute path of the repository or worktree the seat works in |
| `<model>` | The part of the role value after the `/`, or `default` for the tool's own setting |
| `<effort>` | The part after the `:` |
| `<prompt-file>` | Absolute path of the brief. Write it outside the repository, one file for each seat |
| `read-only` | Pass it only for explorers, judges, and reviewers that only report. Without it the seat may write in `<cwd>`. `comment sicko` and `interrogate reviewers` are writers, so never pass it for them: `comment sicko` edits files in place, and `interrogate reviewers` write repros in their own worktree |
| `--agent` | Where the work calls for an agent type, such as `comment-sicko`, the absolute path of that file in the plugin's `agents` folder. Panel members and workers take none |

The brief's first line is `Read <path>/worker.md before anything else.`, as for a subagent. A seat knows nothing about this conversation, so the brief holds the goal, the task, and the file paths.

- **Approval.** Antigravity may ask the user to approve each launch. That is one approval for each seat.
- **Waiting.** Run the command and wait for it. Never detach it with `&`, `nohup`, or `setsid`, because the seat is then killed or its answer is lost.
- **Parallel seats.** Start one `run_command` for each seat with a short `WaitMsBeforeAsync`, so each becomes a background task. Read each task's result when it finishes.
- **Writers.** Give each writing seat its own Git worktree as `<cwd>` when another writer runs at the same time. A writing seat may be unable to commit, so review its diff and commit it yourself.
- **Read-only.** A Codex read-only seat is sandboxed. A Claude read-only seat is held by Claude's own permission rules (`--permission-mode plan`), not by a filesystem sandbox. On Linux, a Claude seat that may write runs inside bubblewrap and needs `bwrap` on `PATH`. An Antigravity seat runs inside bubblewrap, which needs Linux.
- **Claude wall.** A Claude seat that may write sees an empty `/tmp`, so keep the files its brief names in `<cwd>`, in the brief's own folder, or outside `/tmp`. It leaves its changes uncommitted.
- **Claude sign-in.** The walled seat never holds a refresh token. It gets your claude.ai access token and cannot renew it, so a seat that outlives the token fails. It exits 1 at the start if `ANTHROPIC_PROFILE` names a Claude Console profile, and the error says what to do. Without that variable, a seat that gets no claude.ai token from an expired login or beside a Console profile still starts, and the runner prints a hint that says what to do.
- **Tests.** A read-only seat may be unable to run tests that write files. For that, use a write seat in a throwaway detached worktree.
- **Network.** A Codex seat has no network by default, so do not give one a task that needs `gh`. On macOS, a Claude seat that may write can be blocked too.

### Answers, logs, and exit codes

The answer is the command's standard output. For `brief.md`, the runner also writes `brief.seat.log` beside it, with the tool's progress and errors. A Codex seat writes `brief.answer.md` too. With `--agent`, that name includes the agent's name.

| Exit code | Meaning |
|---|---|
| 0 | The answer is complete |
| 2 | Bad arguments, or an outdated command-line tool rejected one |
| 3 | The seat answered nothing twice |
| Any other | The tool failed. Read the end of the `.seat.log` |

{{source:## When a seat cannot start}}

{{source:## Where main agents differ}}

{{source:## Cross-family reviewer}}
