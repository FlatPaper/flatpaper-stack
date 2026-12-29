# Run flatpaper-stack in Codex

Use this mapping when a shared skill names a Claude Code tool. On Codex, follow project instructions in `AGENTS.md` and apply the model routing below before dispatching a subagent.

## Tools

| Claude Code action | Codex action |
|---|---|
| Invoke a skill with `Skill` or `/flatpaper-stack:<name>` | Use Codex's native skill loading. Type `$<name>` to find the skill in the picker, name it as `$flatpaper-stack:<name>`, or let Codex select it by description. If native loading cannot find a skill or principle, read its bundled `SKILL.md` by path and follow it. |
| Dispatch an `Agent` or `Task` | Use `spawn_agent`. To run agents in parallel, send independent `spawn_agent` calls in the same turn. |
| Wait for or stop an agent | Use `wait_agent` to wait. Use `close_agent` or `interrupt_agent` to stop, depending on the exposed tools. |
| Send a running agent a message with `SendMessage` | Use `send_input`. |
| `TaskCreate`, `TaskUpdate`, and `TaskList`, including `ToolSearch` for those tools | Use `update_plan` to create the plan and update its statuses. Refer to that plan when a skill asks for the task list. |
| Ask the user with `AskUserQuestion` | Ask in plain text. |
| Set `subagent_type: flatpaper-stack:<name>` | Tell the `spawn_agent` delegate to read `<plugin>/skills/flatpaper-mode/codex-agents/<name>.md` before starting work. Keep the kickoff line that tells the delegate to read `worker.md` first. |
| Set `isolation: worktree` | Use `git worktree add -b <branch> <path> <base>` yourself. Give the delegate the worktree's absolute path for its commands and edits. |

`<plugin>` is the directory that contains `skills/` and `scripts/`. Skip Claude Code steps that check whether the `Skill` tool was called.

## Model routing

Use the resolved role table printed by `SessionStart`. If the hook is off, run `node <plugin>/scripts/resolve-models.mjs` from the project. Keep the existing user model file at `~/.claude/flatpaper-stack/models.md` and repo overrides at `.agents/models.md` when you run setup from Codex. Check the `claude` CLI for supported aliases and skip any alias you cannot confirm.

| Resolved value | Dispatch in a Codex session |
|---|---|
| `codex/<model>` | Use `spawn_agent`. Set `model` to the configured model and `reasoning_effort` to the role's effort if the tool exposes those fields. Check each field separately. If a field is missing, say which setting you could not pass. For `codex/default` or `codex/matched`, leave `model` unset to inherit the session's Codex model. |
| `parent` | Use `spawn_agent` with `model` unset so the delegate inherits the session's Codex model. Apply the role's `reasoning_effort` if the tool exposes it. |
| `claude/<alias>` | Run `node <plugin>/scripts/seat/seat-run.mjs claude <cwd> <alias> <effort> <brief> [read-only] [--agent <path>]`. Pass the role's effort. `<brief>` is a path to the kickoff file. |

For roles that require read-only access, such as Explore and `how explorer`, use the bundled runner. `spawn_agent` has no read-only option. For a Codex seat, run `node <plugin>/scripts/seat/seat-run.mjs codex <cwd> <model> <effort> <brief> read-only [--agent <path>]`. Pass `default` for a `parent` seat if the session model is unknown. Pass `read-only` to the Claude provider for a read-only Claude role.

Apply the [cross-family reviewer rule](spawning.md#cross-family-reviewer) with `parent` counted as Codex. Choose a configured, available Claude reviewer for Codex-authored work when the rule selects that reviewer. Keep the PR reviewer roles' separate model selection rules.

## Claude Code only

`/loop`, `Monitor`, and wake-ups require Claude Code. Stay in the turn to wait for agents. The compaction guard and the `PreToolUse` guards also remain Claude Code only. On Codex, follow the skill's rules without those guards.

Claude Code transcripts are required for `recall`, transcript-based eval steps, and transcript checks in `worktree-audit`. Report those steps as unavailable in a Codex session.
