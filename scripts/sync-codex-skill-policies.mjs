import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const skills = fileURLToPath(new URL("../skills/", import.meta.url));
const policy = "policy:\n  allow_implicit_invocation: false\n";

for (const entry of readdirSync(skills, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const skill = join(skills, entry.name, "SKILL.md");
  if (!existsSync(skill)) continue;
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(readFileSync(skill, "utf8"))?.[1] ?? "";
  const explicitOnly = /^disable-model-invocation:[ \t]*true[ \t]*$/m.test(frontmatter);
  const path = join(skills, entry.name, "agents", "openai.yaml");
  const existing = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (explicitOnly && existing === null) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, policy, { flag: "wx" });
  } else if (explicitOnly && existing !== policy) {
    throw new Error(`Refusing to overwrite custom skill metadata at ${path}`);
  } else if (!explicitOnly && existing === policy) {
    rmSync(path);
  }
}
