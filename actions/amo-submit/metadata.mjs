// Writes the --amo-metadata JSON for `web-ext sign`: the version's release notes, as plain text
// (AMO shows release notes as text and only allows a few HTML tags), plus optional extra metadata.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { input, run, setOutput } from "../../lib/gha.mjs";

/** Markdown release notes -> plain text: "### Features" -> "Features:", links -> their text. */
export function toPlainText(markdown) {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+(.+)$/gm, "$1:")
    .replace(/\s*\(\[[0-9a-f]{7,}\]\([^)]*\)\)/g, "") // " ([abc1234](url))" commit links
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^_(.+)_$/gm, "$1") // whole-line emphasis only, so snake_case survives
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildMetadata({ notes = "", locale = "en-US", extra = {} }) {
  const meta = structuredClone(extra);
  const text = toPlainText(notes);
  if (text) {
    meta.version = { ...meta.version, release_notes: { ...meta.version?.release_notes, [locale]: text } };
  }
  return meta;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(async () => {
    const notesFile = input("release-notes-file");
    const extraFile = input("metadata-file");
    const meta = buildMetadata({
      notes: notesFile ? readFileSync(notesFile, "utf8") : "",
      locale: input("release-notes-locale", "en-US"),
      extra: extraFile ? JSON.parse(readFileSync(extraFile, "utf8")) : {},
    });
    const out = input("out");
    writeFileSync(out, JSON.stringify(meta, null, 2));
    console.log(`AMO metadata:\n${JSON.stringify(meta, null, 2)}`);
    setOutput("path", out);
  });
}
