import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const script = fileURLToPath(new URL("../scripts/seat/seat-run.mjs", import.meta.url));
const usage = "Usage: seat-run.mjs <provider> <cwd> <model|default> <effort> <prompt-file> [read-only] [--agent <path>] (providers: codex, claude, agy)\n";
const brief = "Inspect the project.\n";
const answer = "Final answer.\n";

function fixture(t, { emptyRuns = 0, promptName = "brief draft.md", stderr = "Codex stderr\n", claudeRuns, root = tmpdir() } = {}) {
  const home = realpathSync(mkdtempSync(join(root, "flatpaper-seat-")));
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
  test(`Claude receives the prompt, cwd, and permissions in ${mode} with model ${model}${mode === "write" ? " outside Linux" : ""}`, (t) => {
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
    if (mode === "write") {
      const preload = join(f.home, "darwin.mjs");
      writeFileSync(preload, 'Object.defineProperty(process, "platform", { value: "darwin" });\n');
      f.options.env.NODE_OPTIONS = `--import ${preload}`;
    }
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
    const result = f.run(["claude", ...f.args.slice(1), "read-only"]);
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
    const result = f.run(["claude", ...f.args.slice(1), "read-only"]);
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
    const result = f.run(["claude", ...f.args.slice(1), "read-only"]);
    assert.deepEqual([result.status, result.stdout], [expected, ""]);
    assert.equal(f.calls().length, 1);
  });
}

test("Claude reports an error envelope from the one permitted retry", (t) => {
  const f = fixture(t, { claudeRuns: [
    { stdout: { is_error: false, result: "" } },
    { stdout: { is_error: true, subtype: "error_during_execution", result: "Retry failed" } },
  ] });
  const result = f.run(["claude", ...f.args.slice(1), "read-only"]);
  assert.deepEqual([result.status, result.stdout], [1, ""]);
  assert.match(result.stderr, /error_during_execution\nRetry failed\n/);
  assert.equal(f.calls().length, 2);
});

const success = { status: "SUCCESS", response: answer, denied_actions: null };
const wallMissing = spawnSync("bwrap", ["--ro-bind", "/", "/", "--overlay-src", "/etc", "--tmp-overlay", "/etc", "true"], { encoding: "utf8" });
const walled = { skip: wallMissing.status !== 0 && `bubblewrap 0.11 cannot start here: ${wallMissing.error?.message ?? wallMissing.stderr}`, timeout: 20000 };

// The wall replaces /tmp, so only a home outside it shows whether the rest of the host is read-only.
function walledFixture(t) {
  const f = fixture(t, { root: "/var/tmp" });
  mkdirSync(join(f.home, "briefs"));
  renameSync(f.prompt, join(f.home, "briefs/brief draft.md"));
  f.prompt = f.args[4] = join(f.home, "briefs/brief draft.md");
  f.stem = f.prompt.slice(0, -".md".length);
  f.log = `${f.stem}.seat.log`;
  return f;
}

function agyFixture(t, runs) {
  const f = walledFixture(t);
  const bin = join(f.home, "bin");
  for (const command of ["bwrap", "git"]) {
    const { stdout } = spawnSync("/bin/sh", ["-c", `command -v ${command}`], { encoding: "utf8" });
    if (stdout) symlinkSync(stdout.trim(), join(bin, command));
  }
  const state = join(f.home, ".gemini/antigravity-cli");
  mkdirSync(join(state, "bin"), { recursive: true });
  mkdirSync(join(f.home, ".gemini/config"));
  mkdirSync(join(f.home, ".cache"));
  for (const file of ["settings.json", "statusline.sh", "bin/agentapi"]) writeFileSync(join(state, file), "original");
  writeFileSync(join(f.home, ".gemini/config/config.json"), "original");
  writeFileSync(join(bin, "agy"), `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const { spawn, spawnSync } = require("node:child_process");
const { connect } = require("node:net");
const runs = existsSync(${JSON.stringify(f.log)}) ? readFileSync(${JSON.stringify(f.log)}, "utf8").split("\\n").filter(line => line.startsWith("call ")).length : 0;
const { stdout, code = 0, writes = [], sockets = [], git = [], daemon, hang } = ${JSON.stringify(runs)}[runs];
const attempt = action => { try { action(); return true; } catch { return false; } };
const reach = path => new Promise(done => connect(path).on("connect", () => done(true)).on("error", () => done(false)));
(async () => {
  const call = { argv: process.argv.slice(2), stdin: readFileSync(0, "utf8"), cwd: process.cwd(),
    guards: [process.env.FLATPAPER_DELEGATION_GUARD, process.env.FLATPAPER_PR_GATE],
    wrote: writes.filter(path => attempt(() => appendFileSync(path, "escaped"))), reached: [],
    git: git.map(args => { const { status, stdout } = spawnSync("git", args, { encoding: "utf8" }); return [status, stdout]; }) };
  for (const path of sockets) if (await reach(path)) call.reached.push(path);
  if (daemon) spawn(process.execPath, ["-e", "setInterval(() => require('node:fs').appendFileSync('beat', '.'), 20)"], { detached: true, stdio: "ignore" }).unref();
  writeFileSync(2, "call " + JSON.stringify(call) + "\\n");
  if (hang) return setInterval(() => {}, 1000);
  if (daemon) while (!existsSync("beat")) await new Promise(done => setTimeout(done, 10));
  writeFileSync(1, typeof stdout === "string" ? stdout : JSON.stringify(stdout));
  process.exitCode = code;
})();
`, { mode: 0o755 });
  f.args[0] = "agy";
  f.calls = () => existsSync(f.log) ? readFileSync(f.log, "utf8").split("\n").filter(line => line.startsWith("call ")).map(line => JSON.parse(line.slice(5))) : [];
  return f;
}

function snapshot(root) {
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && !/\.(seat\.log|prompt\.md)$/.test(entry.name));
  return Object.fromEntries(files.map(entry => join(entry.parentPath, entry.name)).sort().map(path => [path, readFileSync(path, "utf8")]));
}

const git = (cwd, ...args) => {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const settingsFor = {
  write: { toolPermission: "proceed-in-sandbox" },
  "read-only": { toolPermission: "proceed-in-sandbox", permissions: { allow: ["read_file(*)"], deny: ["write_file(*)"] } },
};

for (const [mode, model] of [["write", "gemini-test"], ["read-only", "default"]]) {
  test(`agy runs in the workspace in ${mode} with model ${model}`, walled, (t) => {
    const f = agyFixture(t, [{ stdout: success }]);
    const result = f.run(["agy", f.cwd, model, "low", f.prompt, ...(mode === "read-only" ? [mode] : [])]);
    assert.deepEqual([result.status, result.stdout], [0, answer], result.stderr);
    const [{ argv, stdin, cwd, guards }] = f.calls();
    assert.deepEqual(argv.slice(0, -1), ["--no-server", "--output-format", "json", "--effort", "low",
      ...(model === "default" ? [] : ["--model", model]), "--mode", "accept-edits", "--sandbox", "--settings"]);
    assert.deepEqual(JSON.parse(argv.at(-1)), settingsFor[mode]);
    assert.deepEqual([cwd, guards], [f.cwd, ["off", "off"]]);
    assert.ok(stdin.startsWith("Never bypass the sandbox.") && stdin.endsWith(`\n\n${brief}`), stdin);
    assert.equal(stdin.includes("leave your changes uncommitted"), mode === "write");
    assert.match(readFileSync(f.log, "utf8"), new RegExp(`\\[seat\\] start provider=agy model=${model} effort=low mode=${mode}\n`));
  });

  test(`a ${mode} agy process cannot change host files or reach host sockets`, walled, async (t) => {
    const elsewhere = realpathSync(mkdtempSync("/tmp/flatpaper-agy-"));
    t.after(() => rmSync(elsewhere, { recursive: true, force: true }));
    const run = { stdout: success };
    const f = agyFixture(t, [run]);
    git(f.cwd, "init", "-q");
    mkdirSync(join(f.home, "sibling"));
    writeFileSync(join(elsewhere, "existing"), "original");
    const state = join(f.home, ".gemini/antigravity-cli");
    const plugin = join(dirname(script), "escaped");
    t.after(() => rmSync(plugin, { force: true }));
    run.sockets = [join(f.home, "host.sock"), join(elsewhere, "host.sock")];
    run.writes = [
      ...["new", ".git/config", ".git/hooks/post-checkout"].map(name => join(f.cwd, name)),
      ...["sibling/new", ".bashrc", ".cache/new", ".gemini/AGENTS.md", ".gemini/config/config.json", ".gemini/config/hooks.json"].map(name => join(f.home, name)),
      ...["settings.json", "statusline.sh", "bin/agentapi", "new"].map(name => join(state, name)),
      f.prompt, "/proc/self/fd/0", join(elsewhere, "existing"), "/tmp/flatpaper-agy-escaped", plugin,
    ];
    let connections = 0;
    for (const path of run.sockets) {
      const server = createServer(socket => { connections++; socket.destroy(); });
      await new Promise(ready => server.listen(path, ready));
      t.after(() => server.close());
    }
    const fake = join(f.home, "bin/agy");
    writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: success }]), JSON.stringify([run])));

    const before = [snapshot(f.home), snapshot(elsewhere)];
    const result = f.run([...f.args, ...(mode === "read-only" ? [mode] : [])]);
    assert.deepEqual([result.status, result.stdout], [0, answer], result.stderr);
    const [{ wrote, reached }] = f.calls();
    assert.ok(wrote.includes(join(state, "new")) && wrote.includes("/tmp/flatpaper-agy-escaped"), "agy needs private state and temp folders");
    assert.ok(!wrote.includes(join(f.home, "sibling/new")), "the host outside the workspace is read-only");
    const created = mode === "write" ? { [join(f.cwd, "new")]: "escaped" } : {};
    assert.deepEqual([snapshot(f.home), snapshot(elsewhere)], [{ ...before[0], ...created }, before[1]]);
    assert.deepEqual([existsSync(plugin), existsSync("/tmp/flatpaper-agy-escaped")], [false, false]);
    assert.doesNotMatch(readFileSync(`${f.stem}.prompt.md`, "utf8"), /escaped/);
    await pause(20);
    assert.deepEqual([reached, connections], [[], 0]);
  });
}

test("a write seat in a linked worktree can use git but cannot commit", walled, (t) => {
  const root = realpathSync(mkdtempSync("/tmp/flatpaper-agy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [main, tree] = [join(root, "main"), join(root, "tree")];
  mkdirSync(main);
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "first");
  git(main, "worktree", "add", "-q", tree);
  const f = agyFixture(t, [{ stdout: success, writes: [join(tree, "made"), join(tree, ".git"), join(main, ".git/config")],
    git: [["log", "--format=%s"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "second"]] }]);
  const result = f.run(["agy", tree, "default", "low", f.prompt]);
  assert.equal(result.status, 0, result.stderr);
  const [{ wrote, git: [log, commit] }] = f.calls();
  assert.deepEqual([wrote, log], [[join(tree, "made")], [0, "first\n"]]);
  assert.notEqual(commit[0], 0);
  assert.equal(git(tree, "log", "--format=%s"), "first\n");
});

test("agy does not leave a background process behind", walled, async (t) => {
  const f = agyFixture(t, [{ stdout: success, daemon: true }]);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const beats = readFileSync(join(f.cwd, "beat"), "utf8");
  await pause(200);
  assert.equal(readFileSync(join(f.cwd, "beat"), "utf8"), beats);
});

test("SIGTERM stops everything inside the wall and is logged", walled, async (t) => {
  const f = agyFixture(t, [{ daemon: true, hang: true }]);
  const child = spawn(process.execPath, [script, ...f.args], { ...f.options, timeout: undefined });
  t.after(() => child.kill("SIGKILL"));
  const closed = new Promise(resolve => child.once("close", resolve));
  for (let tries = 0; !existsSync(join(f.cwd, "beat")); tries++) {
    assert.ok(tries < 500, "agy did not start");
    await pause(10);
  }
  child.kill("SIGTERM");
  assert.equal(await closed, 143);
  const beats = readFileSync(join(f.cwd, "beat"), "utf8");
  await pause(200);
  assert.equal(readFileSync(join(f.cwd, "beat"), "utf8"), beats);
  assert.match(readFileSync(f.log, "utf8"), /\[seat\] end status=failed exit=143\n$/);
});

test("agy retries a blank answer once with the same prompt", walled, (t) => {
  const f = agyFixture(t, [{ stdout: { ...success, response: "" } }, { stdout: success }]);
  const result = f.run();
  assert.deepEqual([result.status, result.stdout], [0, answer], result.stderr);
  const [first, retry] = f.calls();
  assert.equal(retry.stdin, first.stdin);
});

const denied_actions = [{ action: "command(curl)", display_name: "Run command" }];

for (const [label, run, status, stderr] of [
  ["an error envelope", { stdout: { status: "ERROR", response: "", error: "quota exhausted" }, code: 1 }, 1, /Antigravity returned an error\nquota exhausted\n/],
  ["denied actions", { stdout: { ...success, response: "", denied_actions } }, 1, /denied: Run command \(command\(curl\)\)\n$/],
  ["denied actions with an answer", { stdout: { ...success, response: "Half a review.\n", denied_actions } }, 1, /denied: Run command \(command\(curl\)\)\nPartial response:\nHalf a review\.\n/],
  ["a nonzero exit without an envelope", { stdout: "", code: 37 }, 37, /./],
]) {
  test(`agy fails without a retry on ${label}`, walled, (t) => {
    const f = agyFixture(t, [run]);
    const result = f.run();
    assert.deepEqual([result.status, result.stdout], [status, ""]);
    assert.match(result.stderr, stderr);
    assert.equal(f.calls().length, 1);
    assert.match(readFileSync(f.log, "utf8"), new RegExp(`\\[seat\\] end status=failed exit=${status}\n$`));
  });
}

test("agy refuses to write to a workspace that overlaps its own configuration", (t) => {
  const f = agyFixture(t, [{ stdout: success }]);
  const link = join(f.home, "link");
  symlinkSync(join(f.home, ".gemini/config"), link);
  for (const workspace of [f.home, link]) {
    const result = f.run(["agy", workspace, "default", "low", f.prompt]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /cannot write to a workspace that overlaps/);
  }
  assert.deepEqual(f.calls(), []);
});

const hour = 3_600_000;
const login = (name, expiresIn) => JSON.stringify({ claudeAiOauth: {
  accessToken: `access-${name}`, refreshToken: `refresh-${name}`, expiresAt: Date.now() + expiresIn } });
const reversed = text => [...text].reverse().join("");

/** `renewal` is the credentials file the stub leaves behind when it runs outside the wall. */
function claudeFixture(t, runs, { credentials = login("old", hour), renewal } = {}) {
  const f = walledFixture(t);
  const bin = join(f.home, "bin");
  for (const command of ["bwrap", "git"]) {
    const { stdout } = spawnSync("/bin/sh", ["-c", `command -v ${command}`], { encoding: "utf8" });
    if (stdout) writeFileSync(join(bin, command), `#!/bin/sh
${command === "bwrap" ? `[ -w ${JSON.stringify(f.home)} ] && printf '%s\\n' "$*" >> ${JSON.stringify(join(f.home, "bwrap.argv"))}` : ""}
exec ${stdout.trim()} "$@"
`, { mode: 0o755 });
  }
  const config = join(f.home, ".claude");
  mkdirSync(config);
  mkdirSync(join(f.home, ".cache"));
  writeFileSync(join(f.home, ".claude.json"), "original");
  const file = join(config, ".credentials.json");
  if (credentials) writeFileSync(file, credentials);
  const renewals = join(f.home, "renewals.jsonl");
  writeFileSync(join(bin, "claude"), `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
const argv = process.argv.slice(2);
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN;
if (argv.includes("--safe-mode")) {
  appendFileSync(${JSON.stringify(renewals)}, JSON.stringify({ argv, cwd: process.cwd(), token: token ?? null }) + "\\n");
  const renewal = ${JSON.stringify(renewal ?? null)};
  if (renewal) { writeFileSync(${JSON.stringify(`${file}.new`)}, renewal); renameSync(${JSON.stringify(`${file}.new`)}, ${JSON.stringify(file)}); }
  process.exit(0);
}
const runs = existsSync(${JSON.stringify(f.log)}) ? readFileSync(${JSON.stringify(f.log)}, "utf8").split("\\n").filter(line => line.startsWith("call ")).length : 0;
const { stdout, writes = [], reads = [], waitForHost } = ${JSON.stringify(runs)}[runs];
const attempt = action => { try { return action(); } catch (error) { return error.code; } };
(async () => {
  if (waitForHost) {
    writeFileSync("ready", "");
    while (!existsSync("go")) await new Promise(done => setTimeout(done, 10));
  }
  writeFileSync(2, "call " + JSON.stringify({ argv, stdin: readFileSync(0, "utf8"), cwd: process.cwd(),
    token: token === undefined ? null : [...token].reverse().join(""), refreshEnv: process.env.CLAUDE_CODE_OAUTH_REFRESH_TOKEN ?? null,
    wrote: writes.filter(path => attempt(() => (appendFileSync(path, "escaped"), true)) === true),
    read: reads.map(path => attempt(() => readFileSync(path, "utf8"))) }) + "\\n");
  writeFileSync(1, JSON.stringify(stdout));
})();
`, { mode: 0o755 });
  f.args[0] = "claude";
  for (const key of Object.keys(f.options.env)) if (/^(ANTHROPIC_|CLAUDE_)/.test(key)) delete f.options.env[key];
  const lines = path => existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean) : [];
  f.calls = () => lines(f.log).filter(line => line.startsWith("call ")).map(line => JSON.parse(line.slice(5)));
  f.renewals = () => lines(renewals).map(line => JSON.parse(line));
  return Object.assign(f, { config, file });
}

const claudeSuccess = { is_error: false, result: answer };

/** Neither token may reach the seat's arguments, its log, or the files beside the brief. */
function assertNoTokens(f, result) {
  const visible = [result.stdout, result.stderr, ...[join(f.home, "bwrap.argv"), f.log, `${f.stem}.prompt.md`]
    .filter(existsSync).map(path => readFileSync(path, "utf8")), JSON.stringify(f.calls().map(call => call.argv))];
  assert.doesNotMatch(visible.join("\n"), /(access|refresh)-(old|new|other)/);
}

test("a writing Claude seat changes its project and nothing else", walled, (t) => {
  const run = { stdout: claudeSuccess };
  const f = claudeFixture(t, [run]);
  git(f.cwd, "init", "-q");
  mkdirSync(join(f.home, "sibling"));
  run.writes = [
    ...["new", ".git/config", ".git/hooks/post-checkout"].map(name => join(f.cwd, name)),
    ...["sibling/new", ".bashrc", ".claude.json", ".claude/settings.json", ".claude/new", ".cache/new"].map(name => join(f.home, name)),
  ];
  const fake = join(f.home, "bin/claude");
  writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: claudeSuccess }]), JSON.stringify([run])));
  f.options.env.CLAUDE_CODE_OAUTH_REFRESH_TOKEN = "refresh-other";
  const before = snapshot(f.home);

  const result = f.run(["claude", f.cwd, "sonnet", "low", f.prompt]);
  assert.deepEqual([result.status, result.stdout], [0, answer], result.stderr);
  const [{ argv, stdin, cwd, refreshEnv, wrote }] = f.calls();
  assert.deepEqual([cwd, refreshEnv], [f.cwd, null]);
  assert.ok(stdin.startsWith("`.git` is read-only, so leave your changes uncommitted.\n\n") && stdin.endsWith(brief), stdin);
  assert.deepEqual(JSON.parse(argv.at(-1)), { permissions: { blockWritesOutsideWorkingDirectories: true } });
  assert.ok(wrote.includes(join(f.config, "new")), "claude needs a private state folder");
  assert.ok(!wrote.includes(join(f.home, "sibling/new")), "the host outside the workspace is read-only");
  const after = snapshot(f.home);
  delete after[join(f.home, "bwrap.argv")];
  assert.deepEqual(after, { ...before, [join(f.cwd, "new")]: "escaped" });
});

for (const [label, expiresIn, renewal, renewals, token] of [
  ["passes a current access token without renewing", hour, undefined, 0, "access-old"],
  ["renews an expired login first", -hour, login("new", hour), 1, "access-new"],
  ["renews a login that is about to expire", 5 * 60_000, login("new", hour), 1, "access-new"],
  ["uses a still-valid token that was not renewed", 8 * 60_000, undefined, 1, "access-old"],
]) {
  test(`a writing Claude seat ${label}`, walled, (t) => {
    const f = claudeFixture(t, [{ stdout: claudeSuccess }], { credentials: login("old", expiresIn), renewal });
    f.options.env.FLATPAPER_DELEGATION_GUARD = "on";
    const result = f.run();
    assert.deepEqual([result.status, result.stdout], [0, answer], result.stderr);
    assert.equal(f.calls()[0].token, reversed(token));
    assert.equal(f.renewals().length, renewals);
    for (const { argv, cwd, token: passed } of f.renewals()) {
      assert.deepEqual(argv, ["-p", "--safe-mode", "--tools", "", "--setting-sources", "user", "--strict-mcp-config",
        "--no-session-persistence", "--model", "haiku"]);
      assert.ok(!cwd.startsWith(f.cwd) && !existsSync(cwd), cwd);
      assert.equal(passed, null);
    }
    assertNoTokens(f, result);
  });
}

test("a writing Claude seat whose expired login cannot be renewed runs without a token and says how to sign in", walled, (t) => {
  const run = { stdout: { is_error: true, result: "Not logged in" } };
  const f = claudeFixture(t, [run], { credentials: login("old", -hour) });
  run.reads = [f.file];
  const fake = join(f.home, "bin/claude");
  writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: run.stdout }]), JSON.stringify([run])));
  const result = f.run();
  assert.deepEqual([result.status, result.stdout], [1, ""]);
  assert.match(result.stderr, /hint: .*run `claude` once and sign in\n/);
  assert.match(result.stderr, /Not logged in/);
  const [{ token, read }] = f.calls();
  assert.deepEqual([token, read, f.renewals().length], [null, [""], 1]);
  assertNoTokens(f, result);
});

for (const custom of [false, true]) {
  test(`a writing Claude seat cannot read a refresh token, even after the host replaces the file (CLAUDE_CONFIG_DIR: ${custom})`, walled, async (t) => {
    const run = { stdout: claudeSuccess, waitForHost: true };
    const f = claudeFixture(t, [run]);
    const other = join(f.home, "other-config");
    const files = [f.file, ...(custom ? [join(other, ".credentials.json")] : [])];
    if (custom) {
      mkdirSync(other);
      writeFileSync(files[1], login("other", hour));
      f.options.env.CLAUDE_CONFIG_DIR = other;
    }
    // A Console profile beside a claude.ai login, with its `credentials` folder linked elsewhere in one run.
    const anthropic = join(f.home, ".config/anthropic");
    files.push(writeProfile(anthropic));
    if (custom) {
      renameSync(join(anthropic, "credentials"), join(f.home, "kept-elsewhere"));
      symlinkSync(join(f.home, "kept-elsewhere"), join(anthropic, "credentials"));
      f.options.env.ANTHROPIC_CONFIG_DIR = join(f.home, "moved");
      files.push(writeProfile(join(f.home, "moved"), { name: "work" }));
      writeFileSync(join(f.home, "moved/active_config"), "work\n");
    }
    run.reads = files;
    const fake = join(f.home, "bin/claude");
    writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: claudeSuccess, waitForHost: true }]), JSON.stringify([run])));

    const child = spawn(process.execPath, [script, ...f.args], { ...f.options, timeout: undefined });
    t.after(() => child.kill("SIGKILL"));
    child.stdout.resume();
    child.stderr.resume();
    const closed = new Promise(resolve => child.once("close", resolve));
    for (let tries = 0; !existsSync(join(f.cwd, "ready")); tries++) {
      assert.ok(tries < 500, "claude did not start");
      await pause(10);
    }
    for (const file of files) {
      writeFileSync(`${file}.new`, login("new", hour));
      renameSync(`${file}.new`, file);
    }
    writeFileSync(join(f.cwd, "go"), "");
    assert.equal(await closed, 0);
    const [{ read, token }] = f.calls();
    assert.deepEqual(read, files.map(() => ""));
    assert.equal(token, reversed(custom ? "access-other" : "access-old"));
  });
}

/** Writes a profile as a Console sign-in does, and returns its credentials file. */
function writeProfile(root, { name = "default", type = "user_oauth", refresh = "refresh-other", path } = {}) {
  const file = path ?? join(root, "credentials", `${name}.json`);
  mkdirSync(join(root, "configs"), { recursive: true });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(join(root, "configs", `${name}.json`), JSON.stringify({ authentication: { type, ...(path && { credentials_path: path }) } }));
  writeFileSync(file, JSON.stringify({ access_token: "access-other", ...(refresh && { refresh_token: refresh }) }));
  return file;
}

const anthropicFolder = f => join(f.home, ".config/anthropic");

test("a writing Claude seat does not start when ANTHROPIC_PROFILE names a Console profile", walled, (t) => {
  const f = claudeFixture(t, [{ stdout: claudeSuccess }]);
  writeProfile(anthropicFolder(f), { name: "work" });
  f.options.env.ANTHROPIC_PROFILE = "work";
  const result = f.run();
  assert.deepEqual([result.status, result.stdout], [1, ""]);
  assert.match(result.stderr, /cannot sign in with the Anthropic profile "work".*run `claude auth login`\n/);
  assert.deepEqual(f.calls(), []);
  assertNoTokens(f, result);
});

for (const [label, credentials, set] of [
  ["a Console sign-in is the only stored login", null, f => writeProfile(anthropicFolder(f))],
  ["the claude.ai login cannot be renewed beside a Console profile", login("old", -hour), f => writeProfile(anthropicFolder(f))],
  ["the active profile of a moved config folder is a Console sign-in", null, f => {
    const moved = join(f.home, "moved");
    const file = writeProfile(moved, { name: "work" });
    writeFileSync(join(moved, "active_config"), "work\n");
    f.options.env.ANTHROPIC_CONFIG_DIR = moved;
    return file;
  }],
]) {
  test(`a writing Claude seat starts without a token and hints once when ${label}`, walled, (t) => {
    const run = { stdout: claudeSuccess };
    const f = claudeFixture(t, [run], { credentials });
    run.reads = [set(f)];
    const fake = join(f.home, "bin/claude");
    writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: claudeSuccess }]), JSON.stringify([run])));
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stderr.match(/^hint: .*/gm)?.length, 1, result.stderr);
    assert.match(result.stderr, /hint: .*Anthropic profile "(work|default)" is hidden.*run `claude auth login`\n/);
    const [{ token, read }] = f.calls();
    assert.deepEqual([token, read], [null, [""]]);
    assertNoTokens(f, result);
  });
}

for (const [label, set, hidden] of [
  ["ANTHROPIC_API_KEY beside a Console profile", f => {
    f.options.env.ANTHROPIC_API_KEY = "made-up-key";
    return writeProfile(anthropicFolder(f));
  }, true],
  ["federation variables beside a Console profile", f => {
    Object.assign(f.options.env, { ANTHROPIC_FEDERATION_RULE_ID: "fdrl_made_up", ANTHROPIC_ORGANIZATION_ID: "made-up" });
    return writeProfile(anthropicFolder(f));
  }, true],
  ["an active federation profile", f => writeProfile(anthropicFolder(f), { type: "oidc_federation", refresh: null }), false],
]) {
  test(`a writing Claude seat with ${label} passes no claude.ai token`, walled, (t) => {
    const run = { stdout: claudeSuccess };
    const f = claudeFixture(t, [run], { credentials: login("old", -hour) });
    run.reads = [set(f)];
    const fake = join(f.home, "bin/claude");
    writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: claudeSuccess }]), JSON.stringify([run])));
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    const [{ token, read: [content] }] = f.calls();
    assert.deepEqual([token, f.renewals(), content === ""], [null, [], hidden]);
  });
}

test("a writing Claude seat refuses a profile credentials file it cannot hide, and a workspace that holds profiles", walled, (t) => {
  const f = claudeFixture(t, [{ stdout: claudeSuccess }]);
  writeProfile(anthropicFolder(f), { path: join(f.home, "elsewhere/token.json") });
  const outside = f.run();
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /cannot hide .*token\.json from the seat/);
  const overlap = f.run(["claude", anthropicFolder(f), "default", "low", f.prompt]);
  assert.equal(overlap.status, 1);
  assert.match(overlap.stderr, /cannot write to a workspace that overlaps/);
  assertNoTokens(f, outside);
  assert.deepEqual(f.calls(), []);
});

test("a writing Claude seat leaves an API key in charge and still hides the login", walled, (t) => {
  const run = { stdout: claudeSuccess };
  const f = claudeFixture(t, [run], { credentials: login("old", -hour) });
  run.reads = [f.file];
  const fake = join(f.home, "bin/claude");
  writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: claudeSuccess }]), JSON.stringify([run])));
  f.options.env.ANTHROPIC_API_KEY = "made-up-key";
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const [{ token, read }] = f.calls();
  assert.deepEqual([token, read, f.renewals()], [null, [""], []]);
});

test("a writing Claude seat without a stored login changes nothing about signing in", walled, (t) => {
  const f = claudeFixture(t, [{ stdout: claudeSuccess }], { credentials: null });
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual([f.calls()[0].token, f.renewals(), existsSync(f.file)], [null, [], false]);
});

test("a writing Claude seat cannot read a credentials file that holds only MCP logins", walled, (t) => {
  const run = { stdout: claudeSuccess };
  const f = claudeFixture(t, [run], { credentials: JSON.stringify({ mcpOAuth: { server: { refreshToken: "refresh-other" } } }) });
  run.reads = [f.file];
  const fake = join(f.home, "bin/claude");
  writeFileSync(fake, readFileSync(fake, "utf8").replace(JSON.stringify([{ stdout: claudeSuccess }]), JSON.stringify([run])));
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.calls()[0].read, [""]);
});

test("a writing Claude seat retries a blank answer inside the wall", walled, (t) => {
  const f = claudeFixture(t, [{ stdout: { ...claudeSuccess, result: "" } }, { stdout: claudeSuccess }]);
  const result = f.run();
  assert.deepEqual([result.status, result.stdout], [0, answer], result.stderr);
  const [first, retry] = f.calls();
  assert.deepEqual([retry.stdin, retry.token], [first.stdin, first.token]);
});

test("a writing Claude seat refuses a workspace that overlaps its config, or a login it cannot hide", walled, (t) => {
  const f = claudeFixture(t, [{ stdout: claudeSuccess }]);
  const overlap = f.run(["claude", f.home, "default", "low", f.prompt]);
  assert.equal(overlap.status, 1);
  assert.match(overlap.stderr, /a Claude seat that may write cannot write to a workspace that overlaps/);

  writeFileSync(join(f.home, "elsewhere.json"), login("old", hour));
  rmSync(f.file);
  symlinkSync(join(f.home, "elsewhere.json"), f.file);
  const linked = f.run();
  assert.equal(linked.status, 1);
  assert.match(linked.stderr, /because it links out of the folders the wall copies/);

  rmSync(f.file);
  writeFileSync(f.file, "refresh-old is not JSON");
  const broken = f.run();
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /cannot read the Claude login in/);
  assertNoTokens(f, broken);
  assert.deepEqual(f.calls(), []);
});

test("a writing Claude seat refuses a workspace that overlaps CLAUDE_CONFIG_DIR", walled, (t) => {
  const f = claudeFixture(t, [{ stdout: claudeSuccess }]);
  const custom = join(f.home, "other-config");
  mkdirSync(join(custom, "projects"), { recursive: true });
  f.options.env.CLAUDE_CONFIG_DIR = custom;
  const result = f.run(["claude", join(custom, "projects"), "default", "low", f.prompt]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot write to a workspace that overlaps/);
  assert.deepEqual(f.calls(), []);
});

for (const provider of ["BEDROCK", "VERTEX", "ANTHROPIC_GOOGLE_CLOUD"]) {
  test(`a writing Claude seat on ${provider} leaves the claude.ai login alone`, walled, (t) => {
    const f = claudeFixture(t, [{ stdout: claudeSuccess }], { credentials: login("old", -hour) });
    f.options.env[`CLAUDE_CODE_USE_${provider}`] = "1";
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual([f.calls()[0].token, f.renewals()], [null, []]);
  });
}

for (const [label, bwrap, expected] of [
  ["is missing", undefined, /a Claude seat that may write needs the Claude CLI \(claude\) inside bubblewrap 0\.11 or later, on Linux only: bwrap is not on PATH\n/],
  ["cannot start", "echo 'bwrap: No permissions to create a new namespace' >&2; exit 1", /No permissions to create a new namespace\n/],
]) {
  test(`a writing Claude seat does not run or renew when bubblewrap ${label}`, (t) => {
    const f = claudeFixture(t, [{ stdout: claudeSuccess }], { credentials: login("old", -hour) });
    const path = join(f.home, "bin/bwrap");
    rmSync(path, { force: true });
    if (bwrap) writeFileSync(path, `#!/bin/sh\n${bwrap}\n`, { mode: 0o755 });
    const result = f.run();
    assert.deepEqual([result.status, result.stdout], [1, ""]);
    assert.match(result.stderr, expected);
    assert.deepEqual([f.calls(), f.renewals()], [[], []]);
  });
}

for (const [label, bwrap, expected] of [
  ["is missing", undefined, /inside bubblewrap 0\.11 or later, on Linux only: bwrap is not on PATH\n/],
  ["cannot start", "echo 'bwrap: No permissions to create a new namespace' >&2; exit 1", /No permissions to create a new namespace\n/],
]) {
  test(`agy does not run when bubblewrap ${label}`, (t) => {
    const f = agyFixture(t, [{ stdout: success }]);
    const path = join(f.home, "bin/bwrap");
    rmSync(path, { force: true });
    if (bwrap) writeFileSync(path, `#!/bin/sh\n${bwrap}\n`, { mode: 0o755 });
    const result = f.run();
    assert.deepEqual([result.status, result.stdout], [1, ""]);
    assert.match(result.stderr, expected);
    assert.deepEqual(f.calls(), []);
    assert.match(readFileSync(f.log, "utf8"), /\[seat\] end status=failed exit=1\n$/);
  });
}
