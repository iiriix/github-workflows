// Works out the next SemVer version from the latest version tag and the Conventional Commits since.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  bumpFor, incSemver, latestTag, parseCommit, parseSemver, renderNotes,
} from "../../lib/conventional.mjs";
import { boolInput, input, listInput, notice, run, setOutput } from "../../lib/gha.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

run(async () => {
  const prefix = input("tag-prefix", "v");
  const baseVersion = input("base-version", "0.0.0");
  const forceBump = input("force-bump");
  const minorTypes = listInput("minor-types", ["feat"]);
  const patchTypes = listInput("patch-types", ["fix", "perf", "revert"]);
  const preMajorBreakingIsMinor = boolInput("pre-major-breaking-is-minor", true);
  const commitUrl = input("commit-url");

  if (!parseSemver(baseVersion)) throw new Error(`base-version "${baseVersion}" is not MAJOR.MINOR.PATCH`);
  if (forceBump && !["patch", "minor", "major"].includes(forceBump)) {
    throw new Error(`force-bump must be patch, minor or major, got "${forceBump}"`);
  }
  if (git("rev-parse", "--is-shallow-repository").trim() === "true") {
    throw new Error("the repository is a shallow clone; check it out with `fetch-depth: 0`");
  }

  const tags = git("tag", "--merged", "HEAD", "--list", `${prefix}*`).split("\n").filter(Boolean);
  const latest = latestTag(tags, prefix);
  const previousVersion = latest?.version ?? baseVersion;
  const range = latest ? `${latest.tag}..HEAD` : "HEAD";

  // %x1e between commits, %x1f between hash and message. --no-merges: merge commits carry no type.
  const raw = git("log", "--no-merges", "--format=%H%x1f%B%x1e", range);
  const all = raw.split("\x1e").map((s) => s.trim()).filter(Boolean).map((entry) => {
    const [sha, message = ""] = entry.split("\x1f");
    return { sha, message };
  });
  const commits = all.map(({ sha, message }) => parseCommit(sha, message)).filter(Boolean);

  console.log(`Latest version tag: ${latest?.tag ?? `(none, using base version ${baseVersion})`}`);
  console.log(`${all.length} commit(s) since, ${commits.length} conventional:`);
  for (const { sha, message } of all) {
    const c = commits.find((x) => x.sha === sha);
    const kind = c ? `${c.type}${c.breaking ? "!" : ""}` : "(ignored)";
    console.log(`  ${sha.slice(0, 7)} ${kind.padEnd(10)} ${message.split("\n")[0]}`);
  }

  const bump = forceBump || bumpFor(commits, { minorTypes, patchTypes });
  const release = Boolean(bump);
  const version = release ? incSemver(previousVersion, bump, { preMajorBreakingIsMinor }) : previousVersion;
  const notes = release ? renderNotes(commits, { commitUrl: commitUrl || null }) : "";
  const notesFile = join(process.env.RUNNER_TEMP || tmpdir(), `release-notes-${version}.md`);
  writeFileSync(notesFile, notes);

  if (release) notice(`Next version: ${prefix}${version} (${bump} bump from ${previousVersion})`);
  else notice(`No release: no feat/fix/breaking commits since ${latest?.tag ?? "the start"}`);

  setOutput("release", release);
  setOutput("bump", bump ?? "");
  setOutput("version", version);
  setOutput("tag", `${prefix}${version}`);
  setOutput("previous-version", previousVersion);
  setOutput("previous-tag", latest?.tag ?? "");
  setOutput("notes", notes);
  setOutput("notes-file", notesFile);
});
