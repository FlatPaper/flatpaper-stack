---
name: flatpaper-help
description: "Index of every flatpaper-stack skill. Use when the user names a flatpaper-stack skill that is not in your skill list (such as arena, how, why, teach, recall, ketchup, interrogate, swarm, thermos, tdd, blast-radius, figure-it-out, pause, resume, reflect, or a principle-* skill), or asks how to use flatpaper-stack or which of its skills fits."
---

# Flatpaper help

Most flatpaper-stack skills are absent from your skill list, to keep it short. They all sit beside this one, at `../<name>/SKILL.md` from this file's folder.

**The user named a skill.** Read that skill's SKILL.md, follow it, and ignore the rest of this file.

**The user asked for work without naming a skill**, such as "use flatpaper-stack to fix this bug". Read [flatpaper-mode](../flatpaper-mode/SKILL.md) and do the work under it.

**The user asked a question about flatpaper-stack.** Answer it from the sections below, and don't start the work. Read the file you route to before you quote it, and trust it when it disagrees with this map. If the need is unclear, ask one multiple-choice question with `ask_question`: get set up, start a task, pick a skill, fix a run that went wrong, or make it my own.

## Get set up

1. Install per the plugin's README, then start a new conversation so the skills load.
2. Optional: ask for the [setup-flatpaper-stack](../setup-flatpaper-stack/SKILL.md) skill. It picks a model for each kind of subagent, in the settings file that every main agent shares. A role on another command-line tool's model runs there as a seat.
3. Start a real task: name flatpaper-mode, give a goal, and give a check that can pass or fail.

To run a skill, name it in plain words, such as "use the recall skill on the login work". The `/` menu also lists the skills, and `/skills` browses them. Pick the entry that belongs to flatpaper-stack when a built-in command has the same name. `/swarm` is one: the built-in command is a different feature.

If quota is the worry, say where it goes. Subagents and review panels use the most. Setup can move roles to a cheaper model. A small job needs no subagent at all, and flatpaper-mode says so.

## Start a task

flatpaper-mode matches the task to a playbook, copies the steps into a checklist, and uses the other skills as the steps need them. A skipped step stays on the list as `skip: <reason>`. A good prompt states the goal and how to tell it's done. It doesn't list skills, because a hand-written sequence tends to drop steps the playbook would keep. Read [`references/prompting.md`](references/prompting.md) before you help word one.

The skill can fade as a long chat moves on, so name flatpaper-mode at the start of each new task. The project's own `AGENTS.md` wins over it.

## Pick a skill

The default answer is flatpaper-mode. Name a skill directly when the user wants more or less of something than the playbook gives. Read the skill before you recommend it, and give one example prompt.

| The user wants to | Skill |
|---|---|
| Do any non-trivial task with rigor | [flatpaper-mode](../flatpaper-mode/SKILL.md) |
| Check that the agent understood their goal and the problem before it starts | [in-your-own-words](../in-your-own-words/SKILL.md) |
| Get a prompt rewritten deeper, not bigger, before sending it: what a top professional would add, their raw material and methods, and an outside check. It returns the prompt and doesn't do the task | [sharpen](../sharpen/SKILL.md) |
| Learn the expert words for what they're building, including words borrowed from neighboring fields, with every cited source checked, and get their description rewritten with them | [reframe](../reframe/SKILL.md) |
| Know how code works now, or where new code should live | [how](../how/SKILL.md) |
| Know why code is shaped this way, or where a number came from | [why](../why/SKILL.md) |
| Understand a change or subsystem, explained plainly | [teach](../teach/SKILL.md) |
| Catch up on their own recent work on a topic | [recall](../recall/SKILL.md) |
| Catch up on what changed in this chat since their last message, in plain words and small visuals, with every item waiting on them listed and decidable from the reply alone | [ketchup](../ketchup/SKILL.md) |
| Catch up like ketchup, in a short subtitled video of slides, with the waiting calls as text under it | [ketchup-video](../ketchup-video/SKILL.md) |
| Know what a small diff could break outside itself | [blast-radius](../blast-radius/SKILL.md) |
| Settle types and module shape before code that crosses a function boundary | [architect](../architect/SKILL.md) |
| Get several attempts at one brief, merged into the best one | [arena](../arena/SKILL.md) |
| Run parallel checks over slices, or race workers, as parallel subagents | [swarm](../swarm/SKILL.md) |
| Have several reviewers try to break a diff | [interrogate](../interrogate/SKILL.md) |
| Fix a bug test-first when a cheap local test exists | [tdd](../tdd/SKILL.md) |
| Apply TypeScript rules to `.ts` or `.tsx` work | [typescript-best-practices](../typescript-best-practices/SKILL.md) |
| Strip AI-looking code (extra comments, needless try/catch, `any` casts, deep nesting) from the branch's diff before commit | [deslop](../deslop/SKILL.md) |
| Strip comments before review, using a reviewer that didn't write them | [no-comments](../no-comments/SKILL.md) |
| Clean AI tells out of prose | [unslop](../unslop/SKILL.md) |
| Write docs, an RFC, a README, a PR description, or a commit message to a standard | [technical-writing](../technical-writing/SKILL.md) |
| Hear the last reply again in plain words | [bro](../bro/SKILL.md) |
| Give agents a scripted way to drive the app and prove behavior | [create-verification-skill](../create-verification-skill/SKILL.md) |
| Bring a verification skill and its feature map back in line with the app | [maintain-verification-skill](../maintain-verification-skill/SKILL.md) |
| Formally verify a race, invariant, or other property that tests rarely reach | [create-formal-verification-skill](../create-formal-verification-skill/SKILL.md) |
| Bring a formal verification back in line after the code it covers changed, and learn whether a failure is drift or a bug | [maintain-formal-verification-skill](../maintain-formal-verification-skill/SKILL.md) |
| Show a TLA+ model or a Lean 4 proof as Mermaid charts, with the shortest path to each rule break or unproven gap | [statechart](../statechart/SKILL.md) |
| Vet a performance number before reporting or acting on it | [benchmark-checklist](../benchmark-checklist/SKILL.md) |
| Run a large or cross-cutting change, or one to review after stepping away | [figure-it-out](../figure-it-out/SKILL.md) |
| Keep a decision log during a run, and review it afterward | [show-me-your-work](../show-me-your-work/SKILL.md) |
| Turn their own working habits into a personal mode skill | [automate-me](../automate-me/SKILL.md) |
| Turn what a finished task taught into skill edits | [reflect](../reflect/SKILL.md) |
| Stop agents from repeating the same mistakes in this repo | [correct](../correct/SKILL.md) |
| Pick a model or a seat for each kind of subagent | [setup-flatpaper-stack](../setup-flatpaper-stack/SKILL.md) |
| Audit agent-facing prose, replace enforceable rules with code and checks, and prune the rest by blinded ablation | [no-prose](../no-prose/SKILL.md) |
| Run both deep branch reviews, for bugs and for code quality | [thermos](../thermos/SKILL.md) |
| Run one of them: bugs, breakage, and security | [thermo-nuclear-review](../thermo-nuclear-review/SKILL.md) |
| Run the other: structure and maintainability | [thermo-nuclear-code-quality-review](../thermo-nuclear-code-quality-review/SKILL.md) |
| Prove or disprove one claim with before and after evidence | [verify-this](../verify-this/SKILL.md) |
| Drive a terminal app, or a web or Electron app, to check it | [control-cli](../control-cli/SKILL.md), [control-ui](../control-ui/SKILL.md) |
| Fix failing PR checks, or resolve merge conflicts | [fix-ci](../fix-ci/SKILL.md), [fix-merge-conflicts](../fix-merge-conflicts/SKILL.md) |
| Read a PR's review comments, or tidy a PR for its reviewer | [get-pr-comments](../get-pr-comments/SKILL.md), [make-pr-easy-to-review](../make-pr-easy-to-review/SKILL.md) |
| Sum up their own commits over a period | [what-did-i-get-done](../what-did-i-get-done/SKILL.md) |
| Stop now and pick the work up in a new conversation | [pause](../pause/SKILL.md), then [resume](../resume/SKILL.md) |

If a skill folder next to this one is missing from the table, read its frontmatter and route by its description.

Close calls:

- how explains what the code does. why explains the reasons. teach runs one or both and explains the result plainly.
- arena gives every worker the same brief and merges the best parts. swarm splits work into slices or a race and returns one report.
- deslop sweeps the diff for AI slop in one quick pass. no-comments goes deep on comments only, using a reviewer that didn't write them.
- interrogate reviews the diff. blast-radius looks for breakage outside the diff and proves the one fact that makes the change safe.
- recall rebuilds context across recent chats. ketchup covers only this chat since the user's last message. Resuming one specific chat or branch is the Session pickup playbook.
- figure-it-out designs one rigorous run. The Autonomous run playbook drives one task to a finish condition.
- correct starts from recurring agent mistakes and encodes fixes. no-prose audits existing docs, rules, and skills and deletes prose that fails a blind test.

## Playbooks and principles

Playbooks are step lists inside flatpaper-mode, not skills. Describing the task picks one, and these phrases name one directly:

- "babysit this pr" runs Babysit. It drives the PR to merge-ready and stops there.
- "check on pr 123" runs Babysit in `check` mode. It reports the PR's status once, and pushes and posts nothing.
- "land the stack" runs Shipping.
- "take over this branch" runs Session pickup.
- "pause safely" runs Pause safely.
- "full autopilot on this queue" runs Autopilot-full. "autopilot, don't merge" runs Autopilot-stack.
- "run the eval playbook" runs Eval.

The Playbooks section of [flatpaper-mode](../flatpaper-mode/SKILL.md) lists every playbook. For a plan that spans phases or several PRs, the [Multi-phase plan playbook](../flatpaper-mode/playbooks/multi-phase-plan.md) writes it and doesn't implement it. The built-in `/plan` command works alongside it.

Principles are one-rule skills that flatpaper-mode reads and cites in its replies. The user steers with their names, as in "apply prove it works. show me the real output."

## Fix a run that went wrong

| Symptom | Fix |
|---|---|
| The mode stopped applying after a few turns | Name flatpaper-mode at the start of each task. |
| A question got treated as the next step of the last task | Say "new task", or say the turn doesn't need the mode. |
| A new model choice had no effect | Run the resolver in `../flatpaper-mode/references/spawning.md`. It reads `~/.claude/flatpaper-stack/models.md` and says which lines it skipped. A model named in the chat wins. |
| Runs used more quota than expected | Say "do this one directly, no subagents", or ask setup to move roles to a cheaper model. |
| A skill didn't load on its own | Most load only when the user names them or when flatpaper-mode opens them. |
| Parallel agents overwrote each other | Give each writer its own worktree (`Workspace: branch`). |
| An overnight run moved but finished nothing | Give it a check that can pass or fail, not a duration. |
| The reply claims success from a green build | Ask for the real command, flow, stored value, or profile. That's the prove-it-works principle. |
| Nothing stopped a PR that skipped the cleanup skills | Nothing blocks it here. The steps are instructions, so ask to see the checklist. |

For a run that drifts, [`references/prompting.md`](references/prompting.md) has one-line steers. [`references/recipes.md`](references/recipes.md) has the prompts worth copying.

## Make flatpaper-stack my own

- [automate-me](../automate-me/SKILL.md) drafts a personal mode skill from the user's own history, to use alongside flatpaper-mode.
- [reflect](../reflect/SKILL.md) after a session turns its lessons into skill edits the user approves.
- "use flatpaper-mode: write a skill for <workflow>" runs the authoring playbook. The Eval playbook tests a skill change blind.
- An update replaces the plugin's folder, so never edit a skill in place. Copy it to `~/.gemini/config/skills/` first.

## Reply

Lead with the answer. Give at most one example prompt in a code block, adapted from [`references/recipes.md`](references/recipes.md) when one fits, then the link to that file. Keep it short unless the user asked for the whole map.
