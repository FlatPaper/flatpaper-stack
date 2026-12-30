import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const context = readFileSync(join(root, "hooks/session-start-context.md"), "utf8");
const compactContext = readFileSync(join(root, "hooks/session-compact-context.md"), "utf8");
const heading = "Resolved flatpaper-stack models. Use these role lines for every subagent spawn; do not read models files directly:\n";

function runHook(modelsFile, args = []) {
  const config = mkdtempSync(join(tmpdir(), "flatpaper-hook-"));
  if (modelsFile !== undefined) {
    mkdirSync(join(config, ".claude/flatpaper-stack"), { recursive: true });
    writeFileSync(join(config, ".claude/flatpaper-stack/models.md"), modelsFile);
  }
  return execFileSync(join(root, "hooks/session-start.sh"), args, {
    env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: root, HOME: config },
    encoding: "utf8",
  });
}

test("with no models file, the hook routes the session to flatpaper-mode", () => {
  const out = runHook();
  assert.ok(out.startsWith(context + heading));
  assert.match(out.slice((context + heading).length), /^feature, refactoring: .+  \[(bundled|repo)\]\n/);
  assert.match(out, /^trivial edits: claude\/haiku:medium  \[bundled\]$/m);
  assert.match(out, /flatpaper-stack:flatpaper-mode/);
});

test("session hook: on keeps routing", () => {
  assert.ok(runHook("# budget: small (medium)\nsession hook: on\n").startsWith(context + heading));
});

test("session hook: off prints nothing", () => {
  assert.equal(runHook("# budget: small (medium)\nsession hook: off\nfeature, refactoring: parent:medium\n"), "");
});

test("the off switch tolerates case and spacing", () => {
  assert.equal(runHook("  Session Hook:   OFF  \n"), "");
});

test("with HOME unset, the hook still routes", () => {
  const out = execFileSync(join(root, "hooks/session-start.sh"), {
    env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: root },
    encoding: "utf8",
  });
  assert.ok(out.startsWith(context + heading));
});

test("after a compaction, the hook also tells a flatpaper-mode session to re-invoke it and rebuild its task list", () => {
  const out = runHook(undefined, ["compact"]);
  assert.ok(out.startsWith(context));
  assert.match(out.slice(context.length), /flatpaper-stack:flatpaper-mode/);
  assert.match(out.slice(context.length), /TaskList/);
  assert.equal(out, context + compactContext + runHook().slice(context.length));
  assert.ok(out.startsWith(context + compactContext + heading));
  assert.match(out, /^trivial edits: claude\/haiku:medium  \[bundled\]$/m);
});

test("only the compact source gets the re-invoke line", () => {
  const out = runHook(undefined, ["startup"]);
  assert.ok(out.startsWith(context + heading));
  assert.ok(!out.includes(compactContext));
});

test("session hook: off silences the compact line too", () => {
  assert.equal(runHook("session hook: off\n", ["compact"]), "");
});

test("the Codex hook adds Codex routing and model roles without the plugin root environment variable", (t) => {
  const home = mkdtempSync(join(tmpdir(), "flatpaper-hook-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "bin");
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, "node"));
  for (const command of ["dirname", "sed"]) symlinkSync(join("/usr/bin", command), join(bin, command));
  const runCodexHook = (source) => execFileSync(join(root, "hooks/session-start.sh"), ["codex"], {
    cwd: home,
    env: { PATH: bin, HOME: home },
    input: JSON.stringify({ hook_event_name: "SessionStart", source, cwd: home }),
    encoding: "utf8",
  });
  const out = runCodexHook("compact");
  assert.ok(out.startsWith(`Flatpaper-stack plugin root: ${root}\n`));
  assert.match(out, /Invoke the `\$flatpaper-stack:flatpaper-mode` skill/);
  assert.match(out, /User instructions \(AGENTS\.md, direct requests\) take precedence\./);
  assert.doesNotMatch(out, /`\/?flatpaper-stack:flatpaper-mode`|TaskList/);
  assert.match(out, /This session was just compacted\..*`\$flatpaper-stack:flatpaper-mode`.*`update_plan`/);
  assert.ok(out.includes(heading));
  const { roles } = JSON.parse(readFileSync(join(root, "models.json"), "utf8"));
  const expected = roles.map(({ role, default: refs }) =>
    `${role}: ${refs.map((ref) => ref.replace(/^claude\/[^:]+:/, "parent:")).join(", ") || "none"}  [bundled]`);
  assert.deepEqual(out.split(heading)[1].trimEnd().split("\n"), expected);
  assert.match(out, /^trivial edits: parent:medium  \[bundled\]$/m);

  writeFileSync(join(bin, "claude"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  assert.match(runCodexHook("compact"), /^trivial edits: claude\/haiku:medium  \[bundled\]$/m);
  assert.doesNotMatch(runCodexHook("startup"), /This session was just compacted/);
});

test("session hook: off silences the Codex hook too", () => {
  assert.equal(runHook("session hook: off\n", ["codex"]), "");
});

test("hooks.json passes compact to the hook only on compaction", () => {
  const entries = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8")).hooks.SessionStart;
  const commandFor = (source) => entries.find((e) => new RegExp(`^(?:${e.matcher})$`).test(source)).hooks[0].command;
  assert.match(commandFor("compact"), /session-start\.sh" compact$/);
  for (const source of ["startup", "resume", "clear"]) assert.match(commandFor(source), /session-start\.sh"$/);
});

test("a role line that mentions off does not turn the hook off", () => {
  assert.ok(runHook("judgment and prose: parent:medium # was session hook: off\n").startsWith(context + heading));
});

test("the hook appends the resolver's plain-text output unchanged, including skipped lines", (t) => {
  const home = mkdtempSync(join(tmpdir(), "flatpaper-hook-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, ".claude/flatpaper-stack"), { recursive: true });
  writeFileSync(join(home, ".claude/flatpaper-stack/models.md"), "judgment and prose: parent:max\nhow explorer: codex/default:high\n");
  mkdirSync(join(home, ".git"));
  mkdirSync(join(home, ".agents"));
  writeFileSync(join(home, ".agents/models.md"), "providers: claude\n");
  const options = { cwd: home, env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: root, HOME: home }, encoding: "utf8" };
  const table = execFileSync(process.execPath, [join(root, "scripts/resolve-models.mjs")], options);
  assert.match(table, /^judgment and prose: parent:max  \[user\]$/m);
  assert.match(table, /^skipped how explorer: codex\/default:high \[user\].*provider codex is blocked/m);
  for (const args of [[], ["compact"]]) {
    const out = execFileSync(join(root, "hooks/session-start.sh"), args, options);
    assert.equal(out, context + (args.length ? compactContext : "") + heading + table);
  }
});

for (const source of ["startup", "compact"]) for (const missing of ["resolver", "catalog"]) {
  test(`with the ${missing} unavailable, ${source} still prints context and exits zero`, (t) => {
    const plugin = mkdtempSync(join(tmpdir(), "flatpaper-hook-plugin-"));
    t.after(() => rmSync(plugin, { recursive: true, force: true }));
    cpSync(join(root, "hooks"), join(plugin, "hooks"), { recursive: true });
    if (missing === "catalog") cpSync(join(root, "scripts"), join(plugin, "scripts"), { recursive: true });
    const result = spawnSync(join(plugin, "hooks/session-start.sh"), [source], {
      env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: plugin, HOME: plugin },
      encoding: "utf8",
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, context + (source === "compact" ? compactContext : ""));
    assert.equal(result.stderr, "");
    assert.ok(!result.stdout.includes(heading));
  });
}
