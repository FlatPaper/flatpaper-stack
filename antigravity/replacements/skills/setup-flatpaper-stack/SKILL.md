---
name: setup-flatpaper-stack
description: Choose which model flatpaper-stack uses for each kind of subagent, including Claude and Codex seats, to save quota, get stronger work, or mix model families. Writes a small settings file. Use for "set up flatpaper-stack", "flatpaper-stack models", "flatpaper-stack budget", or changing which model a flatpaper-stack role uses.
---

# Set up flatpaper-stack

Write `~/.gemini/flatpaper-stack/models.md`. It overrides the role table in `../flatpaper-mode/references/spawning.md`. Setup is optional, because every role has a default there. The plugin's own folder is replaced on update, so never write settings into it.

## Values

- `inherit`: the model the chat runs on.
- `flash`: faster, and uses less quota.
- `pro`: the strongest tier.
- `claude/<alias>:<effort>`: a Claude seat. The aliases are `sonnet`, `opus`, `haiku`, and `fable`. Offer it only when `command -v claude` finds the tool. Do not offer `haiku` for a read-only role, because a read-only Haiku seat runs on Sonnet. On Linux, before offering a Claude value for a role that writes, also check `command -v bwrap` and `command -v socat`. `comment sicko` and `interrogate reviewers` write too. If one is missing, offer Claude only for explorers, judges, and reviewers that only report, and name the missing tool.
- `codex/<model>:<effort>`: a Codex seat. Offer it only when `command -v codex` finds the tool. The models depend on the account, so offer only the `slug` of each entry in `~/.codex/models_cache.json` whose `visibility` is `list`, with the efforts in its `supported_reasoning_levels`. If that file is missing, offer no Codex value.

The efforts are `low`, `medium`, `high`, `xhigh`, and `max`. A seat spends the quota of that tool's own account. [Seats](../flatpaper-mode/references/spawning.md#seats) says how one runs.

Only `arena runners` and `interrogate reviewers` take a list, such as `inherit, flash`. Each entry in a list is one more subagent, so a longer list costs more quota.

## Steps

1. Read the role table in `../flatpaper-mode/references/spawning.md`, and the settings file if it exists.
2. Run `command -v claude` and `command -v codex`. If the second one finds the tool, read the Codex model file. Install nothing and ask for no key.
3. If the user already named the roles and models, go to step 5. Otherwise ask one question with `ask_question`:
   - **Save quota.** Every role runs on `flash`, except `hardest tasks`, `pr critical reviewer`, and `arena cross-judge pool`, which run on `inherit`. Each list has one entry, `flash`.
   - **Balanced.** The defaults in the role table.
   - **Strongest.** Every role on `inherit` moves to `pro`. The roles on `flash` stay there. Each list is `pro, inherit`.
   - **Mixed families.** Offer it only when the Claude tool is installed. Coding roles keep their defaults, and these reviewers run on Claude. On Linux, if `bwrap` or `socat` is missing, drop the `interrogate reviewers` line:

     ```
     pr critical reviewer: claude/opus:high
     pr deep reviewer: claude/sonnet:high
     pr triage reviewer: claude/sonnet:medium
     thermos reviewers: claude/sonnet:high
     trail reviewer: claude/sonnet:medium
     arena cross-judge pool: claude/opus:high
     interrogate reviewers: inherit, claude/sonnet:high
     ```

4. Ask whether to change any single role. Take no for an answer.
5. Show the lines you will write and what changes for the user, in one short table. Write only the roles that differ from the defaults, one `<role>: <model>` line for each, under this header:

   ```
   # flatpaper-stack models for Antigravity. One role per line. Delete a line to return to its default.
   # Values: inherit, flash, pro, claude/<alias>:<effort>, or codex/<model>:<effort>.
   ```

   A preset replaces every role line in an existing file. Delete the old role lines, write the preset's lines, then apply the single-role changes from step 4. For **Balanced** with no single-role changes, the file has no role lines. If the user named single roles and chose no preset, change only those lines and keep the rest.
6. Read the file back. Check that each role name is in the role table and that each value is one you can offer. Antigravity can ask the user before you write under `~/.gemini`.

7. If the project has no scripted way to drive the real app, offer once to make one with the **create-verification-skill** skill (`../create-verification-skill/SKILL.md`). If code there has a race or an invariant that tests rarely reach, offer the **create-formal-verification-skill** skill (`../create-formal-verification-skill/SKILL.md`) once too. Drop both on a no.

If the user wants a project to use its own models, tell them to state it in that project's `AGENTS.md`, which wins over this file.

**Reply:** the choice, the roles that changed, and the path of the file. Say that it applies from the next subagent, with no restart.
