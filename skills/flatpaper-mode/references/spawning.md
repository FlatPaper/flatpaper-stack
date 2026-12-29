# Spawning subagents

Follow this for every subagent spawn. A skill names a role, such as the `how explorer` role. In a Codex main session, see [Codex model routing](codex-tools.md#model-routing) for dispatch and manual model resolution.

## Model

The SessionStart hook puts the resolved model table in context. Use its role lines for every subagent spawn. If the table is missing because `models.md` sets `session hook: off` or the hook failed, run `node <plugin>/scripts/resolve-models.mjs` in Claude Code. Never read the models files directly. The layers are bundled `models.json`, user `~/.claude/flatpaper-stack/models.md`, and repo `.agents/models.md`, with the most specific usable line winning. If any entry is unusable, the whole line falls through to the next layer, so panel sizes stay intact.

If the resolver cannot run, use `parent` for every role and say so.

A value is `<provider>/<model>:<effort>`, a list of them, or `parent:<effort>`. `none` means no entries. A default written without an effort means `medium`.

- `parent`: leave `model` unset, so the subagent runs on the parent model.
- `claude/<alias>`: set the Agent `model` to the alias in Claude Code. In other main sessions, use a [Claude seat](#claude-seats-outside-claude-code).
- `codex/<model>`: use a [Codex seat](#codex-seats) from Claude Code.
- `gemini/<name>`: the Gemini agent or MCP tool that the name refers to.
- A list runs one subagent per entry, so its length sets the fan-out.

If a value's provider is missing or the spawn rejects it, use the role's default and say so. If the default's provider is missing too, use `parent` and say so, unless the skill says to skip the seat. A role that needs something only a Claude subagent has, such as MCP tools, messages through `SendMessage` while it runs, or its own wake-ups through `/loop` or `Monitor`, treats a `codex` or `gemini` value as missing.

## Cross-family reviewer

A role that checks other agents' work lists its reviewers in order of preference. The author is every model family that wrote any of the work under review. `parent` belongs to the main session's family. The `claude/*`, `codex/*`, and `gemini/*` entries belong to their named families.

1. Take the first available entry from a family that is not an author.
2. If there is none, take the first available entry from an author family, preferring a model that did not write the work. With no such entry in the list, use `parent`. Report it as a same-family review and name the model.
3. The reviewer is always a fresh subagent. A review by the agent that wrote the work never counts.

The `pr critical reviewer`, `pr deep reviewer`, and `pr triage reviewer` roles list models in order of preference and skip the family rule. Steps 1 and 2 do not apply to them. Take the first entry whose model wrote none of the work under review. If every entry's model wrote some of it, take the first entry and report a same-model review that names the model. Step 3 still applies, so each review uses a fresh subagent and never the author. Other reviewer roles keep the cross-family rule.

A model the user names (`sonnet`, `opus`, `haiku`, `fable`, or a Codex model) wins over all of this.

## Bundled seats

### Codex seats

Use an authenticated Codex CLI on `PATH`. The resolver treats `codex/*` entries as unusable when the Codex CLI is missing.

Pass the model name after `codex/` to the runner. For `codex/default`, pass `default` to use the CLI's configured model. For `codex/matched` from Claude Code, use the model at the parent's tier.

| Parent tier | Codex model |
|---|---|
| Fable | `gpt-6-astra` |
| Opus | `gpt-6.1-sol` |
| Sonnet | `gpt-6.1-terra` |
| Haiku | `gpt-6-luna` |

If the matched model is unavailable, pass `default`. If the log reports an unsupported reasoning effort, rerun at the highest effort the CLI accepts for that model and report the change.

### Run a seat

Here `<plugin>` is flatpaper-stack's absolute plugin path. The available providers are `codex` and `claude`.

```sh
node "<plugin>/scripts/seat/seat-run.mjs" <provider> <cwd> <model|default> <effort> <prompt-file> [read-only] [--agent <path>]
```

- Start every seat brief with `Read <path>/worker.md before anything else.`, just like an Agent kickoff. Here `<path>` is the absolute path to flatpaper-stack's `skills/flatpaper-mode` folder. The runner adds no preamble.
- Pass `read-only` for every seat whose Claude spawn would use `subagent_type: Explore`. Omit it to allow workspace writes. Give concurrent writers separate worktrees as their `<cwd>`.
- When the Claude spawn would use `subagent_type: "flatpaper-stack:<name>"`, pass `--agent <plugin>/skills/flatpaper-mode/codex-agents/<name>.md`.
- Panel reviewers, judges, and workers whose skill sets its own agent type pass no `--agent`. These exceptions include `arena`, `interrogate`, `architect`, `swarm`, and `reflect`.

The runner resolves brief and agent paths against the caller's directory. You can pass `read-only` and `--agent <path>` in either order. With `--agent`, the runner strips YAML frontmatter and expands `${CLAUDE_PLUGIN_ROOT}` in the agent body using the nearest ancestor containing `.claude-plugin/plugin.json`. The agent body and the verbatim brief are separated by a line containing `---`.

For `brief.md`, the runner writes `brief.prompt.md`. The Codex provider also writes `brief.answer.md`. With `--agent reviewer.md`, both names include `.reviewer` before `.prompt.md` or `.answer.md`. Use a separate brief path for each concurrent seat.

Use background Bash for Codex seats launched from Claude Code. Start one Bash command per seat with `run_in_background: true` and the description `Codex: <task>`. End your turn and read the background command's output file when the completion notification arrives. When more than one seat has finished, read all their output files in one Bash call. Call `TaskStop` on the background command to stop the seat.

Bundled seats have no Claude Agent options, subagent MCP tools, `SendMessage`, or Claude wake-ups. Use an Agent call when the task requires those capabilities.

### Logs and exit codes

The runner prints only the final answer on stdout. It prints `seat progress log: <path>` on stderr. For `brief.md`, it appends the child's raw stdout and stderr to `brief.seat.log`, including with `--agent`. Each run adds these markers.

```text
[seat] start provider=<id> model=<model> effort=<effort> mode=<read-only|write>
[seat] end status=<completed|failed> exit=<code>
```

An unknown provider or invalid runner arguments exit 2. The runner passes through a nonzero child exit code unless Claude reports an error envelope. Codex also exits 2 for argument errors, which can happen when an outdated Codex CLI rejects a flag.

On a non-zero exit, read the end of the seat log for the cause.

If the child exits 0 with an empty answer, the runner logs `[seat] empty answer; retrying once` and runs it again. For Claude, only a parsed result with `is_error: false` and a blank `result` counts as an empty answer. If the retry also exits 0 with an empty answer, the runner exits 3 and adds `reason=empty-answer` to the end marker. Treat exit 3 as a failed spawn and use the caller's fallback.

### Codex sandbox

The runner selects `workspace-write` by default and `read-only` when requested. On macOS, the read-only sandbox refuses Git and temporary file writes. If a reviewer needs those operations, use write mode with a throwaway detached worktree at the reviewed head as `<cwd>`.

Workspace writes still block network and localhost access unless `~/.codex/config.toml` sets `network_access = true` under `[sandbox_workspace_write]`. Claude Code's sandbox can also restrict outbound hosts. If network checks are blocked, use a Claude reviewer. If the user required Codex, report the blocked checks and leave the review pending. In Claude Code, use an Agent call for browser checks. Never run a Codex seat with full access.

### Claude seats outside Claude Code

Use an authenticated Claude CLI on `PATH`. When the main session runs outside Claude Code and a role uses `claude/*`, run the bundled Claude provider with the role's alias and effort.

```sh
node "<plugin>/scripts/seat/seat-run.mjs" claude <cwd> <alias> <effort> <prompt-file> [read-only] [--agent <path>]
```

Pass `default` to use the CLI's configured model.

The runner starts `claude -p --output-format json` in `<cwd>` and sends the combined prompt on stdin. It returns the JSON `result` as the answer on success. An envelope with `is_error: true` exits 1 and prints its `subtype` and `result` to stderr when present. A zero exit with an invalid envelope also exits 1. The seat log retains the raw JSON.

Read-only seats use `--permission-mode plan` and `--disallowed-tools Edit,Write,NotebookEdit`. The deny list takes precedence over allow rules for those tools. Plan mode applies Claude tool permissions. Use a separate sandbox if you need filesystem isolation for read-only seats.

Write seats pre-approve `Bash`, `Read`, `Grep`, and `Glob`. `--permission-mode acceptEdits` approves file edits within the working directories. The runner sets [`permissions.blockWritesOutsideWorkingDirectories`](https://code.claude.com/docs/en/settings-reference#permissions-blockwritesoutsideworkingdirectories) to `true` to block built-in file tools from writing elsewhere, with exceptions for some Claude Code files. The setting requires Claude Code v2.1.314 or later.

For write seats, the runner also enables Claude's [Bash sandbox](https://code.claude.com/docs/en/sandboxing) with `--settings`. The sandbox limits Bash writes and network access according to Claude's sandbox settings. It refuses to fall back to unsandboxed Bash when the sandbox is unavailable or blocks a command. Existing sandbox exceptions and managed settings still apply.

Both modes deny calls that would prompt with `--permission-prompts none` and disable session persistence with `--no-session-persistence`.

The runner disables the delegation guard and PR gate in each Codex or Claude child by setting `FLATPAPER_DELEGATION_GUARD=off` and `FLATPAPER_PR_GATE=off`. The parent keeps its settings.

## Shell limits in the main session

Use literal paths for write targets and directory changes. Use the session scratchpad, the temp directory, or `.agent/` for briefs and continuity. A repository folder named `scratchpad/` follows the product-file rules. Delegate `git apply` when it writes files. The hook allows read-only checks such as `git apply --check` and `git apply --stat`.

### Shell check limits

The delegation guard checks shell command text for accidental edits by a cooperative agent. It is not a sandbox. It does not follow these forms reliably.

- Code passed to interpreters such as `python -c` or `node -e`, and commands passed to `eval`.
- Shell reassignment of `HOME`, `TMPDIR`, or `PWD`.
- Conditional or piped `cd`.
- Brace and glob expansion in targets.
- `sed` `w` commands.
- Combined short options for wrappers such as `env`, `sudo`, or `xargs`.

Follow the delegation rules when a script reads large files or writes product files.

## Effort

**Always pass an effort.** For an Agent call, set the Agent `effort` (`low`, `medium`, `high`, `xhigh`, or `max`). For a bundled seat, pass the role effort to the runner.

Use the role line's effort, or the default's effort when the line has none. Never go below that. Raise it one step, up to `max`, when the user asks or the work is very hard (cross-cutting design, subtle concurrency, a bug that resisted earlier attempts), and say so. On a panel, raise every seat together, so no seat wins just by thinking longer. Change only the effort, and keep the model or agent the role names, so a diverse panel stays diverse. Verification is the exception and stays on the `swarm workers` role's model and effort.
