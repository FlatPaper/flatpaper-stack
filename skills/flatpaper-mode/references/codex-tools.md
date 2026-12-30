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
| Set `subagent_type: flatpaper-stack:<name>` | Tell the `spawn_agent` delegate to read `<plugin>/skills/flatpaper-mode/codex-agents/<name>.md` before starting work. Keep the kickoff line that tells the delegate to read `worker.md` first. In those files, `${CLAUDE_PLUGIN_ROOT}` means `<plugin>`. Native Codex helpers receive that variable as literal text. Pass the resolved plugin root path in the brief. |
| Set `isolation: worktree` | Use `git worktree add -b <branch> <path> <base>` yourself. Give the delegate the worktree's absolute path for its commands and edits. |

`<plugin>` is the directory that contains `skills/` and `scripts/`. Skip Claude Code steps that check whether the `Skill` tool was called.

## Model routing

Use the resolved role table printed by `SessionStart`. If the hook is off, run `node <plugin>/scripts/resolve-models.mjs --outside-claude` from the project. The table is the same one Claude Code reads. `claude/*` entries require `claude` on `PATH`. Without it, or when a repo's `providers:` line leaves out `claude`, bundled `claude/*` entries become `parent` at the same effort. Keep the existing user model file at `~/.claude/flatpaper-stack/models.md` and repo overrides at `.agents/models.md` when you run setup from Codex. Check the `claude` CLI for supported aliases and skip any alias you cannot confirm.

This table replaces each skill's provider dispatch instructions, including those in `arena` and `swarm`.

| Resolved value | Dispatch in a Codex session |
|---|---|
| `codex/<model>` | Use `spawn_agent`. Set `model` to the configured model and `reasoning_effort` to the role's effort if the tool exposes those fields. Check each field separately. If a field is missing, say which setting you could not pass. For `codex/default` or `codex/matched`, leave `model` unset to inherit the session's Codex model. |
| `parent` | Use `spawn_agent` with `model` unset so the delegate inherits the session's Codex model. Apply the role's `reasoning_effort` if the tool exposes it. |
| `claude/<alias>` | Use the bundled [Claude seat](spawning.md#claude-seats-outside-claude-code). |
| `gemini/<model>` | Use the bundled [Antigravity seat](spawning.md#antigravity-seats). |

If a seat or a `spawn_agent` call cannot start, follow [When a seat cannot start](spawning.md#when-a-seat-cannot-start).

For roles that require read-only access, such as Explore and `how explorer`, follow [Run a seat](spawning.md#run-a-seat) with `read-only`. `spawn_agent` has no read-only option. Use the `codex` provider for `codex/*` and `parent`, and the `agy` provider for `gemini/*`. For `parent` and `codex/matched`, pass the session model when known and `default` otherwise. For `codex/default`, pass `default`.

Apply the [cross-family reviewer rule](spawning.md#cross-family-reviewer) with `parent` counted as Codex. Choose a configured, available Claude reviewer for Codex-authored work when the rule selects that reviewer. Keep the PR reviewer roles' separate model selection rules.

## Run seats from Codex

From a sandboxed Codex session, run `seat-run.mjs` with escalated sandbox permissions. Codex prompts for approval. You can also launch seats from a full-access session. The outer sandbox can prevent the child from starting its own sandbox or reaching its API, such as `api.anthropic.com`. The seat still uses the child provider's configured permissions.

Run one shell command per seat. Set a timeout long enough for each seat to finish. For parallel seats, use concurrent tool calls if the session supports them. You can also start each command with `&`, redirect stdout and stderr to a separate file per seat, and wait for the jobs. Use a separate brief for each seat. Read each seat's output after it finishes.

## Helper check and PR check

Review and trust the plugin's `PreToolUse` hooks in `/hooks`. While flatpaper-mode is active, the helper check guards shell commands, text sent with `write_stdin`, `apply_patch`, and `spawn_agent` calls in the main session. Include `Role: <role>` or `Model override: <reason>` in the spawn `message`. The helper check compares `model` and `reasoning_effort` with the resolved role line. Native subagents and bundled runner children are exempt. If a guard never fires, check `/hooks` for untrusted flatpaper-stack hooks.

The PR check accepts native skill loads and completed shell reads of installed `SKILL.md` files in the current Codex rollout. The checks recognize the installed plugin cache and the plugin root shown by `SessionStart`. Reading a source checkout does not activate flatpaper-mode. Run `$flatpaper-stack:deslop`, `$flatpaper-stack:no-comments`, `$flatpaper-stack:technical-writing`, and `$flatpaper-stack:unslop` before `gh pr create` or `gh pr new`. A passing mention of a skill name does not count.

The shell check inspects the command text. It cannot follow code passed to interpreters such as `python -c` or `node -e`. For `write_stdin`, it checks each call independently and cannot reconstruct the shell state or combine fragments across calls. Follow the delegation rules for these operations.

## Claude Code only

`/loop`, `Monitor`, wake-ups, and the compaction guard require Claude Code. Stay in the turn to wait for agents.

Claude Code transcripts are required for `recall`, transcript-based eval steps, and transcript checks in `worktree-audit`. Report those steps as unavailable in a Codex session.
