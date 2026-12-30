#!/usr/bin/env node
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = "usage: node scripts/build-antigravity.mjs [--accept <source path>]...";
const INSTALLED = "~/.gemini/config/plugins/flatpaper-stack/";
const DESCRIPTION_LIMIT = 1024;
const BODY_LIMIT = 24_000;
const AGENT_TOOLS = new Set(["read_file", "write_file", "edit_file", "search_web", "run_command", "manage_task", "schedule", "call_mcp_tool", "list_resources", "read_resource", "invoke_subagent", "define_subagent", "send_message", "manage_subagents", "ask_question", "generate_image"]);

export class BuildError extends Error {
  constructor(problems) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const isText = (bytes) => !bytes.includes(0);

function walk(root, dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : walk(root, path);
    return entry.name === ".DS_Store" ? [] : [path];
  });
}

function readTree(root, dirs) {
  const paths = dirs.flatMap((dir) => (existsSync(join(root, dir)) ? walk(root, dir) : [])).sort();
  return new Map(paths.map((path) => {
    const full = join(root, path);
    return [path, { bytes: readFileSync(full), executable: (statSync(full).mode & 0o100) !== 0 }];
  }));
}

function readConfig(root, name) {
  return JSON.parse(readFileSync(join(root, "antigravity", name), "utf8"));
}

function writeConfig(root, name, value) {
  writeFileSync(join(root, "antigravity", name), `${JSON.stringify(value, null, 2)}\n`);
}

export function loadConfig(root) {
  return { rules: readConfig(root, "substitutions.json").rules, ...readConfig(root, "build.json"), manifest: readConfig(root, "plugin.json"), copied: readConfig(root, "copied.json") };
}

const isExcluded = (exclude, path) => exclude.some(({ regex }) => new RegExp(regex).test(path));

function section(source, heading) {
  const start = source.indexOf(`${heading}\n`);
  if (start < 0) return null;
  const end = source.indexOf("\n## ", start + heading.length);
  return source.slice(start, end < 0 ? undefined : end).trimEnd();
}

function applyRules(rules, path, text, hits) {
  rules.forEach((rule, i) => {
    if (!new RegExp(rule.files ?? "\\.md$").test(path)) return;
    const find = rule.regex === undefined ? rule.pattern : new RegExp(rule.regex, "gs");
    const parts = text.split(find);
    if (parts.length === 1) return;
    hits[i] += 1;
    text = rule.regex === undefined ? parts.join(rule.replacement) : text.replace(find, rule.replacement);
  });
  return text;
}

export function derive(root) {
  const config = loadConfig(root);
  const source = readTree(root, ["skills", "agents", "scripts/seat"]);
  const replacements = readTree(join(root, "antigravity/replacements"), ["skills", "agents"]);
  const problems = [];
  const output = new Map();
  const hits = config.rules.map(() => 0);

  for (const { regex } of config.exclude) {
    if (![...source.keys()].some((path) => new RegExp(regex).test(path))) problems.push(`exclude ${regex} matches no file`);
  }
  const accepted = new Set(config.copied);
  for (const [path, file] of source) {
    if (isExcluded(config.exclude, path) || replacements.has(path)) continue;
    if (!accepted.delete(path)) problems.push(`${path}: a new source file; review it, then run with --accept ${path}`);
    const bytes = isText(file.bytes) ? Buffer.from(applyRules(config.rules, path, file.bytes.toString("utf8"), hits)) : file.bytes;
    output.set(path, { ...file, bytes });
  }
  for (const path of accepted) problems.push(`${path}: listed in copied.json but no longer copied from the source; if that is right, run with --accept ${path}`);
  config.rules.forEach((rule, i) => {
    if (hits[i] === 0) problems.push(`substitution ${i} matches nothing, so its source text changed: ${(rule.pattern ?? rule.regex).slice(0, 120)}`);
  });

  for (const path of Object.keys(config.replacements)) {
    if (!replacements.has(path)) problems.push(`${path}: listed in build.json but missing from antigravity/replacements`);
  }
  for (const [path, file] of replacements) {
    const entry = config.replacements[path];
    if (!entry) {
      problems.push(`${path}: replacement is not listed in build.json`);
      continue;
    }
    const original = source.get(path);
    if (entry.source === null && original) problems.push(`${path}: a source file now exists; review it, then run with --accept ${path}`);
    if (entry.source !== null && !original) problems.push(`${path}: the source file is gone; delete the replacement or move it`);
    if (entry.source !== null && original && sha256(original.bytes) !== entry.source) problems.push(`${path}: the source file changed; update the replacement, then run with --accept ${path}`);
    const text = file.bytes.toString("utf8").replace(/^\{\{source:(.+)\}\}$/gm, (_, heading) => {
      const found = original && section(original.bytes.toString("utf8"), heading);
      if (!found) problems.push(`${path}: source has no section ${heading}`);
      return found ?? "";
    });
    output.set(path, { ...file, bytes: Buffer.from(text) });
  }

  const upstream = JSON.parse(readFileSync(join(root, ".claude-plugin/plugin.json"), "utf8"));
  const manifest = { name: upstream.name, ...config.manifest, version: upstream.version, author: upstream.author, license: upstream.license };
  output.set("plugin.json", { bytes: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), executable: false });
  output.set("LICENSE", { bytes: readFileSync(join(root, "LICENSE")), executable: false });
  output.set("README.md", { bytes: readFileSync(join(root, "antigravity/README.md")), executable: false });

  const roles = JSON.parse(readFileSync(join(root, "models.json"), "utf8")).roles.map(({ role }) => role);
  problems.push(...checkOutput({ config, source, output, roles }));
  if (problems.length) throw new BuildError(problems);
  return output;
}

function frontmatter(text) {
  const block = /^---\n(.*?)\n---\n/s.exec(text);
  if (!block) return null;
  const field = (name) => new RegExp(`^${name}: *(.*)$`, "m").exec(block[1])?.[1];
  const raw = field("description") ?? "";
  return { name: field("name"), description: raw.startsWith('"') ? JSON.parse(raw) : raw, tools: field("tools"), body: text.slice(block[0].length) };
}

function linkedPaths(text) {
  const markdown = [...text.matchAll(/\]\(([^)\s#]+)\)/g)].map((m) => m[1]).filter((p) => !/^[a-z]+:/.test(p));
  const code = [...text.matchAll(/`((?:\.\.?\/|scripts\/|references\/|playbooks\/|~\/\.gemini\/config\/plugins\/flatpaper-stack\/)[\w./-]*)/g)].map((m) => m[1]);
  return [...markdown, ...code].filter((p) => p !== "../");
}

function checkOutput({ config, source, output, roles }) {
  const problems = [];
  const skillNames = (tree) => new Set([...tree.keys()].flatMap((path) => /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1] ?? []));
  const [before, after] = [skillNames(source), skillNames(output)];
  for (const name of before) if (!after.has(name)) problems.push(`skill ${name} is missing from the output`);
  for (const name of after) if (!before.has(name)) problems.push(`skill ${name} has no source skill`);

  const exists = (path) => output.has(path) || [...output.keys()].some((p) => p.startsWith(`${path.replace(/\/$/, "")}/`));
  const usedAllows = new Set();
  for (const [path, { bytes }] of output) {
    if (!isText(bytes)) continue;
    const text = bytes.toString("utf8");
    text.split("\n").forEach((line, i) => {
      for (const { regex, except } of config.forbidden) {
        if (except && new RegExp(except).test(path)) continue;
        if (!new RegExp(regex).test(line)) continue;
        const allow = config.allowed.find((a) => a.path === path && line.includes(a.text));
        if (allow) usedAllows.add(allow);
        else problems.push(`${path}:${i + 1}: leftover /${regex}/: ${line.trim().slice(0, 160)}`);
      }
    });
    if (!path.endsWith(".md")) continue;

    const skillRoot = /^skills\/[^/]+/.exec(path)?.[0] ?? ".";
    for (const link of linkedPaths(text)) {
      const targets = link.startsWith(INSTALLED) ? [link.slice(INSTALLED.length)] : [join(dirname(path), link), join(skillRoot, link)];
      if (!targets.some((t) => exists(normalize(t)))) problems.push(`${path}: no such file: ${link}`);
    }
    for (const [, role] of text.matchAll(/`([a-z][a-z, -]+)` role/g)) {
      if (!roles.includes(role)) problems.push(`${path}: unknown role: ${role}`);
    }

    const expected = /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1] ?? /^agents\/(.+)\.md$/.exec(path)?.[1];
    if (!expected) continue;
    const meta = frontmatter(text);
    if (meta?.name !== expected) problems.push(`${path}: name must be ${expected}`);
    if (!meta?.description || [...meta.description].length > DESCRIPTION_LIMIT) problems.push(`${path}: description must be 1 to ${DESCRIPTION_LIMIT} characters`);
    if (meta && Buffer.byteLength(meta.body) > BODY_LIMIT) problems.push(`${path}: body is over ${BODY_LIMIT} bytes`);
    for (const tool of meta?.tools?.replace(/[[\]\s]/g, "").split(",") ?? []) {
      if (!AGENT_TOOLS.has(tool)) problems.push(`${path}: unknown tool ${tool}, which can hang the subagent`);
    }
  }
  for (const allow of config.allowed) if (!usedAllows.has(allow)) problems.push(`${allow.path}: allowed text is no longer there: ${allow.text}`);

  const spawning = output.get("skills/flatpaper-mode/references/spawning.md")?.bytes.toString("utf8") ?? "";
  for (const role of roles) if (!spawning.includes(`| \`${role}\` |`)) problems.push(`spawning.md: no model for the ${role} role`);
  return problems;
}

export function write(output, dest) {
  const draft = `${dest}.draft`;
  rmSync(draft, { recursive: true, force: true });
  for (const [path, { bytes, executable }] of output) {
    const full = join(draft, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, bytes);
    chmodSync(full, executable ? 0o755 : 0o644);
  }
  rmSync(dest, { recursive: true, force: true });
  renameSync(draft, dest);
}

export function accept(root, path) {
  const build = readConfig(root, "build.json");
  const copied = new Set(readConfig(root, "copied.json"));
  const source = join(root, path);
  const replaced = build.replacements[path];
  const known = copied.delete(path);
  if (replaced) {
    replaced.source = existsSync(source) ? sha256(readFileSync(source)) : null;
    writeConfig(root, "build.json", build);
  } else if (/^(skills|agents|scripts\/seat)\//.test(path) && existsSync(source) && !isExcluded(build.exclude, path)) {
    copied.add(path);
  } else if (!known) {
    throw new BuildError([`${path}: not a source file, a replacement, or a path in copied.json`]);
  }
  writeConfig(root, "copied.json", [...copied].sort());
}

// Antigravity counts each listed item's name, path, and description. Four characters a token is an estimate.
export function budget(output) {
  const installed = INSTALLED.replace("~", homedir());
  const items = [...output].flatMap(([path, { bytes }]) => {
    if (!/^(skills\/[^/]+\/SKILL|agents\/[^/]+)\.md$/.test(path)) return [];
    const text = bytes.toString("utf8");
    const meta = frontmatter(text);
    const tokens = Math.ceil(`${meta.name}${installed}${path}${meta.description}`.length / 4);
    return [{ tokens, listed: !/^disable-model-invocation: true$/m.test(text) }];
  });
  const sum = (list) => list.reduce((total, { tokens }) => total + tokens, 0);
  return { listed: sum(items.filter((item) => item.listed)), all: sum(items) };
}

function main(argv) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const accepts = [];
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] !== "--accept" || !argv[i + 1]) {
      console.error(USAGE);
      return 2;
    }
    accepts.push(argv[i + 1]);
  }
  try {
    for (const path of accepts) accept(root, path);
    const output = derive(root);
    write(output, join(root, "dist/antigravity"));
    const { listed, all } = budget(output);
    console.log(`dist/antigravity: ${output.size} files, about ${listed} tokens listed (${all} if hidden skills counted)`);
    return 0;
  } catch (e) {
    if (!(e instanceof BuildError)) throw e;
    for (const problem of e.problems) console.error(problem);
    console.error(`${e.problems.length} problems; dist/antigravity was not written`);
    return 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
