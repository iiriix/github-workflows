// Prepends a release section to a Markdown changelog (creating the file when it's missing).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { input, notice, run } from "../../lib/gha.mjs";

const HEADER = "# Changelog";

export function prependRelease(existing, { version, date, notes, compareUrl }) {
  const title = compareUrl ? `[${version}](${compareUrl})` : version;
  const section = `## ${title} (${date})\n\n${notes.trim()}\n`;
  let body = existing.replace(/\r\n/g, "\n").trim();
  if (body.startsWith(HEADER)) body = body.slice(HEADER.length).trim();
  return `${HEADER}\n\n${section}${body ? `\n${body}\n` : ""}`;
}

export function hasRelease(existing, version) {
  const v = version.replace(/\./g, "\\.");
  return new RegExp(`^## \\[?${v}[\\]\\s(]`, "m").test(existing);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(async () => {
    const file = input("file", "CHANGELOG.md");
    const version = input("version");
    if (!version) throw new Error("input version is required");
    const notes = readFileSync(input("notes-file"), "utf8");
    const date = input("date", new Date().toISOString().slice(0, 10));
    const compareUrl = input("compare-url");

    const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (hasRelease(existing, version)) {
      notice(`${file} already has a section for ${version}; left unchanged`);
      return;
    }
    writeFileSync(file, prependRelease(existing, { version, date, notes, compareUrl }));
    notice(`Added ${version} to ${file}`);
  });
}
