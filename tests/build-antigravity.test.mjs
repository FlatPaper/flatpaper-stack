import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BuildError, accept, budget, derive, write } from "../scripts/build-antigravity.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
let work;
let built;

before(() => {
  work = mkdtempSync(join(tmpdir(), "antigravity-"));
  built = join(work, "built");
  write(derive(repo), built);
});
after(() => rmSync(work, { recursive: true, force: true }));

function copyOfRepo() {
  const root = mkdtempSync(join(work, "repo-"));
  for (const path of ["skills", "agents", "antigravity", "scripts/build-antigravity.mjs", "scripts/seat", "scripts/resolve-models.mjs", "scripts/stamp-models.mjs", "models.json", ".claude-plugin", "LICENSE"]) cpSync(join(repo, path), join(root, path), { recursive: true });
  return root;
}

function problemsAfter(change) {
  const root = copyOfRepo();
  change(root);
  try {
    derive(root);
  } catch (e) {
    assert.ok(e instanceof BuildError, e.stack);
    return e.problems.join("\n");
  }
  return "";
}

const edit = (root, path, from, to) => {
  const full = join(root, path);
  const text = readFileSync(full, "utf8");
  assert.ok(text.includes(from), `${path} has no ${from}`);
  writeFileSync(full, text.replace(from, to));
};

test("every skill is in the plugin, and two builds are identical", () => {
  const second = join(work, "second");
  write(derive(repo), second);
  execFileSync("diff", ["-r", built, second]);
  assert.deepEqual(readdirSync(join(built, "skills")).sort(), readdirSync(join(repo, "skills")).sort());
  assert.deepEqual(readdirSync(join(built, "agents")).sort(), readdirSync(join(repo, "agents")).sort());
});

test("the listed names, paths, and descriptions stay under 8,000 tokens even if hidden skills count", () => {
  const { listed, all } = budget(derive(repo));
  assert.ok(listed < 2_500, `${listed} listed`);
  assert.ok(all < 8_000, `${all} in total`);
});

test("a replaced file whose source changed fails until it is accepted", () => {
  const path = "skills/flatpaper-mode/SKILL.md";
  const root = copyOfRepo();
  appendFileSync(join(root, path), "\nA new rule.\n");
  assert.throws(() => derive(root), /flatpaper-mode\/SKILL\.md: the source file changed/);
  accept(root, path);
  derive(root);
});

test("a replaced file whose source is gone fails", () => {
  const said = problemsAfter((root) => rmSync(join(root, "skills/setup-flatpaper-stack"), { recursive: true }));
  assert.match(said, /setup-flatpaper-stack\/SKILL\.md: the source file is gone/);
});

test("an untouched source file that vanishes fails until it is accepted", () => {
  const gone = ["skills/principle-model-the-domain/SKILL.md", "skills/flatpaper-mode/scripts/watch-pr/cli.ts"];
  const root = copyOfRepo();
  for (const path of gone) rmSync(join(root, path));
  assert.throws(() => derive(root), (e) => gone.every((path) => e.problems.some((p) => p.startsWith(`${path}: listed in copied.json`))));
  accept(root, gone[1]);
  assert.throws(() => derive(root), (e) => !e.message.includes(gone[1]) && e.message.includes(gone[0]));
});

test("a new source file fails until it is accepted", () => {
  const path = "skills/swarm/notes.md";
  const root = copyOfRepo();
  writeFileSync(join(root, path), "A note.\n");
  assert.throws(() => derive(root), /skills\/swarm\/notes\.md: a new source file/);
  accept(root, path);
  assert.ok(derive(root).has(path));
  rmSync(join(root, path));
  accept(root, path);
  derive(root);
});

test("accept refuses a path that is not a source file", () => {
  assert.throws(() => accept(copyOfRepo(), "skills/no-such-file.md"), /not a source file/);
});

test("a failed build exits 1 and leaves dist as it was", () => {
  const root = copyOfRepo();
  const build = () => spawnSync("node", [join(root, "scripts/build-antigravity.mjs")], { encoding: "utf8" });
  assert.equal(build().status, 0);
  const kept = join(root, "kept");
  cpSync(join(root, "dist/antigravity"), kept, { recursive: true });
  rmSync(join(root, "skills/principle-model-the-domain"), { recursive: true });
  const failed = build();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /principle-model-the-domain\/SKILL\.md: listed in copied\.json/);
  execFileSync("diff", ["-r", kept, join(root, "dist/antigravity")]);
  assert.deepEqual(readdirSync(join(root, "dist")), ["antigravity"]);
});

test("a substitution whose source text changed fails", () => {
  const said = problemsAfter((root) => edit(root, "skills/swarm/SKILL.md", "Open a task list (`TaskCreate`)", "Open a list"));
  assert.match(said, /substitution \d+ matches nothing/);
});

for (const [what, line, expected] of [
  ["a Claude tool name", "Call `AskUserQuestion`.", /swarm\/SKILL\.md:\d+: leftover/],
  ["a Claude path", "Look in `~/.claude/skills`.", /swarm\/SKILL\.md:\d+: leftover/],
  ["a Codex seat", "Run a Codex seat.", /swarm\/SKILL\.md:\d+: leftover/],
  ["a dead relative path", "Read `../no-such-skill/SKILL.md`.", /no such file: \.\.\/no-such-skill/],
  ["an unknown role", "Use the `night shift` role.", /unknown role: night shift/],
]) {
  test(`new source text with ${what} fails`, () => {
    assert.match(problemsAfter((root) => appendFileSync(join(root, "skills/swarm/SKILL.md"), `\n${line}\n`)), expected);
  });
}

test("Claude-only names in new source text fail", () => {
  const lines = ["Use Opus.", "Use GPT-5.", "Call the Bash tool.", "Use the `Read` tool.", "Use the Read tool.", "Call the Agent tool.", "Use the Task tool.", "Call TodoWrite.", "Use the Monitor tool.", "Call EnterWorktree.", "Call ExitPlanMode.", "Call CronCreate.", "Spawn an Explore subagent.", "Use gpt-5.", "Use GPT 5.", "Make one Bash tool call.", "Read the Bash tool output.", "Split it into two Bash calls.", "Allow Bash(git status).", "Run it with `Bash`.", "Open it with `Read`.", "Count each Read tool call.", "Call TaskGet.", "Use the Workflow tool.", "Spawn a Plan agent.", "Spawn a `Plan` subagent.", "Start in plan mode.", "Leave Plan Mode."];
  const root = copyOfRepo();
  appendFileSync(join(root, "skills/swarm/SKILL.md"), `${lines.join("\n")}\n`);
  assert.throws(() => derive(root), (e) => {
    for (const line of lines) assert.ok(e.problems.some((p) => p.endsWith(`: ${line}`)), `not caught: ${line}`);
    return true;
  });
});

test("ordinary words close to a Claude-only name pass", () => {
  assert.equal(problemsAfter((root) => appendFileSync(join(root, "skills/swarm/SKILL.md"), "\nRead tool output in full. Edit the task. Monitor the run. Explore the agent's report. Write tooling. Use the read_file tool. Set a cron.\nBash scripts need a shebang. Click `Edit`. The `Read` column is a flag. Plan agent work in slices. Draw the workflow. Tooling for a workflow helps. The plan models the data. Plan the mode switch.\n```bash\ngit status\n```\n")), "");
});

test("a misspelled agent tool fails, because it can hang the subagent", () => {
  const said = problemsAfter((root) => edit(root, "antigravity/substitutions.json", "tools: [read_file, edit_file", "tools: [read_files, edit_file"));
  assert.match(said, /unknown tool read_files/);
});

test("resume finds the note that pause writes under ~/.gemini", () => {
  const home = mkdtempSync(join(work, "home-"));
  const notes = join(home, ".gemini/flatpaper-stack/handoffs");
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, "2026-01-01-0000-topic.md"), `Working directory: ${home}\n`);
  const out = execFileSync("node", [join(built, "skills/resume/latest-handoff.mjs"), home], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  assert.equal(out.trim(), join(notes, "2026-01-01-0000-topic.md"));
});

test("worktree-audit finds the chat that used a worktree, and runs with no chats at all", () => {
  const home = mkdtempSync(join(work, "home-"));
  const main = join(home, "main");
  const tree = join(home, "tree");
  const git = (...args) => execFileSync("git", ["-C", main, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "pipe" });
  mkdirSync(main);
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "first");
  git("worktree", "add", "-q", tree, "-b", "topic");
  const audit = () => spawnSync("bash", [join(built, "skills/flatpaper-mode/scripts/worktree-audit.sh"), "-b", "main", main], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  const row = ({ stdout }) => stdout.split("\n").find((line) => line.endsWith(tree)).split("\t");

  const without = audit();
  assert.doesNotMatch(without.stderr, /unbound|syntax/);
  assert.equal(row(without)[6], "-");

  const logs = join(home, ".gemini/antigravity-cli/brain/one/.system_generated/logs");
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, "transcript.jsonl"), `{"path":"${tree}/a.txt"}\n`);
  assert.match(row(audit())[6], /^\d{4}-\d\d-\d\d$/);
  assert.equal(row(audit())[7], "verify-recent-chat");
});

test("watch-pr runs from a writable copy and leaves the plugin folder alone", () => {
  const home = mkdtempSync(join(work, "home-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "bun"), '#!/bin/sh\necho "$@"\n');
  chmodSync(join(bin, "bun"), 0o755);
  const script = join(built, "skills/flatpaper-mode/scripts/watch-pr/watch-pr");
  const run = () => execFileSync(script, ["--status-only"], { env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` }, encoding: "utf8" }).trim();
  const [entry, flag] = run().split(" ");
  assert.equal(flag, "--status-only");
  assert.ok(entry.startsWith(join(home, ".gemini/flatpaper-stack/tools/watch-pr-")));
  assert.ok(existsSync(entry) && existsSync(join(dirname(entry), "../bootstrap.ts")));
  assert.equal(run().split(" ")[0], entry);
  assert.equal(readdirSync(join(home, ".gemini/flatpaper-stack/tools")).length, 1);
});

test("the built seat runner is the source runner, and it loads with all its providers", () => {
  execFileSync("diff", ["-r", join(repo, "scripts/seat"), join(built, "scripts/seat")]);
  assert.deepEqual(readdirSync(join(built, "scripts")), ["resolve-models.mjs", "seat", "stamp-models.mjs"]);
  const run = spawnSync("node", [join(built, "scripts/seat/seat-run.mjs")], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /providers: codex, claude, agy/);
});

test("a built seat takes the plugin's own agent file as --agent", () => {
  const bin = mkdtempSync(join(work, "bin-"));
  writeFileSync(join(bin, "claude"), '#!/bin/sh\ncat >/dev/null\necho \'{"is_error":false,"result":"ok"}\'\n');
  chmodSync(join(bin, "claude"), 0o755);
  const brief = join(bin, "brief.md");
  writeFileSync(brief, "Review it.\n");
  const out = execFileSync("node", [join(built, "scripts/seat/seat-run.mjs"), "claude", bin, "sonnet", "low", brief, "--agent", join(built, "agents/comment-sicko.md")], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: "utf8", stdio: "pipe" });
  assert.equal(out, "ok");
  assert.match(readFileSync(join(bin, "brief.comment-sicko.prompt.md"), "utf8"), /hate comments[\s\S]*\n---\nReview it\./i);
});

test("the built plugin prints the same role table as the repo, for every main agent", () => {
  const home = mkdtempSync(join(work, "home-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  const tool = (name) => { writeFileSync(join(bin, name), "#!/bin/sh\nexit 0\n"); chmodSync(join(bin, name), 0o755); };
  for (const name of ["claude", "codex", "bwrap"]) tool(name);
  mkdirSync(join(home, ".claude/flatpaper-stack"), { recursive: true });
  writeFileSync(join(home, ".claude/flatpaper-stack/models.md"), "bug-fix: gemini/gemini-4-neon:high\nhow explorer: codex/default:low\nhardest tasks: claude/opus:max\n");
  const table = (root, ...flags) => execFileSync(process.execPath, [join(root, "scripts/resolve-models.mjs"), ...flags], { cwd: home, env: { HOME: home, PATH: bin }, encoding: "utf8" });
  const claudeMain = table(repo);
  assert.match(claudeMain, /^bug-fix: gemini\/gemini-4-neon:high  \[user\]$/m);
  assert.match(claudeMain, /^comment sicko: claude\/sonnet:medium  \[bundled\]$/m);
  for (const root of [repo, built]) {
    assert.equal(table(root), claudeMain);
    assert.equal(table(root, "--outside-claude"), claudeMain, "Codex and Antigravity");
  }
  rmSync(join(bin, "claude"));
  const without = table(built, "--outside-claude");
  assert.equal(without, table(repo, "--outside-claude"));
  assert.match(without, /^comment sicko: parent:medium  \[bundled\]$/m);
  assert.match(without, /^skipped hardest tasks: claude\/opus:max .*needs the Claude CLI on PATH$/m);
});

test("vendor names stay forbidden outside the files that document seats", () => {
  const said = problemsAfter((root) => appendFileSync(join(root, "skills/how/SKILL.md"), "\nUse Opus.\n"));
  assert.match(said, /how\/SKILL\.md:\d+: leftover/);
});
