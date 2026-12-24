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
  for (const path of ["skills", "agents", "antigravity", "models.json", ".claude-plugin", "LICENSE"]) cpSync(join(repo, path), join(root, path), { recursive: true });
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

test("a misspelled agent tool fails, because it can hang the subagent", () => {
  const said = problemsAfter((root) => edit(root, "antigravity/substitutions.json", "tools: [read_file, edit_file", "tools: [read_files, edit_file"));
  assert.match(said, /unknown tool read_files/);
});

test("a role in models.json with no Antigravity model fails", () => {
  const said = problemsAfter((root) => edit(root, "antigravity/replacements/skills/flatpaper-mode/references/spawning.md", "| `bug-fix` | inherit |\n", ""));
  assert.match(said, /no model for the bug-fix role/);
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
