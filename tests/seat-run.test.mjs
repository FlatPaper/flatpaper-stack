import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const script = fileURLToPath(new URL("../scripts/seat/seat-run.mjs", import.meta.url));
const usage = "Usage: seat-run.mjs <provider> <cwd> <model|default> <effort> <prompt-file> [read-only] [--agent <path>] (providers: codex, claude)\n";
const brief = "Inspect the project.\n";
const answer = "Final answer.\n";

function fixture(t, { emptyRuns = 0, promptName = "brief draft.md", stderr = "Codex stderr\n", claudeRuns } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "flatpaper-seat-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "bin");
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, "node"));
  const fake = join(bin, "codex");
  const record = join(home, "calls.jsonl");
  writeFileSync(fake, `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const record = ${JSON.stringify(record)};
const runs = existsSync(record) ? readFileSync(record, "utf8").trim().split("\\n").length : 0;
const argv = process.argv.slice(2);
appendFileSync(record, JSON.stringify({ argv, stdin: readFileSync(0, "utf8"),
  guards: [process.env.FLATPAPER_DELEGATION_GUARD, process.env.FLATPAPER_PR_GATE] }) + "\\n");
console.log("Codex stdout");
writeFileSync(2, ${JSON.stringify(stderr)});
if (runs >= ${emptyRuns}) writeFileSync(argv[argv.indexOf("-o") + 1], ${JSON.stringify(answer)});
else if (runs === 0) writeFileSync(argv[argv.indexOf("-o") + 1], " \\n");
`, { mode: 0o755 });
  if (claudeRuns) writeFileSync(join(bin, "claude"), `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const record = ${JSON.stringify(record)};
const runs = existsSync(record) ? readFileSync(record, "utf8").trim().split("\\n").length : 0;
const argv = process.argv.slice(2);
const keys = ["CLAUDECODE", "CLAUDE_PID", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS", "CLAUDE_CODE_EXECPATH",
  "CLAUDE_PLUGIN_DATA", "CLAUDE_PLUGIN_ROOT", "CLAUDE_CODE_USE_BEDROCK", "FLATPAPER_DELEGATION_GUARD", "FLATPAPER_PR_GATE", "PWD"];
const env = Object.fromEntries(keys.map(key => [key, process.env[key]]));
appendFileSync(record, JSON.stringify({ argv, stdin: readFileSync(0, "utf8"), cwd: process.cwd(), env }) + "\\n");
const { stdout, code = 0 } = ${JSON.stringify(claudeRuns)}[runs];
writeFileSync(2, "Claude stderr\\n");
writeFileSync(1, typeof stdout === "string" ? stdout : JSON.stringify(stdout));
process.exitCode = code;
`, { mode: 0o755 });
  const cwd = join(home, "project.with spaces");
  mkdirSync(cwd);
  const prompt = join(home, promptName);
  writeFileSync(prompt, brief);
  const stem = prompt.replace(/\.[^./]*$/, "");
  const agent = join(home, "agents", "reviewer.md");
  mkdirSync(join(home, "agents"));
  mkdirSync(join(home, ".claude-plugin"));
  writeFileSync(join(home, ".claude-plugin/plugin.json"), "{}");
  writeFileSync(agent, "---\r\nname: reviewer\r\n---\r\n\r\n# Reviewer\r\nRead ${CLAUDE_PLUGIN_ROOT}/instructions.md.\r\n");
  const args = ["codex", cwd, "gpt-test", "high", prompt];
  const options = { env: { ...process.env, HOME: home, PATH: bin, CLAUDE_PLUGIN_ROOT: "/caller/plugin" }, encoding: "utf8", cwd: home, timeout: 5000 };
  const run = (argv = args) => {
    const result = spawnSync(script, argv, options);
    assert.ifError(result.error);
    return result;
  };
  const calls = () => existsSync(record) ? readFileSync(record, "utf8").trimEnd().split("\n").map(line => JSON.parse(line)) : [];
  return { home, fake, cwd, prompt, stem, agent, args, options, run, calls, log: `${stem}.seat.log` };
}

for (const [mode, model] of [["workspace-write", "gpt-test"], ["read-only", "gpt-test"], ["workspace-write", "default"], ["read-only", "default"]]) {
  test(`Codex receives the exact argv and prompt in ${mode} with model ${model}`, (t) => {
    const f = fixture(t);
    const extra = mode === "read-only" ? ["read-only"] : [];
    const result = f.run(["codex", f.cwd, model, "high", f.prompt, ...extra]);
    assert.equal(result.status, 0, result.stderr);
    const answerFile = `${f.stem}.answer.md`;
    assert.deepEqual(f.calls(), [{
      argv: ["exec", "-c", 'approval_policy="never"', "-C", f.cwd, "--skip-git-repo-check", "-s", mode, "--effort", "high", ...(model === "default" ? [] : ["-m", model]), "-o", answerFile, "-"],
      stdin: brief,
      guards: ["off", "off"],
    }]);
    assert.equal(readFileSync(`${f.stem}.prompt.md`, "utf8"), brief);
    assert.equal(readFileSync(answerFile, "utf8"), answer);
    assert.equal(result.stdout, answer);
    assert.equal(result.stderr, `seat progress log: ${f.log}\n`);
  });
}

for (const readOnlyFirst of [true, false]) {
  test(`--agent resolves caller-relative paths and expands only the agent body (read-only first: ${readOnlyFirst})`, (t) => {
    const f = fixture(t, { promptName: "brief" });
    const verbatim = "Inspect the project.\r\nKeep ${CLAUDE_PLUGIN_ROOT} literally.";
    writeFileSync(f.prompt, verbatim);
    const agent = ["--agent", "agents/reviewer.md"];
    const extra = readOnlyFirst ? ["read-only", ...agent] : [...agent, "read-only"];
    const result = f.run([...f.args.slice(0, 4), "brief", ...extra]);
    assert.equal(result.status, 0, result.stderr);
    const expected = `# Reviewer\r\nRead ${f.home}/instructions.md.\r\n\n---\n${verbatim}`;
    assert.equal(f.calls()[0].stdin, expected);
    assert.equal(readFileSync(`${f.stem}.reviewer.prompt.md`, "utf8"), expected);
    assert.equal(readFileSync(`${f.stem}.reviewer.answer.md`, "utf8"), answer);
    assert.equal(readFileSync(f.prompt, "utf8"), verbatim);
    assert.equal(result.stderr, `seat progress log: ${f.log}\n`);
  });
}

test("agent expansion uses the nearest owning plugin", (t) => {
  const f = fixture(t);
  const owner = join(f.home, "agents");
  mkdirSync(join(owner, ".claude-plugin"));
  writeFileSync(join(owner, ".claude-plugin/plugin.json"), "{}");
  const result = f.run([...f.args, "--agent", f.agent]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.calls()[0].stdin, `# Reviewer\r\nRead ${owner}/instructions.md.\r\n\n---\n${brief}`);
});

test("an agent placeholder without an owning plugin exits 2", (t) => {
  const f = fixture(t);
  rmSync(join(f.home, ".claude-plugin"), { recursive: true });
  const result = f.run([...f.args, "--agent", f.agent]);
  assert.deepEqual([result.status, result.stdout, result.stderr], [2, "", `error: no owning plugin root for agent file: ${f.agent}\n`]);
  assert.deepEqual(f.calls(), []);
});

test("the seat log appends child stdout and stderr and keeps lifecycle markers on separate lines", (t) => {
  const f = fixture(t, { stderr: "partial progress" });
  writeFileSync(f.log, "previous progress");
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(f.log, "utf8"), "previous progress\n[seat] start provider=codex model=gpt-test effort=high mode=write\nCodex stdout\npartial progress\n[seat] end status=completed exit=0\n");
});

for (const emptyRuns of [1, 2]) {
  test(`empty answers retry once and ${emptyRuns === 1 ? "return the retry's answer" : "exit 3 when both attempts are empty"}`, (t) => {
    const f = fixture(t, { emptyRuns });
    const result = f.run();
    assert.equal(result.status, emptyRuns === 1 ? 0 : 3, result.stderr);
    assert.equal(result.stdout, emptyRuns === 1 ? answer : "");
    assert.deepEqual(f.calls().map(call => call.stdin), [brief, brief]);
    const log = readFileSync(f.log, "utf8");
    assert.match(log, /\[seat\] empty answer; retrying once\n/);
    if (emptyRuns === 2) {
      assert.match(result.stderr, /error: the provider returned no answer twice\n$/);
      assert.match(log, /\[seat\] end status=failed exit=3 reason=empty-answer\n$/);
    }
  });
}

test("Codex reads the prompt to EOF while the caller's stdin stays open", { timeout: 5000 }, async (t) => {
  const f = fixture(t);
  const child = spawn(script, f.args, { ...f.options, stdio: ["pipe", "pipe", "pipe"] });
  t.after(() => child.kill("SIGKILL"));
  child.stdout.resume();
  child.stderr.resume();
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  assert.equal(code, 0);
  assert.equal(child.stdin.writableEnded, false);
  assert.equal(f.calls()[0].stdin, brief);
});

test("a failing Codex process passes through its exit code, is not retried, and cannot return a stale answer", (t) => {
  const f = fixture(t);
  writeFileSync(f.fake, "#!/usr/bin/env node\nprocess.exit(37);\n");
  writeFileSync(`${f.stem}.answer.md`, "Stale answer.\n");
  const result = f.run();
  assert.equal(result.status, 37);
  assert.equal(result.stdout, "");
  const log = readFileSync(f.log, "utf8");
  assert.doesNotMatch(log, /retrying once/);
  assert.match(log, /\[seat\] end status=failed exit=37\n$/);
});

test("invalid providers, missing arguments, and bad options exit 2 before starting Codex", (t) => {
  const f = fixture(t);
  for (const argv of [
    ...["gemini", "toString", "__proto__", ""].map(provider => [provider, ...f.args.slice(1)]),
    f.args.slice(0, 4),
    ...[["--agent"], ["--background"], ["read-only", "read-only"], ["--agent", f.agent, "--agent", f.agent]].map(extra => [...f.args, ...extra]),
  ]) {
    const result = f.run(argv);
    assert.deepEqual([result.status, result.stdout, result.stderr], [2, "", usage]);
  }
  assert.deepEqual(f.calls(), []);
});

test("missing cwd and agent paths exit 2 and name the path", (t) => {
  const f = fixture(t);
  const missing = join(f.home, "missing path");
  for (const [argv, detail] of [
    [["codex", missing, ...f.args.slice(2)], "cwd not found"],
    [[...f.args, "--agent", missing], "agent file not found"],
  ]) {
    const result = f.run(argv);
    assert.deepEqual([result.status, result.stdout, result.stderr], [2, "", `error: ${detail}: ${missing}\n`]);
  }
  assert.deepEqual(f.calls(), []);
});

test("a missing Codex CLI records a failed end marker", (t) => {
  const f = fixture(t);
  rmSync(f.fake);
  const result = f.run();
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /spawn codex ENOENT/);
  assert.match(readFileSync(f.log, "utf8"), /\[seat\] end status=failed exit=1\n$/);
});

test("SIGTERM reaches Codex and its exit is logged", { timeout: 10000 }, async (t) => {
  const f = fixture(t);
  const ready = join(f.home, "ready");
  writeFileSync(f.fake, `#!/usr/bin/env node
process.on("SIGTERM", () => process.exit(42));
require("node:fs").writeFileSync(${JSON.stringify(ready)}, String(process.pid));
setInterval(() => {}, 1000);
`);
  const child = spawn(process.execPath, [script, ...f.args], { ...f.options, timeout: undefined });
  t.after(() => child.kill("SIGKILL"));
  const closed = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  for (let tries = 0; !existsSync(ready); tries++) {
    assert.ok(tries < 300, "Codex did not start");
    await pause(10);
  }
  const pid = Number(readFileSync(ready, "utf8"));
  t.after(() => {
    if (child.exitCode === null) {
      try { process.kill(pid, "SIGKILL"); } catch {}
    }
  });
  child.kill("SIGTERM");
  assert.equal(await closed, 42);
  assert.match(readFileSync(f.log, "utf8"), /\[seat\] end status=failed exit=42\n$/);
});

for (const [mode, model, effort] of [["read-only", "sonnet", "xhigh"], ["write", "default", "max"]]) {
  test(`Claude receives the prompt, cwd, and permissions in ${mode} with model ${model}`, (t) => {
    const response = { is_error: false, result: answer };
    const f = fixture(t, { claudeRuns: [{ stdout: response }] });
    Object.assign(f.options.env, {
      CLAUDECODE: "1", CLAUDE_PID: "123", CLAUDE_CODE_ENTRYPOINT: "sdk",
      CLAUDE_CODE_SESSION_ID: "parent-session", CLAUDE_CODE_CHILD_SESSION: "1",
      CLAUDE_CODE_MESSAGING_TOKEN: "test-token", CLAUDE_CODE_USE_BEDROCK: "1",
      CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS: "1", CLAUDE_CODE_EXECPATH: "/caller/claude",
      CLAUDE_PLUGIN_DATA: "/caller/plugin-data",
      FLATPAPER_DELEGATION_GUARD: "on", FLATPAPER_PR_GATE: "on", PWD: f.home,
    });
    const result = f.run(["claude", "project.with spaces", model, effort, "brief draft.md", "--agent", "agents/reviewer.md",
      ...(mode === "read-only" ? ["read-only"] : [])]);
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, answer, `seat progress log: ${f.log}\n`]);
    assert.deepEqual(f.calls(), [{
      argv: ["-p", "--output-format", "json", "--effort", effort, "--no-session-persistence",
        ...(model === "default" ? [] : ["--model", model]), "--permission-prompts", "none",
        ...(mode === "read-only" ? ["--permission-mode", "plan", "--disallowed-tools", "Edit,Write,NotebookEdit"] :
          ["--permission-mode", "acceptEdits", "--allowed-tools", "Bash,Read,Grep,Glob", "--settings",
            JSON.stringify({
              sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false },
              permissions: { blockWritesOutsideWorkingDirectories: true },
            })])],
      stdin: `# Reviewer\r\nRead ${f.home}/instructions.md.\r\n\n---\n${brief}`,
      cwd: f.cwd,
      env: { CLAUDE_CODE_USE_BEDROCK: "1", FLATPAPER_DELEGATION_GUARD: "off", FLATPAPER_PR_GATE: "off", PWD: f.cwd },
    }]);
    const log = readFileSync(f.log, "utf8");
    assert.ok(log.includes("Claude stderr\n"));
    assert.ok(log.includes(`${JSON.stringify(response)}\n[seat] end status=completed exit=0\n`));
  });
}

for (const expected of [answer, ""]) {
  test(`Claude retries a blank success once and ${expected ? "returns the answer" : "exits 3 after a second blank success"}`, (t) => {
    const first = { is_error: false, result: " \n" };
    const f = fixture(t, { claudeRuns: [{ stdout: first }, { stdout: { is_error: false, result: expected } }] });
    const result = f.run(["claude", ...f.args.slice(1)]);
    assert.deepEqual([result.status, result.stdout], [expected ? 0 : 3, expected]);
    assert.deepEqual(f.calls().map(call => call.stdin), [brief, brief]);
    const log = readFileSync(f.log, "utf8");
    assert.ok(log.includes(`${JSON.stringify(first)}\n[seat] empty answer; retrying once\n`));
    if (!expected) assert.match(log, /\[seat\] end status=failed exit=3 reason=empty-answer\n$/);
  });
}

for (const code of [0, 37]) {
  test(`Claude error envelopes exit 1 without retrying after child exit ${code}`, (t) => {
    const response = { is_error: true, subtype: "error_during_execution", result: "Provider error" };
    const f = fixture(t, { claudeRuns: [{ stdout: response, code }] });
    const result = f.run(["claude", ...f.args.slice(1)]);
    assert.deepEqual([result.status, result.stdout], [1, ""]);
    assert.match(result.stderr, /error_during_execution\nProvider error\n/);
    assert.equal(f.calls().length, 1);
    const log = readFileSync(f.log, "utf8");
    assert.ok(log.includes(`${JSON.stringify(response)}\n[seat] end status=failed exit=1\n`));
  });
}

for (const [label, stdout, code, expected] of [
  ["a missing result", { is_error: false }, 0, 1],
  ["a missing success marker", { result: " " }, 0, 1],
  ["malformed JSON", "Invalid JSON", 0, 1],
  ["a nonzero child exit without an envelope", "", 37, 37],
  ["a blank success with a nonzero child exit", { is_error: false, result: "" }, 37, 37],
]) {
  test(`Claude does not retry ${label}`, (t) => {
    const f = fixture(t, { claudeRuns: [{ stdout, code }] });
    const result = f.run(["claude", ...f.args.slice(1)]);
    assert.deepEqual([result.status, result.stdout], [expected, ""]);
    assert.equal(f.calls().length, 1);
  });
}

test("Claude reports an error envelope from the one permitted retry", (t) => {
  const f = fixture(t, { claudeRuns: [
    { stdout: { is_error: false, result: "" } },
    { stdout: { is_error: true, subtype: "error_during_execution", result: "Retry failed" } },
  ] });
  const result = f.run(["claude", ...f.args.slice(1)]);
  assert.deepEqual([result.status, result.stdout], [1, ""]);
  assert.match(result.stderr, /error_during_execution\nRetry failed\n/);
  assert.equal(f.calls().length, 2);
});
