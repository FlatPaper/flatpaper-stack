# Spawning subagents

Follow this for every subagent spawn. A skill names a role, such as the `how explorer` role. In a Codex main session, see [Codex model routing](codex-tools.md#model-routing) for dispatch and manual model resolution.

## Model

The SessionStart hook puts the resolved model table in context. Use its role lines for every subagent spawn. If the table is missing because `models.md` sets `session hook: off` or the hook failed, run `node <plugin>/scripts/resolve-models.mjs` in Claude Code. Claude Code, Codex, and Antigravity all read the same layers. Never read the models files directly. The layers are bundled `models.json`, user `~/.claude/flatpaper-stack/models.md`, and repo `.agents/models.md`, with the most specific usable line winning. If any entry is unusable, the whole line falls through to the next layer, so panel sizes stay intact.

If the resolver cannot run, use `parent` for every role and say so.

A value is `<provider>/<model>:<effort>`, a list of them, or `parent:<effort>`. `none` means no entries. A default written without an effort means `medium`.

- `parent`: leave `model` unset, so the subagent runs on the parent model.
- `claude/<alias>`: set the Agent `model` to the alias in Claude Code. In other main sessions, use a [Claude seat](#claude-seats-outside-claude-code).
- `codex/<model>`: use a [Codex seat](#codex-seats) from Claude Code.
- `gemini/<model>`: use an [Antigravity seat](#antigravity-seats).
- A list runs one subagent per entry, so its length sets the fan-out.

If a value cannot run, follow [When a seat cannot start](#when-a-seat-cannot-start). A role that needs something only a Claude subagent has, such as MCP tools, messages through `SendMessage` while it runs, or its own wake-ups through `/loop` or `Monitor`, treats a `codex` or `gemini` value as missing.

## Cross-family reviewer

A role that checks other agents' work lists its reviewers in order of preference. The author is every model family that wrote any of the work under review. `parent` belongs to the main session's family. The `claude/*`, `codex/*`, and `gemini/*` entries belong to their named families.

1. Take the first available entry from a family that is not an author.
2. If there is none, take the first available entry from an author family, preferring a model that did not write the work. With no such entry in the list, use `parent`. Report it as a same-family review and name the model.
3. The reviewer is always a fresh subagent. A review by the agent that wrote the work never counts.

The `pr critical reviewer`, `pr deep reviewer`, and `pr triage reviewer` roles list models in order of preference and skip the family rule. Steps 1 and 2 do not apply to them. Take the first entry whose model wrote none of the work under review. If every entry's model wrote some of it, take the first entry and report a same-model review that names the model. Step 3 still applies, so each review uses a fresh subagent and never the author. Other reviewer roles keep the cross-family rule.

A model the user names (`sonnet`, `opus`, `haiku`, `fable`, or a Codex model) wins over all of this.

## When a seat cannot start

A seat cannot start when its tool is not installed or not signed in, refuses the model, or cannot start its sandbox. The same applies to a spawn that is rejected for its model. When a call is denied for its arguments, correct the call instead. Exit 3 from the runner counts as a seat that cannot start. An effort that the tool rejects is different: rerun at the highest effort it accepts and report the change.

For a role that lists models in order of preference, try the next entry that its rule allows. Otherwise use `parent`, with `Model override: <reason>` where the guard needs it. On a panel, replace only the entry that failed. If `parent` is what failed, do not retry it. Report that the role did not run. Tell the user which role fell back and why. Where a skill says to skip the seat, skip it. A seat that failed for another reason did not do its work, so say that and do not count it.

On Linux, a Claude seat that may write needs bubblewrap 0.11 or later, `bwrap`, on `PATH`, and it exits 1 without it. Read-only Claude seats do not need it.

## Where main agents differ

Claude Code, Codex, and Antigravity apply the same role table. These are the exceptions.

- `parent` is the chat's own model.
- Outside Claude Code, a read-only `claude/haiku` seat runs on Sonnet, because `--permission-mode plan` swaps the model.
- `codex/matched` depends on the main agent. Claude Code picks the model at the parent's tier, Codex keeps the session's model, and Antigravity passes `default`.
- Without the Claude CLI, bundled `claude/*` roles become `parent`. Claude Code runs them itself, so this applies only outside it.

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

### Antigravity seats

Use an authenticated Antigravity CLI, `agy`, and bubblewrap 0.11 or later, `bwrap`, on `PATH`. Bubblewrap needs Linux, so macOS cannot run these seats. The resolver treats `gemini/*` entries as unusable when `agy` cannot start inside bubblewrap. See [Antigravity sandbox](#antigravity-sandbox) for what a seat can reach.

Pass the model name after `gemini/` to the runner's `agy` provider. Use an id without an effort suffix, such as `gemini-4-neon`, because a suffix can conflict with the role's effort. For `gemini/default`, pass `default` to use the CLI's configured model.

Efforts differ by model, and no Gemini model takes `max`. `agy models` lists them as id suffixes. If the log reports an unsupported reasoning effort, rerun at the highest effort the CLI accepts for that model and report the change.

An Antigravity seat cannot commit. Where a skill or playbook tells a delegate to commit, the caller commits the seat's changes.

### Run a seat

Here `<plugin>` is flatpaper-stack's absolute plugin path. The available providers are `codex`, `claude`, and `agy`.

```sh
node "<plugin>/scripts/seat/seat-run.mjs" <provider> <cwd> <model|default> <effort> <prompt-file> [read-only] [--agent <path>]
```

- Start every seat brief with `Read <path>/worker.md before anything else.`, just like an Agent kickoff. Here `<path>` is the absolute path to flatpaper-stack's `skills/flatpaper-mode` folder. The runner adds no preamble.
- Pass `read-only` for every seat whose Claude spawn would use `subagent_type: Explore`. Omit it to allow workspace writes. Give concurrent writers separate worktrees as their `<cwd>`.
- When the Claude spawn would use `subagent_type: "flatpaper-stack:<name>"`, pass `--agent <plugin>/skills/flatpaper-mode/codex-agents/<name>.md`.
- Panel reviewers, judges, and workers whose skill sets its own agent type pass no `--agent`. These exceptions include `arena`, `interrogate`, `architect`, `swarm`, and `reflect`.

The runner resolves brief and agent paths against the caller's directory. You can pass `read-only` and `--agent <path>` in either order. With `--agent`, the runner strips YAML frontmatter and expands `${CLAUDE_PLUGIN_ROOT}` in the agent body using the nearest ancestor containing `.claude-plugin/plugin.json`. The agent body and the verbatim brief are separated by a line containing `---`.

For `brief.md`, the runner writes `brief.prompt.md`. The Codex provider also writes `brief.answer.md`. With `--agent reviewer.md`, both names include `.reviewer` before `.prompt.md` or `.answer.md`. Use a separate brief path for each concurrent seat.

Use background Bash for Codex and Antigravity seats launched from Claude Code. Start one Bash command per seat with `run_in_background: true` and the description `Codex: <task>`. For an Antigravity seat, use `Antigravity: <task>`. End your turn and read the background command's output file when the completion notification arrives. When more than one seat has finished, read all their output files in one Bash call. Call `TaskStop` on the background command to stop the seat.

Bundled seats have no Claude Agent options, subagent MCP tools, `SendMessage`, or Claude wake-ups. Use an Agent call when the task requires those capabilities.

### Logs and exit codes

The runner prints only the final answer on stdout. It prints `seat progress log: <path>` on stderr. For `brief.md`, it appends the child's raw stdout and stderr to `brief.seat.log`, including with `--agent`. Each run adds these markers.

```text
[seat] start provider=<id> model=<model> effort=<effort> mode=<read-only|write>
[seat] end status=<completed|failed> exit=<code>
```

An unknown provider or invalid runner arguments exit 2. The runner passes through a nonzero child exit code unless Claude or Antigravity reports an error envelope. An Antigravity error envelope also exits 1. Codex also exits 2 for argument errors, which can happen when an outdated Codex CLI rejects a flag.

On a non-zero exit, read the end of the seat log for the cause.

If the child exits 0 with an empty answer, the runner logs `[seat] empty answer; retrying once` and runs it again. For Claude, only a parsed result with `is_error: false` and a blank `result` counts as an empty answer. If the retry also exits 0 with an empty answer, the runner exits 3 and adds `reason=empty-answer` to the end marker. Treat exit 3 as a failed spawn and use the caller's fallback.

### Codex sandbox

The runner selects `workspace-write` by default and `read-only` when requested. On macOS, the read-only sandbox refuses Git and temporary file writes. If a reviewer needs those operations, use write mode with a throwaway detached worktree at the reviewed head as `<cwd>`.

Workspace writes still block network and localhost access unless `~/.codex/config.toml` sets `network_access = true` under `[sandbox_workspace_write]`. On macOS, Claude Code's sandbox can also restrict outbound hosts. If network checks are blocked, use a Claude reviewer. If the user required Codex, report the blocked checks and leave the review pending. In Claude Code, use an Agent call for browser checks. Never run a Codex seat with full access.

### Claude seats outside Claude Code

Use an authenticated Claude CLI on `PATH`. When the main session runs outside Claude Code and a role uses `claude/*`, run the bundled Claude provider with the role's alias and effort.

```sh
node "<plugin>/scripts/seat/seat-run.mjs" claude <cwd> <alias> <effort> <prompt-file> [read-only] [--agent <path>]
```

Pass `default` to use the CLI's configured model.

The runner starts `claude -p --output-format json` in `<cwd>` and sends the combined prompt on stdin. It returns the JSON `result` as the answer on success. An envelope with `is_error: true` exits 1 and prints its `subtype` and `result` to stderr when present. A zero exit with an invalid envelope also exits 1. The seat log retains the raw JSON.

Read-only seats use `--permission-mode plan` and `--disallowed-tools Edit,Write,NotebookEdit`. The deny list takes precedence over allow rules for those tools. Plan mode applies Claude tool permissions. Use a separate sandbox if you need filesystem isolation for read-only seats.

Write seats pre-approve `Bash`, `Read`, `Grep`, and `Glob`. `--permission-mode acceptEdits` approves file edits within the working directories. The runner sets [`permissions.blockWritesOutsideWorkingDirectories`](https://code.claude.com/docs/en/settings-reference#permissions-blockwritesoutsideworkingdirectories) to `true` to block built-in file tools from writing elsewhere, with exceptions for some Claude Code files. The setting requires Claude Code v2.1.314 or later.

On Linux, write seats run inside the [Claude wall](#claude-wall). On other platforms, the runner enables Claude's [Bash sandbox](https://code.claude.com/docs/en/sandboxing) with `--settings`. That sandbox limits Bash writes and network access according to Claude's sandbox settings. It refuses to fall back to unsandboxed Bash when the sandbox is unavailable or blocks a command. Existing sandbox exceptions and managed settings still apply.

Both modes deny calls that would prompt with `--permission-prompts none` and disable session persistence with `--no-session-persistence`.

The runner disables the delegation guard and PR gate in each Codex or Claude child by setting `FLATPAPER_DELEGATION_GUARD=off` and `FLATPAPER_PR_GATE=off`. The parent keeps its settings.

### Claude wall

On Linux, the runner starts the whole `claude` process of a write seat inside bubblewrap, hooks and subagents included. It leaves Claude's own sandbox settings out, so the seat needs no `socat`. A `sandbox` setting of your own still applies. The wall follows the [Antigravity sandbox](#antigravity-sandbox) table and limits, with these differences.

- The private copies are the Claude config folder (`~/.claude`, and `CLAUDE_CONFIG_DIR` when set), the [Anthropic config folder](https://platform.claude.com/docs/en/manage-claude/wif-reference#configuration-directory) (`~/.config/anthropic`, and `ANTHROPIC_CONFIG_DIR` when set), and `~/.cache`. `~/.claude.json` is read-only.
- The runner refuses a write seat whose `<cwd>` overlaps a config folder.
- The seat leaves its changes uncommitted, and Bash in the seat has network access.
- `.claude/settings.json`, hooks, and scripts that the seat adds to `<cwd>` can run later outside the wall. Review every new file first.

A refresh token works once, so a renewal inside a private copy could sign you out. The seat never holds one.

- `.credentials.json` reads as empty inside the seat, MCP server logins included. So does every Anthropic profile credentials file that holds a refresh token.
- The runner refuses a write seat when `ANTHROPIC_PROFILE` names such a profile. A Claude Console sign-in without an API key is stored this way. Set `ANTHROPIC_API_KEY`, or unset `ANTHROPIC_PROFILE` and run `claude auth login`.
- Without `ANTHROPIC_PROFILE`, a seat that would fall back to such a profile starts without a token, and the runner prints a hint. Claude may sign in another way, such as `apiKeyHelper`, a saved API key, or Bedrock in settings. If it cannot, set `ANTHROPIC_API_KEY` or run `claude auth login`.
- Claude apps gateway logins appear to be stored in `.credentials.json` too, so such a seat starts signed out.
- The runner also refuses a write seat when it cannot hide one of these files, because the file sits outside the private copies.
- With a claude.ai login, the runner passes only the access token, as `CLAUDE_CODE_OAUTH_TOKEN`. Commands and hooks in the seat can read it.
- The runner passes no token when a cloud provider, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_PROFILE`, the federation variables, or an active federation profile selects the credential. See [authentication precedence](https://code.claude.com/docs/en/authentication#authentication-precedence).
- When the access token expires within 10 minutes, the runner first runs one small `claude -p` request outside the wall, with no tools and no customizations, so Claude Code can renew it. If the token is still expired, the runner prints a hint and starts the seat without a token. Claude reports whether it can sign in another way.
- A seat cannot renew its token. A seat that runs past the expiry time fails.

The runner reads these choices from its environment and the profile files. It does not read `apiKeyHelper` or the `env` block in settings files.

### Antigravity sandbox

`agy` runs hooks from `.agents/hooks.json` outside its own sandbox. So the runner starts the whole `agy` process inside bubblewrap, called the wall here. `agy`'s sandbox stays on as an inner layer. When a command bypasses the inner sandbox, the wall still blocks file writes outside the workspace.

The seat runs in `<cwd>`. These rules cover everything it starts, hooks and subagents included.

| Path | Access |
| --- | --- |
| `<cwd>` in `read-only` mode | Read |
| `<cwd>` in write mode | Read and write |
| `.git` and a linked worktree's Git folders | Read |
| `~/.gemini/antigravity-cli`, `~/.cache` | A private copy. Changes are discarded |
| `/tmp`, which is also `TMPDIR` | A private empty folder. Changes are discarded |
| The brief's own folder, when it is outside `<cwd>` and is not `/tmp` itself | Read |
| `/run`, `/mnt/wsl`, `/mnt/wslg` | Hidden |
| Everything else | Read |

- Put files that a brief names in `<cwd>`, in the brief's own folder, or outside `/tmp`. The seat cannot see the rest of `/tmp`.
- A write seat leaves its changes uncommitted. The caller commits them.
- The runner refuses a write seat whose `<cwd>` overlaps `~/.gemini`.
- The hidden folders hold the usual sockets for D-Bus, systemd, Docker, tmux, and WSL interop, so those tools fail in the seat. The runner also covers other open socket files by path, as a best effort.
- Every process in the seat stops when the seat ends or is stopped. `SIGTERM` exits 143.
- Conversations from a seat are not saved, so `agy --resume` cannot open them.

The wall does not stop these things.

- **Reading.** The seat can read your files, credentials included.
- **Network and host services.** `agy` needs the network, so everything in the seat has it too, hooks included. It can send out what it reads. It can also reach host programs that listen on `localhost`, abstract sockets, or vsock, which WSL uses to talk to Windows. Such a program could act outside the wall.
- **Later runs.** A write seat can add `.agents/hooks.json`, scripts, or a nested `.git` to the workspace. Those run outside the wall if you start `agy`, `git`, or project commands there. Review every new file first, ignored files included.
- **Some socket files and named pipes.** A socket file outside the hidden folders can be reachable, for example if it opened after the seat started, was renamed or hard-linked, was opened by a relative path, or has a newline in its path. Named pipes there are reachable too.
- **The seat log.** The seat can rewrite its own `.seat.log`.

The wall protects your files from an agent that goes wrong. It does not make hostile code safe to run.

A seat does not run without the wall. If bubblewrap is missing or cannot start, the runner prints the reason and exits 1.

The runner sends the combined prompt on stdin to `agy --no-server --output-format json --mode accept-edits --sandbox` and returns the JSON `response`. It sets `toolPermission` to `proceed-in-sandbox`, so sandboxed commands run without a prompt. It never adds a command allow rule, because that rule also approves commands that bypass the inner sandbox. The prompt starts with a line that tells the agent never to bypass the sandbox and to report what was blocked.

`agy` denies what it has not been allowed to do, and the denial ends the turn. Any denied action exits 1. The runner prints the denied actions and the partial response on stderr. An `ERROR` status exits 1 and prints its `error`.

The runner also sets `FLATPAPER_DELEGATION_GUARD=off` and `FLATPAPER_PR_GATE=off` in each Antigravity child.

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
