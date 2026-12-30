import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const script = fileURLToPath(new URL("../scripts/seat/seat-run.mjs", import.meta.url));
const usage = "Usage: seat-run.mjs <provider> <cwd> <model|default> <effort> <prompt-file> [read-only] [--agent <path>] (providers: codex, claude, agy)\n";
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

const success = { status: "SUCCESS", response: answer, denied_actions: null };
const wallMissing = spawnSync("bwrap", ["--ro-bind", "/", "/", "--overlay-src", "/etc", "--tmp-overlay", "/etc", "true"], { encoding: "utf8" });
const walled = { skip: wallMissing.status !== 0 && `bubblewrap 0.11 cannot start here: ${wallMissing.error?.message ?? wallMissing.stderr}`, timeout: 20000 };

function agyFixture(t, runs) {
  const f = fixture(t);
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
