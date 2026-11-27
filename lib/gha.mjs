// Minimal GitHub Actions runtime helpers (no @actions/core dependency).
import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

/** Reads an input passed to the script as an `INPUT_<NAME>` env var (dashes become underscores). */
export function input(name, fallback = "") {
  const value = process.env[`INPUT_${name.replace(/-/g, "_").toUpperCase()}`];
  return value === undefined || value.trim() === "" ? fallback : value.trim();
}

export function boolInput(name, fallback = false) {
  const value = input(name, String(fallback)).toLowerCase();
  if (["true", "1", "yes"].includes(value)) return true;
  if (["false", "0", "no"].includes(value)) return false;
  throw new Error(`input "${name}" must be true or false, got "${value}"`);
}

export function listInput(name, fallback = []) {
  const value = input(name);
  return value ? value.split(/[\s,]+/).filter(Boolean) : fallback;
}

/** Writes a (possibly multi-line) step output; prints it when not running in Actions. */
export function setOutput(name, value) {
  const text = String(value);
  const file = process.env.GITHUB_OUTPUT;
  if (!file) {
    console.log(`[output] ${name}=${text}`);
    return;
  }
  const delimiter = `EOF_${randomUUID()}`;
  appendFileSync(file, `${name}<<${delimiter}\n${text}\n${delimiter}\n`);
}

const escapeData = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

export const notice = (msg) => console.log(`::notice::${escapeData(msg)}`);
export const warning = (msg) => console.log(`::warning::${escapeData(msg)}`);
export const error = (msg, title = "") =>
  console.log(`::error${title ? ` title=${escapeData(title).replace(/[:,]/g, "")}` : ""}::${escapeData(msg)}`);

/** Runs `main`, turning a thrown error into an ::error annotation and exit code 1. */
export async function run(main) {
  try {
    await main();
  } catch (err) {
    error(err?.message ?? String(err));
    process.exitCode = 1;
  }
}
