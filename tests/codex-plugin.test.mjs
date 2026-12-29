import { test } from "node:test";
import assert from "node:assert/strict";
import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

test("Codex and Claude Code package the same version of flatpaper-stack", () => {
  const claude = JSON.parse(read(".claude-plugin/plugin.json"));
  const codex = JSON.parse(read(".codex-plugin/plugin.json"));
  assert.equal(codex.name, claude.name);
  assert.match(codex.version, /^\d+\.\d+\.\d+$/);
  assert.equal(codex.version, claude.version);
  assert.ok(statSync(join(root, codex.skills, "flatpaper-mode/SKILL.md")).isFile());
});

test("the Codex plugin registers an executable SessionStart hook", () => {
  const { hooks: hookPath } = JSON.parse(read(".codex-plugin/plugin.json"));
  const { hooks } = JSON.parse(read(hookPath));
  assert.equal(hooks.SessionStart.length, 1);
  const [{ matcher, hooks: commands }] = hooks.SessionStart;
  assert.equal(commands.length, 1);
  const [{ type, command }] = commands;
  assert.equal(type, "command");
  const script = /^"\$\{CLAUDE_PLUGIN_ROOT\}\/(hooks\/[^"/]+)" codex$/.exec(command);
  assert.ok(script, `Invalid Codex SessionStart command: ${command}`);
  accessSync(join(root, script[1]), constants.X_OK);
  for (const source of ["startup", "resume", "clear", "compact", "fork"]) {
    assert.match(source, new RegExp(`^(?:${matcher})$`));
  }
});

test("flatpaper-mode points Codex sessions to its tool mapping", () => {
  const skill = "skills/flatpaper-mode";
  const mapping = "references/codex-tools.md";
  assert.match(read(`${skill}/SKILL.md`), /On Codex, read \[.+\]\(references\/codex-tools\.md\) first\./);
  assert.ok(statSync(join(root, skill, mapping)).isFile());
});

test("only skills marked disable-model-invocation opt out of implicit Codex invocation", () => {
  const skills = readdirSync(join(root, "skills"), { withFileTypes: true });
  const expected = [];
  const actual = [];
  for (const { name } of skills.filter((entry) => entry.isDirectory())) {
    const skill = `skills/${name}/SKILL.md`;
    if (!existsSync(join(root, skill))) continue;
    const [, frontmatter] = read(skill).split(/^---\r?$/m);
    if (/^disable-model-invocation:\s*true\s*$/m.test(frontmatter)) expected.push(name);
    const path = `skills/${name}/agents/openai.yaml`;
    if (!existsSync(join(root, path))) continue;
    actual.push(name);
    assert.equal(read(path), "policy:\n  allow_implicit_invocation: false\n", path);
  }
  assert.deepEqual(actual.sort(), expected.sort());
});

test("the Codex plugin registers both guards on the expected hook names", () => {
  const { hooks: hookPath } = JSON.parse(read(".codex-plugin/plugin.json"));
  const { hooks } = JSON.parse(read(hookPath));
  for (const { hooks: handlers } of hooks.PreToolUse) {
    for (const handler of handlers) {
      assert.equal(handler.timeout, 5);
      assert.equal(Object.hasOwn(handler, "timeoutSec"), false);
    }
  }
  for (const [name, expected] of [
    ["Bash", ["pr-gate", "delegation-guard"]],
    ["apply_patch", ["delegation-guard"]],
    ["spawn_agent", ["delegation-guard"]],
    ["collaborationspawn_agent", ["delegation-guard"]],
    ["multi_agent_v1spawn_agent", ["delegation-guard"]],
    ["any_prefixspawn_agent", ["delegation-guard"]],
    ["spawn_agent_return", []],
    ["write_stdin", ["pr-gate", "delegation-guard"]],
  ]) {
    const commands = hooks.PreToolUse.filter(({ matcher }) => new RegExp(`^(?:${matcher})$`).test(name))
      .flatMap((group) => group.hooks.map(({ command }) => command));
    assert.deepEqual(commands, expected.map((hook) => `node "\${CLAUDE_PLUGIN_ROOT}/hooks/${hook}.mjs"`));
  }
});
