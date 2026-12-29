import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codexSkills } from "./codex-skills.mjs";

const MODE_SKILL = "flatpaper-stack:flatpaper-mode";

function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function invokesMode(line) {
  if (!line.includes(MODE_SKILL)) return false;
  if (line.includes(`<command-name>/${MODE_SKILL}</command-name>`)) return true;
  const content = parseLine(line)?.message?.content;
  return Array.isArray(content) && content.some((c) => c.type === "tool_use" && c.name === "Skill" && c.input?.skill === MODE_SKILL);
}

export function advanceModeScan(path, state, isCodex = false, cwd) {
  const from = state.scannedTo ?? 0;
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return false;
    if (state.usedMode) return true;
    const buf = Buffer.alloc(Math.max(0, stat.size - from));
    readSync(fd, buf, 0, buf.length, from);
    const end = buf.lastIndexOf(0x0a) + 1;
    state.scannedTo = from + end;
    const lines = buf.subarray(0, end).toString("utf8").split("\n");
    if (isCodex) {
      const scan = { pending: new Map(state.pendingSkills), pluginRoot: state.pluginRoot };
      state.usedMode = lines.some((line) => codexSkills(parseLine(line), scan, cwd).includes("flatpaper-mode"));
      state.pendingSkills = state.usedMode ? [] : [...scan.pending];
      state.pluginRoot = scan.pluginRoot;
    } else state.usedMode = lines.some(invokesMode);
  } finally {
    closeSync(fd);
  }
  return state.usedMode;
}

export function modeActive(input, { cache = true } = {}) {
  if (!cache) return advanceModeScan(input.transcript_path, {}, input.isCodex, input.sessionCwd);
  const key = createHash("sha256").update(input.isCodex ? `codex-v3:${input.session_id}` : input.session_id).digest("hex");
  const dir = join(tmpdir(), "flatpaper-stack", "delegation");
  const file = join(dir, `${key}.json`);
  let state = {};
  if (existsSync(file)) {
    if (!statSync(file).isFile()) return false;
    state = JSON.parse(readFileSync(file, "utf8"));
  }
  if (state.transcript !== input.transcript_path) state = { transcript: input.transcript_path };
  const active = advanceModeScan(input.transcript_path, state, input.isCodex, input.sessionCwd);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(state));
  return active;
}
