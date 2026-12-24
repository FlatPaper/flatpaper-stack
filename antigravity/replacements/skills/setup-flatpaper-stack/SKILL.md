---
name: setup-flatpaper-stack
description: Choose which model tier flatpaper-stack uses for each kind of subagent, to save quota or get stronger work. Writes a small settings file. Use for "set up flatpaper-stack", "flatpaper-stack models", "flatpaper-stack budget", or changing which model a flatpaper-stack role uses.
---

# Set up flatpaper-stack

Write `~/.gemini/flatpaper-stack/models.md`. It overrides the role table in `../flatpaper-mode/references/spawning.md`. Setup is optional, because every role has a default there. The plugin's own folder is replaced on update, so never write settings into it.

## Values

- `inherit`: the model the chat runs on.
- `flash`: faster, and uses less quota.
- `pro`: the strongest tier.

Only `arena runners` and `interrogate reviewers` take a list, such as `inherit, flash`. Each entry in a list is one more subagent, so a longer list costs more quota.

## Steps

1. Read the role table in `../flatpaper-mode/references/spawning.md`, and the settings file if it exists.
2. If the user already named the roles and models, go to step 4. Otherwise ask one question with `ask_question`:
   - **Save quota.** Every role runs on `flash`, except `hardest tasks`, `pr critical reviewer`, and `arena cross-judge pool`, which run on `inherit`. Each list has one entry, `flash`.
   - **Balanced.** The defaults in the role table.
   - **Strongest.** Every role on `inherit` moves to `pro`. The roles on `flash` stay there. Each list is `pro, inherit`.
3. Ask whether to change any single role. Take no for an answer.
4. Show the lines you will write and what changes for the user, in one short table. Write only the roles that differ from the defaults, one `<role>: <model>` line for each, under this header:

   ```
   # flatpaper-stack models for Antigravity. One role per line. Delete a line to return to its default.
   # Values: inherit, flash, or pro.
   ```

   A preset replaces every role line in an existing file. Delete the old role lines, write the preset's lines, then apply the single-role changes from step 3. For **Balanced** with no single-role changes, the file has no role lines. If the user named single roles and chose no preset, change only those lines and keep the rest.
5. Read the file back. Check that each role name is in the role table and that each value is allowed. Antigravity can ask the user before you write under `~/.gemini`.

6. If the project has no scripted way to drive the real app, offer once to make one with the **create-verification-skill** skill (`../create-verification-skill/SKILL.md`). If code there has a race or an invariant that tests rarely reach, offer the **create-formal-verification-skill** skill (`../create-formal-verification-skill/SKILL.md`) once too. Drop both on a no.

If the user wants a project to use its own models, tell them to state it in that project's `AGENTS.md`, which wins over this file.

**Reply:** the choice, the roles that changed, and the path of the file. Say that it applies from the next subagent, with no restart.
