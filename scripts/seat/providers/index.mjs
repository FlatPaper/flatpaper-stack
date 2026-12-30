import { agy } from "./agy.mjs";
import { claude } from "./claude.mjs";
import { codex } from "./codex.mjs";

/** @type {Record<string, import("../seat-run.mjs").Provider>} */
export const PROVIDERS = { codex, claude, agy };
