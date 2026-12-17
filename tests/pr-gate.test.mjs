import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hook = fileURLToPath(new URL("../hooks/pr-gate.mjs", import.meta.url));
const create = "gh pr create --body-file pr.md";
const skill = (name) => ({ type: "tool_use", name: "Skill", input: { skill: name } });
const read = (path) => ({ type: "tool_use", name: "Read", input: { file_path: path } });
const assistant = (...content) => ({ type: "assistant", message: { content } });
const user = (content) => ({ type: "user", message: { content } });

function run(t, { lines, command = create, off, malformedInput, fifo } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "flatpaper-pr-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const transcript_path = join(dir, "transcript.jsonl");
  if (lines) writeFileSync(transcript_path, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  if (fifo) assert.equal(spawnSync("mkfifo", [transcript_path]).status, 0);
  return spawnSync(process.execPath, [hook], {
    input: malformedInput ?? JSON.stringify({ tool_name: "Bash", tool_input: { command }, transcript_path }),
    env: { ...process.env, FLATPAPER_PR_GATE: off ? "off" : "" },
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
    assistant(skill("flatpaper-stack:no-comments"), read("/plugin/skills/deslop/SKILL.md")),
    user("<command-name>/flatpaper-stack:technical-writing</command-name>"),
    user([{ type: "text", text: "<command-name>/unslop</command-name>" }]),
  ] }));
});

test("ignores unrelated commands and quoted command text", (t) => {
  for (const command of ["gh pr view", "gh pr created", 'echo "note && gh pr create"', "git commit -F message.txt"]) {
    allowed(run(t, { lines: [], command }));
  }
});

test("allows PR creation with the gate switched off", (t) => {
  allowed(run(t, { lines: [], off: true }));
});

test("fails open when the input or transcript cannot be read", (t) => {
  allowed(run(t));
  allowed(run(t, { malformedInput: "{invalid" }));
});

test("fails open without waiting for a named pipe", (t) => {
  allowed(run(t, { fifo: true }));
});
