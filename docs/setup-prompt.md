# Set up flatpaper-stack with a prompt

Paste the prompt below into a Claude Code session. It installs flatpaper-stack and writes `~/.claude/flatpaper-stack/models.md` from one of two presets:

- **claude-only**: every role runs on Claude. Sized for Pro and Max 5x plans.
- **claude-codex**: Codex GPT models write code and explore, and Claude reviews. Needs a ChatGPT account for Codex, and installs the Codex plugin and model-seats.

The prompt checks that each model in the chosen preset answers before it writes the file. The presets come from bake-offs run on 2026-12-15 and 2026-12-16 against merged changes with known answers.

````markdown
Set up my Claude Code to match FlatPaper's agent setup with flatpaper-stack. Claude Code stays the main session and runs Claude subagents. Do not set up Ramp Router for Claude Code or Codex. Work step by step, show me each command before it runs, and stop and tell me if anything fails.

1. Ask me which preset I want, and wait for my answer:
   - **claude-only**: every role runs on Claude (Sonnet writes code, Opus reviews, Haiku does cheap work), sized for Pro and Max 5x plans. Needs only my Claude account.
   - **claude-codex**: Codex GPT models write code and explore, Claude reviews, and some review panels mix in Codex for a second opinion. Needs my Claude account and a ChatGPT account for Codex.
2. Check prerequisites: `node --version` (Node 18 or newer) and `npm --version`. If either is missing, stop and tell me how to install it.
3. **claude-codex only.** Install Codex and log in:
   - `npm install -g @openai/codex` (skip if `codex --version` already works)
   - Ask me to run `! codex login` myself; wait until I say it finished.
   - If `~/.codex/config.toml` sets `model_provider = "ramp-router"`, tell me and ask before changing it.
4. Install the plugins at user scope. Both presets:
   ```
   claude plugin marketplace add FlatPaper/flatpaper-stack
   claude plugin install flatpaper-stack@flatpaper-stack --scope user
   ```
   **claude-codex only**, also:
   ```
   claude plugin marketplace add FlatPaper/codex-plugin-cc
   claude plugin install codex@openai-codex --scope user
   claude plugin marketplace add FlatPaper/model-seats
   claude plugin install model-seats@model-seats --scope user
   ```
   Then tell me to run `/reload-plugins`. For claude-codex, also tell me to run `/codex:setup` and confirm it reports Codex ready and logged in.
5. Check that I can use every model in my preset before writing anything:
   - Claude models: run `claude -p --model <name> "reply with OK"` for `haiku`, `sonnet`, `opus` and `fable`.
   - **claude-codex only**, Codex models: run `codex exec --skip-git-repo-check -m <name> "reply with OK"` for `gpt-6.2-sol`, `gpt-6.3-astra`, `gpt-6.1-terra` and `gpt-6-luna`.
   - Show a table of each model and whether it answered. For any model that failed, suggest a replacement from the same family that did answer (for example Opus for Fable, Sol for Astra), and ask me before using it.
6. Write `~/.claude/flatpaper-stack/models.md` with the preset I chose, plus any replacements I approved. Back up any existing file first.

   **claude-only:**
   ```
   # flatpaper-stack model configuration. One line per role, plus the `session hook` line. Delete a line to fall back to the skill default.
   # Value: <provider>/<model>:<effort>, or parent:<effort> (leave Agent `model` unset). Entries in a panel list each count toward its fan-out.
   # Preset: claude-only. Sized for Pro and Max 5x plans. Sonnet implements, Opus reviews, Haiku does cheap work, Fable judges arenas. Set from the 2026-12-16 Claude-only bake-offs.
   session hook: on
   feature, refactoring: claude/sonnet:medium
   bug-fix: claude/sonnet:high
   perf-issue: claude/sonnet:high
   hillclimb: claude/sonnet:medium
   trivial edits: claude/haiku:medium
   judgment and prose: claude/opus:medium
   hardest tasks: claude/opus:high
   pr critical reviewer: claude/opus:high
   pr deep reviewer: claude/opus:high
   pr triage reviewer: claude/haiku:medium
   thermos reviewers: claude/opus:high
   comment sicko: claude/sonnet:medium
   how explorer: claude/sonnet:medium
   how explainer: claude/sonnet:medium
   history explorers: claude/haiku:medium
   trail reviewer: claude/opus:medium, claude/sonnet:medium
   arena runners: claude/opus:medium, claude/sonnet:high
   arena cross-judge pool: claude/fable:medium, claude/opus:high
   swarm workers: claude/haiku:medium
   swarm hard workers: claude/sonnet:high
   interrogate reviewers: claude/opus:high, claude/sonnet:high
   ```

   **claude-codex:**
   ```
   # flatpaper-stack model configuration. One line per role, plus the `session hook` line. Delete a line to fall back to the skill default.
   # Value: <provider>/<model>:<effort>, or parent:<effort> (leave Agent `model` unset). Entries in a panel list each count toward its fan-out.
   # Preset: claude-codex. Implementers run on Codex, reviewers on Claude. Review panels may mix in Codex for a second family.
   session hook: on
   feature, refactoring: codex/gpt-6.2-sol:medium
   bug-fix: codex/gpt-6.2-sol:high
   perf-issue: codex/gpt-6.2-sol:high
   hillclimb: codex/gpt-6.2-sol:medium
   trivial edits: claude/haiku:medium
   judgment and prose: claude/opus:medium
   hardest tasks: codex/gpt-6.3-astra:high
   pr critical reviewer: claude/opus:high, codex/gpt-6.2-sol:high
   pr deep reviewer: claude/opus:high, codex/gpt-6.2-sol:high
   pr triage reviewer: codex/gpt-6.1-terra:medium, claude/sonnet:medium
   comment sicko: codex/gpt-6.1-terra:medium
   thermos reviewers: claude/opus:high
   how explorer: codex/gpt-6-luna:medium
   how explainer: codex/gpt-6.2-sol:medium
   history explorers: codex/gpt-6-luna:medium
   trail reviewer: claude/opus:medium, codex/gpt-6.2-sol:medium
   arena runners: codex/gpt-6.2-sol:high, claude/sonnet:high
   arena cross-judge pool: claude/fable:medium
   swarm workers: codex/gpt-6.1-terra:medium
   swarm hard workers: codex/gpt-6.2-sol:high
   interrogate reviewers: claude/opus:high, codex/gpt-6.2-sol:high
   ```
7. Tell me to start a fresh Claude Code session. Its start-up hook should print "Resolved flatpaper-stack models" with the lines above. **claude-codex only**: then use the `model-seats:seat` skill to run a read-only Codex seat on `gpt-6.2-sol` that replies "OK", and confirm it appears in the model-seats pane (`/model-seats` opens it).

Finish with a short table: each step, done or failed, and anything I still need to do by hand.
````
