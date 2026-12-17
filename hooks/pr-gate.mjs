import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";

const requiredPasses = ["deslop", "no-comments", "technical-writing", "unslop"].map((name) => ({
  name,
  Skill: new RegExp(`(?:^|:)${name}$`),
  Read: new RegExp(`(?:^|/)skills/${name}/SKILL\\.md$`),
  slash: new RegExp(`<command-name>/(?:[^<:/\\s]+:)?${name}</command-name>`),
}));

function createsPr(command) {
  const unquoted = command.replace(/"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[^\n]/g, "\0");
  return /(?:^|[\n;&|(])[ \t]*gh[ \t]+pr[ \t]+create(?=$|[\s;&|()<>])/.test(unquoted);
}

function missingPasses(transcript) {
  const missing = new Set(requiredPasses);
  const record = (kind, value) => {
    if (typeof value !== "string") return;
    for (const pass of missing) {
      if (pass[kind].test(value)) missing.delete(pass);
    }
  };

  for (const line of transcript.split("\n")) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const content = entry?.message?.content;
    if (entry?.type === "assistant" && Array.isArray(content)) {
      for (const item of content) {
        if (item?.type !== "tool_use") continue;
        if (item.name === "Skill") record("Skill", item.input?.skill);
        if (item.name === "Read") record("Read", item.input?.file_path);
      }
    }
    if (entry?.type === "user") {
      record("slash", content);
      if (Array.isArray(content)) {
        for (const item of content) {
          if (item?.type === "text") record("slash", item.text);
        }
      }
    }
    if (!missing.size) break;
  }
  return [...missing].map(({ name }) => name);
}

function main() {
  if (process.env.FLATPAPER_PR_GATE === "off") return;
  let transcript;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    const command = input?.tool_input?.command;
    if (input?.tool_name !== "Bash" || typeof command !== "string" || !createsPr(command)) return;
    if (typeof input.transcript_path !== "string") return;
    const fd = openSync(input.transcript_path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      if (!fstatSync(fd).isFile()) return;
      transcript = readFileSync(fd, "utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return;
  }

  const missing = missingPasses(transcript);
  if (!missing.length) return;
  console.error(`gh pr create is blocked. This session is missing these cleanup passes: ${missing.join(", ")}.`);
  console.error("Run the missing passes, then retry. Set FLATPAPER_PR_GATE=off in the environment to disable the gate.");
  process.exitCode = 2;
}

main();
