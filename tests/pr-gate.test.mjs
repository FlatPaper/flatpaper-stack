import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { cachePlugin, codexFields, codexHome, loadedSkill, sessionStartRoot, skillRead } from "./fixtures/codex-hooks.mjs";

const hook = fileURLToPath(new URL("../hooks/pr-gate.mjs", import.meta.url));
const create = "gh pr create --body-file pr.md";
const skill = (name) => ({ type: "tool_use", name: "Skill", input: { skill: name } });
const read = (path) => ({ type: "tool_use", name: "Read", input: { file_path: path } });
const assistant = (...content) => ({ type: "assistant", message: { content } });
const user = (content) => ({ type: "user", message: { content } });

const mode = assistant(skill("flatpaper-stack:flatpaper-mode"));

function run(t, { lines, command = create, agent_id, off, malformedInput, fifo, codex = false, tool = "Bash", toolInput = { command }, pluginRoot } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "flatpaper-pr-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const transcript_path = join(dir, "transcript.jsonl");
  if (lines) writeFileSync(transcript_path, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  if (fifo) assert.equal(spawnSync("mkfifo", [transcript_path]).status, 0);
  return spawnSync(process.execPath, [hook], {
    input: malformedInput ?? JSON.stringify({ tool_name: tool, tool_input: toolInput, transcript_path, session_id: dir, agent_id, cwd: dir, ...(codex ? codexFields : {}) }),
    env: { ...process.env, TMPDIR: dir, CODEX_HOME: codexHome, CLAUDE_PLUGIN_ROOT: pluginRoot ?? "", FLATPAPER_PR_GATE: off ? "off" : "" },
    encoding: "utf8",
    timeout: 2000,
  });
}

function allowed({ status, stdout, stderr }) {
  assert.equal(status, 0, stderr);
  assert.equal(stdout, "");
  assert.equal(stderr, "");
}

test("blocks PR creation and names the missing passes", (t) => {
  const { status, stderr } = run(t, {
    command: `git status && ${create}`,
    lines: [
      mode,
      assistant(skill("no-comments"), read("/plugin/skills/deslop/SKILL.md"), skill("plugin:technical-writing-extra")),
      assistant({ type: "text", text: "<command-name>/unslop</command-name>" }),
      user("deslop, no-comments, technical-writing, unslop"),
    ],
  });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /missing .*technical-writing.*unslop/i);
  assert.doesNotMatch(stderr, /deslop|no-comments/);
});

test("allows a mix of Skill calls, slash commands, and skill reads", (t) => {
  allowed(run(t, { lines: [
    mode,
    assistant(skill("flatpaper-stack:no-comments"), read("/plugin/skills/deslop/SKILL.md")),
    user("<command-name>/flatpaper-stack:technical-writing</command-name>"),
    user([{ type: "text", text: "<command-name>/unslop</command-name>" }]),
  ] }));
});

test("allows PR creation from a subagent while flatpaper-mode is active", (t) => {
  allowed(run(t, { lines: [mode], agent_id: "agent-1" }));
});

test("allows PR creation when flatpaper-mode has never been invoked", (t) => {
  allowed(run(t, { lines: [user("Please open a PR")] }));
});

test("blocks PR creation after a flatpaper-mode slash command", (t) => {
  const { status, stderr } = run(t, { lines: [user("<command-name>/flatpaper-stack:flatpaper-mode</command-name>")] });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /missing .*deslop, no-comments, technical-writing, unslop/i);
});

for (const command of [
  "gh pr new",
  "gh -R owner/repo pr create",
  "gh --repo owner/repo pr new",
  "gh --repo=owner/repo pr create",
  "env FOO=1 gh pr create",
  "/opt/homebrew/bin/gh pr create",
  "if gh pr create; then :; fi",
  "cat > pr.md <<'EOF'\nThis doesn't break\nEOF\ngh pr create --body-file pr.md",
  'git commit -m "Mention gh pr create"',
]) {
  test(`blocks ${JSON.stringify(command)} while flatpaper-mode is active`, (t) => {
    const { status, stderr } = run(t, { lines: [mode], command, agent_id: null });
    assert.equal(status, 2, stderr);
  });
}

test("ignores unrelated commands while flatpaper-mode is active", (t) => {
  for (const command of ["gh pr view", "gh -R owner/repo pr list", "gh pr created-list", "git commit -F message.txt"]) {
    allowed(run(t, { lines: [mode], command }));
  }
});

test("allows PR creation with the gate switched off", (t) => {
  allowed(run(t, { lines: [mode], off: true }));
});

test("fails open when the input or transcript cannot be read", (t) => {
  allowed(run(t));
  allowed(run(t, { malformedInput: "{invalid" }));
});

test("fails open without waiting for a named pipe", (t) => {
  allowed(run(t, { fifo: true }));
});

test("Codex blocks PR creation and names missing skills with Codex invocation syntax", (t) => {
  const quotedMention = { type: "response_item", payload: { type: "message", role: "user", content: [
    { type: "input_text", text: "The docs mention $flatpaper-stack:no-comments." },
  ] } };
  const { status, stderr } = run(t, { codex: true, command: "gh pr new", lines: [
    loadedSkill("flatpaper-mode"), loadedSkill("deslop"), quotedMention,
    ...skillRead("technical-writing", 1), skillRead("unslop")[0],
  ] });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /missing .*\$flatpaper-stack:no-comments, \$flatpaper-stack:technical-writing, \$flatpaper-stack:unslop/);
  assert.doesNotMatch(stderr, /deslop/);
});

test("Codex allows PR creation with loaded skills and completed skill reads", (t) => {
  allowed(run(t, { codex: true, lines: [
    ...skillRead("flatpaper-mode", 0, { cmd: "nl -ba ./skills/flatpaper-mode/SKILL.md", workdir: cachePlugin }),
    loadedSkill("deslop"), ...skillRead("no-comments", 0, { cmd: "nl ./skills/no-comments/SKILL.md", workdir: cachePlugin }),
    loadedSkill("technical-writing"), ...skillRead("unslop"),
  ] }));
});

test("Codex PR gate counts completed shell reads at the SessionStart root", (t) => {
  const plugin = "/fixture/custom flatpaper";
  const shellRead = (name, exitCode = 0) => skillRead(name, exitCode, {
    tool: "shell", command: ["bash", "-lc", `nl -ba './skills/${name}/SKILL.md'`], workdir: plugin,
  });
  const lines = [sessionStartRoot(plugin), ...shellRead("flatpaper-mode"), ...shellRead("deslop"),
    ...shellRead("no-comments"), ...shellRead("technical-writing")];
  const command = "gh -R owner/repo pr create";
  const { status, stderr } = run(t, { codex: true, command, lines: [...lines, ...shellRead("unslop", 1)] });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /missing .*\$flatpaper-stack:unslop\./);
  allowed(run(t, { codex: true, command, lines: [...lines, ...shellRead("unslop")] }));
});

test("Codex native subagent, inactive session, and gate switch are exempt", (t) => {
  const lines = [loadedSkill("flatpaper-mode")];
  allowed(run(t, { codex: true, lines, agent_id: "child-thread" }));
  allowed(run(t, { codex: true, lines: [loadedSkill("deslop")] }));
  allowed(run(t, { codex: true, lines, off: true }));
});


test("Codex PR gate ignores repository skill reads for activation and passes", (t) => {
  const source = (name) => skillRead(name, 0, { cmd: `nl -ba ./skills/${name}/SKILL.md` });
  allowed(run(t, { codex: true, lines: source("flatpaper-mode") }));
  const { status, stderr } = run(t, { codex: true, lines: [loadedSkill("flatpaper-mode"),
    ...source("deslop"), loadedSkill("no-comments"), loadedSkill("technical-writing"), loadedSkill("unslop"),
  ] });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /missing .*\$flatpaper-stack:deslop/);
});

test("Codex PR gate recognizes both cmd and interactive stdin", (t) => {
  for (const [tool, toolInput] of [["Bash", { cmd: create }], ["write_stdin", { chars: `${create}\n` }],
    ["write_stdin", { chars: "echo hi\rgh -R owner/repo pr new\r" }]]) {
    const { status, stderr } = run(t, { codex: true, tool, toolInput, lines: [loadedSkill("flatpaper-mode")] });
    assert.equal(status, 2, stderr);
  }
});
