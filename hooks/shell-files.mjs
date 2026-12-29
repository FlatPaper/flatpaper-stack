import { statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, resolve } from "node:path";
import { shellCommands } from "./shell-commands.mjs";

export const LINE_LIMIT = 300;
const WRITERS = new Set(["tee", "sponge", "touch", "truncate", "rm", "rmdir", "fallocate", "unlink"]);
const COPIERS = new Set(["cp", "mv", "install", "ln", "rsync"]);
export const FILE_READERS = new Set(["cat", "head", "tail", "sed", "gsed", "nl"]);
const GIT_VALUES = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--attr-source", "--config-env"]);

function positional(args, optionsWithValue = [], { keepDash = false } = {}) {
  const values = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") return values.concat(args.slice(i + 1));
    if (optionsWithValue.includes(arg)) i++;
    else if (!arg.startsWith("-") || (keepDash && arg === "-")) values.push(arg);
  }
  return values;
}

function beforeEndOptions(args) {
  const end = args.indexOf("--");
  return end < 0 ? args : args.slice(0, end);
}

function optionValue(args, short, long) {
  let result;
  for (let i = 0; i < args.length && args[i] !== "--"; i++) {
    const arg = args[i];
    if (arg === short || arg === long) result = args[++i];
    else if (arg.startsWith(`${long}=`)) result = arg.slice(long.length + 1);
    else if (short && arg.startsWith(short)) result = arg.slice(short.length);
  }
  return result;
}

function isDirectory(path) {
  try { return statSync(path, { throwIfNoEntry: false })?.isDirectory(); }
  catch (error) { if (error.code !== "ENOTDIR") throw error; }
}

function under(directory, path) {
  return directory && !isAbsolute(path) ? `${directory}/${path}` : path;
}

function editor(name, args) {
  const paths = [];
  const scripts = [];
  let inPlace = false;
  let quiet = false;
  let externalScript = false;
  let options = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (options && arg === "--") options = false;
    else if (options && arg.startsWith("-") && arg !== "-") {
      if (arg === "--quiet" || arg === "--silent") quiet = true;
      else if (arg === "--in-place" || arg.startsWith("--in-place=")) inPlace = true;
      else if (arg === "--expression" || arg === "--file") {
        if (arg === "--file") externalScript = true;
        else scripts.push(args[i + 1]);
        i++;
      } else if (arg.startsWith("--expression=")) scripts.push(arg.slice(13));
      else if (arg.startsWith("--file=")) externalScript = true;
      else if (!arg.startsWith("--")) {
        for (let j = 1; j < arg.length; j++) {
          if (arg[j] === "i") {
            inPlace = true;
            if (name === "sed" && j === arg.length - 1 && /^(?:|\.[\w.-]+)$/.test(args[i + 1])) i++;
            break;
          }
          if (arg[j] === "n") quiet = true;
          if (arg[j] === "e" || (name === "sed" && arg[j] === "f")) {
            const value = arg.slice(j + 1) || args[++i];
            if (arg[j] === "f") externalScript = true;
            else scripts.push(value);
            break;
          }
        }
      }
    } else paths.push(arg);
  }
  if (paths.length && !scripts.length && !externalScript) scripts.push(paths.shift());
  return { paths, scripts, inPlace, quiet, externalScript };
}

function edgeRead(name, args) {
  const paths = [];
  let count = "10";
  let bytes = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      paths.push(...args.slice(i + 1));
      break;
    }
    if (/^(?:-[nc]|--(?:lines|bytes))(?:=?[+-]?\d+)?$/.test(arg)) {
      const [, option, number] = /^(-[nc]|--(?:lines|bytes))=?(.*)$/.exec(arg);
      count = number || args[++i] || "";
      bytes = option === "-c" || option === "--bytes";
    } else if (/^-\d+$/.test(arg)) {
      count = arg.slice(1);
      bytes = false;
    } else if (/^[+-]\d+$/.test(arg)) count = arg;
    else if (!arg.startsWith("-") && arg !== "+") paths.push(arg);
  }
  const offset = Number(count) - 1;
  const lineLimit = name === "tail" && !bytes && /^\+[1-9]\d*$/.test(count) && Number.isSafeInteger(offset + LINE_LIMIT)
    ? offset + LINE_LIMIT : LINE_LIMIT;
  return { paths, bounded: /^\d+$/.test(count) && Number(count) <= LINE_LIMIT, lineLimit };
}

function sedBounded({ quiet, scripts, externalScript }) {
  if (externalScript) return false;
  const commands = scripts.flatMap((value) => (value ?? "").split(/[;\n]/)).map((value) => value.trim()).filter(Boolean);
  if (commands.length === 1 && /^[1-9]\d*\s*q$/.test(commands[0])) {
    return Number.parseInt(commands[0], 10) <= LINE_LIMIT;
  }
  if (!quiet) return false;
  let lines = 0;
  for (const command of commands) {
    const match = /^([1-9]\d*)\s*(?:,\s*(\+?)(\d+)\s*)?p$/.exec(command);
    if (!match) return false;
    const [, start, relative, end] = match;
    lines += relative ? Number(end) + 1 : end ? Math.max(1, Number(end) - Number(start) + 1) : 1;
  }
  return lines > 0 && lines <= LINE_LIMIT;
}

function gitApplyWrites(args) {
  let i = 0;
  for (; i < args.length && args[i].startsWith("-"); i++) {
    if (GIT_VALUES.has(args[i])) i++;
  }
  if (args[i] !== "apply") return false;
  const options = beforeEndOptions(args.slice(i + 1));
  return !options.includes("--check") && (options.includes("--apply")
    || !options.some((opt) => ["--stat", "--numstat", "--summary"].includes(opt)));
}

function copyTargets(name, args, cwd) {
  const options = beforeEndOptions(args);
  const rsync = name === "rsync";
  const directory = rsync ? undefined : optionValue(args, "-t", "--target-directory");
  const files = positional(args, rsync
    ? ["-e", "-f", "-M", "-T", "--rsh", "--filter", "--remote-option", "--temp-dir", "--files-from", "--exclude", "--include", "--exclude-from", "--include-from", "--compare-dest", "--copy-dest", "--link-dest", "--bwlimit", "--out-format", "--log-file", "--backup-dir", "--suffix"]
    : ["-t", "--target-directory"]);
  const target = directory ?? files.pop();
  if (!files.length && !directory) return [];
  if (rsync && target && /^(?:rsync:\/\/|[^/]+:)/.test(target)) return [];
  const dest = target && shellPath(cwd, target);
  const intoDirectory = !rsync && (directory !== undefined || (!options.some((arg) => arg === "-T" || arg === "--no-target-directory")
    && dest && isDirectory(dest)));
  const destinations = intoDirectory ? files.map((source) => {
    return /[$\0]/.test(source) ? source : under(target, basename(source));
  }) : [target];
  return name === "mv" ? [...files, ...destinations] : destinations;
}

export function shellFileAccess({ name, args, redirects, pipedArgs }, cwd) {
  const writes = [];
  const inputs = [];
  let reads = [];
  let bounded = false;
  let lineLimit = LINE_LIMIT;
  let unknownTarget = false;
  for (const [op, path] of redirects) {
    if (op === "<" || op === "<>") inputs.push(path);
    if ((op.includes(">") && op !== "<<<") && !(op === ">&" && /^(?:\d+-?|-)$/.test(path))) writes.push(path);
  }
  if (name === "cat") reads = positional(args);
  if (name === "nl") reads = positional(args, ["-b", "-d", "-f", "-h", "-i", "-l", "-n", "-s", "-v", "-w", "--body-numbering", "--section-delimiter", "--footer-numbering", "--header-numbering", "--line-increment", "--join-blank-lines", "--number-format", "--number-separator", "--starting-line-number", "--number-width"]);
  if (name === "head" || name === "tail") ({ paths: reads, bounded, lineLimit } = edgeRead(name, args));
  if (["sed", "gsed", "perl", "ruby"].includes(name)) {
    const edit = editor(name, args);
    if (edit.inPlace) {
      if (pipedArgs) unknownTarget = true;
      writes.push(...edit.paths);
    }
    if (name === "sed" || name === "gsed") {
      reads = edit.paths;
      bounded = sedBounded(edit);
      for (const script of edit.scripts) {
        for (const match of (script ?? "").matchAll(/(?:^|[;\n])\s*[\d,$! ]*[wW]\s+([^;\n]+)/g)) writes.push(match[1].trim());
      }
    }
  }
  if ((name === "awk" || name === "gawk") && args.some((arg, i) => (arg === "-i" || arg === "--include") && args[i + 1] === "inplace" || arg === "--include=inplace" || arg === "-iinplace")) {
    const files = positional(args, ["-i", "--include", "-v", "--assign", "-F", "--field-separator", "-f", "--file", "-e", "--source"]);
    const programOption = args.some((arg) => /^(?:-[ef]|--(?:file|source)(?:=|$))/.test(arg));
    writes.push(...files.slice(programOption ? 0 : 1).filter((file) => !/^\w+=/.test(file)));
    if (pipedArgs) unknownTarget = true;
  }
  if (WRITERS.has(name)) {
    const withValues = name === "truncate" ? ["-s", "--size", "-r", "--reference"]
      : name === "touch" ? ["-d", "-r", "-t", "--date", "--reference"] : [];
    writes.push(...positional(args, withValues));
  }
  if (COPIERS.has(name)) writes.push(...copyTargets(name, args, cwd));
  if (pipedArgs && (WRITERS.has(name) || COPIERS.has(name))) unknownTarget = true;
  if (name === "curl") {
    const outputDir = optionValue(args, undefined, "--output-dir");
    const outputs = [];
    for (let i = 0; i < args.length && args[i] !== "--"; i++) {
      const arg = args[i];
      if (arg === "-o" || arg === "--output") outputs.push(args[++i]);
      else if (arg.startsWith("-o") || arg.startsWith("--output=")) outputs.push(arg.slice(arg.startsWith("--") ? 9 : 2));

    }
    writes.push(...outputs.map((path) => path && path !== "-" ? under(outputDir, path) : path));
  }
  if (name === "dd") writes.push(...args.filter((arg) => arg.startsWith("of=")).map((arg) => arg.slice(3)));
  if (name === "git" && gitApplyWrites(args)) unknownTarget = true;
  if (name === "patch" && !beforeEndOptions(args).includes("--dry-run")) {
    const files = positional(args, ["-i", "--input", "-d", "--directory", "-p", "--strip", "-o", "--output"], { keepDash: true });
    const input = optionValue(args, "-i", "--input") ?? files[1];
    const original = files[0];
    if (!original || original === "-" || !input || input === "-" || redirects.some(([op]) => op.startsWith("<"))) unknownTarget = true;
    else {
      const folder = optionValue(args, "-d", "--directory");
      const output = optionValue(args, "-o", "--output");
      writes.push(...[original, output].filter(Boolean).map((path) => under(folder, path)));
    }
  }
  if (FILE_READERS.has(name)) reads.push(...inputs);
  const files = (paths) => paths.filter((path) => path && path !== "-");
  return { writes: files(writes), reads: files(reads), bounded, lineLimit, unknownTarget };
}

export function shellPath(cwd, path) {
  const expanded = path.replace(/^~(?=\/|$)/, homedir()).replace(/^\$(?:\{(HOME|TMPDIR|PWD)\}|(HOME|TMPDIR|PWD)(?=\/|$))/, (value, braced, bare) => {
    const name = braced ?? bare;
    return name === "PWD" ? cwd : process.env[name] ?? value;
  });
  if (!/[$\0]/.test(expanded)) return resolve(cwd, expanded);
}

export function* shellSteps(command, cwd) {
  const scopes = [];
  let pushed = [];
  for (const step of shellCommands(command)) {
    if (step.scope === "enter") {
      scopes.push({ cwd, pushed });
      pushed = [...pushed];
      yield step;
    } else if (step.scope === "exit") {
      ({ cwd, pushed } = scopes.pop());
      yield step;
    } else {
      const workdir = cwd && step.directory ? shellPath(cwd, step.directory) : cwd;
      let dest;
      if (workdir && ["cd", "pushd"].includes(step.name)) {
        const path = positional(step.args, [], { keepDash: true })[0];
        if (step.name === "pushd" && !path && pushed.length && !step.args.length) dest = pushed.at(-1);
        else if (path !== "-" && !(step.name === "pushd" && (!path || /^[+-]\d+$/.test(path)))) dest = shellPath(workdir, path ?? homedir());
      } else if (step.name === "popd") dest = pushed.at(-1);
      const changesDir = ["cd", "pushd", "popd"].includes(step.name);
      yield { ...step, cwd: workdir, unknownTarget: !workdir || changesDir && !dest };
      if (changesDir && !["|", "&"].includes(step.separator)) {
        if (!dest) cwd = undefined;
        else if (isDirectory(dest)) {
          if (step.name === "popd" || (step.name === "pushd" && !step.args.length)) pushed.pop();
          if (step.name === "pushd") pushed.push(cwd);
          cwd = dest;
        }
      }
    }
  }
}

export function shellAccess(command, cwd) {
  const writes = [];
  const unboundedReads = [];
  let unknownTarget = false;
  let pipedCat;
  function finishCat(next, access) {
    if (!pipedCat) return;
    const bounded = !next?.pipedArgs && (next?.name === "head" && access.bounded && access.reads.length === 0
      || next?.name === "wc" && next.args.length === 1 && ["-l", "--lines"].includes(next.args[0]));
    if (!bounded) unboundedReads.push(...pipedCat);
    pipedCat = undefined;
  }
  for (const step of shellSteps(command, cwd)) {
    if (step.scope || !step.cwd) {
      finishCat();
      unknownTarget ||= step.unknownTarget === true;
      continue;
    }
    const access = shellFileAccess(step, step.cwd);
    finishCat(step, access);
    unknownTarget ||= step.unknownTarget || access.unknownTarget;
    for (const path of access.writes) {
      const target = shellPath(step.cwd, path);
      if (target) writes.push(target);
      else unknownTarget = true;
    }
    if (!access.bounded) {
      const reads = access.reads.map((path) => shellPath(step.cwd, path)).filter(Boolean)
        .map((path) => ({ path, lineLimit: access.lineLimit }));
      if (step.name === "cat" && step.separator === "|" && step.redirects.every(([op]) => op === "<")) pipedCat = reads;
      else unboundedReads.push(...reads);
    }
  }
  finishCat();
  return { writes, unboundedReads, unknownTarget };
}
