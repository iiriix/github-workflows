// Runs the action scripts the way the composite actions do: INPUT_* env vars, GITHUB_OUTPUT file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasRelease, prependRelease } from "../actions/update-changelog/index.mjs";
import { buildMetadata, toPlainText } from "../actions/amo-submit/metadata.mjs";

const root = new URL("..", import.meta.url).pathname;

function runAction(script, inputs, cwd) {
  const dir = mkdtempSync(join(tmpdir(), "gha-"));
  const outFile = join(dir, "output");
  writeFileSync(outFile, "");
  const env = { PATH: process.env.PATH, GITHUB_OUTPUT: outFile, RUNNER_TEMP: dir };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.replace(/-/g, "_").toUpperCase()}`] = v;
  const res = spawnSync("node", [join(root, script)], { cwd, env, encoding: "utf8" });
  const outputs = {};
  const re = /^([\w-]+)<<(EOF_[\w-]+)\n([\s\S]*?)\n\2$/gm;
  for (const m of readFileSync(outFile, "utf8").matchAll(re)) outputs[m[1]] = m[3];
  return { status: res.status, stdout: res.stdout, outputs };
}

function repo(commits, tags = {}) {
  const dir = mkdtempSync(join(tmpdir(), "repo-"));
  const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  commits.forEach((msg, i) => {
    git("commit", "-q", "--allow-empty", "-m", msg);
    if (tags[i]) git("tag", tags[i]);
  });
  return dir;
}

test("next-version", async (t) => {
  const script = "actions/next-version/index.mjs";

  await t.test("no tag: bumps from base-version over all history", () => {
    const dir = repo(["add initial files", "add ir domain", "feat: choose quality"]);
    const { status, outputs } = runAction(script, { "base-version": "1.1.0" }, dir);
    assert.equal(status, 0);
    assert.equal(outputs.release, "true");
    assert.equal(outputs.version, "1.2.0");
    assert.equal(outputs.tag, "v1.2.0");
    assert.equal(outputs["previous-tag"], "");
    assert.match(outputs.notes, /### Features\n\n- choose quality/);
  });

  await t.test("since the latest tag only", () => {
    const dir = repo(["feat: a", "fix: b", "chore: c"], { 0: "v1.0.0" });
    const { outputs } = runAction(script, {}, dir);
    assert.equal(outputs.version, "1.0.1");
    assert.equal(outputs["previous-tag"], "v1.0.0");
    assert.doesNotMatch(outputs.notes, /- a /);
  });

  await t.test("nothing releasable", () => {
    const dir = repo(["feat: a", "docs: b", "ci: c"], { 0: "v0.1.0" });
    const { status, outputs } = runAction(script, {}, dir);
    assert.equal(status, 0);
    assert.equal(outputs.release, "false");
    assert.equal(outputs.version, "0.1.0");
  });

  await t.test("force-bump", () => {
    const dir = repo(["feat: a", "docs: b"], { 0: "v1.0.0" });
    assert.equal(runAction(script, { "force-bump": "major" }, dir).outputs.version, "2.0.0");
    assert.equal(runAction(script, { "force-bump": "huge" }, dir).status, 1);
  });

  await t.test("0.x: breaking -> minor", () => {
    const dir = repo(["feat: a", "feat!: b"], { 0: "v0.1.0" });
    assert.equal(runAction(script, {}, dir).outputs.version, "0.2.0");
  });

  await t.test("shallow clone is an error", () => {
    const src = repo(["feat: a", "fix: b"]);
    const dir = mkdtempSync(join(tmpdir(), "shallow-"));
    execFileSync("git", ["clone", "-q", "--depth", "1", `file://${src}`, dir]);
    const { status, stdout } = runAction(script, {}, dir);
    assert.equal(status, 1);
    assert.match(stdout, /fetch-depth: 0/);
  });
});

test("conventional-title", async (t) => {
  const script = "actions/conventional-title/index.mjs";
  const cwd = tmpdir();
  await t.test("accepts", () => assert.equal(runAction(script, { title: "feat(quality): pick 720p" }, cwd).status, 0));
  await t.test("rejects free text", () => assert.equal(runAction(script, { title: "Add ir domain" }, cwd).status, 1));
  await t.test("rejects unknown type", () => assert.equal(runAction(script, { title: "feature: x" }, cwd).status, 1));
  await t.test("require-scope", () =>
    assert.equal(runAction(script, { title: "fix: x", "require-scope": "true" }, cwd).status, 1));
});

test("update-changelog", () => {
  const notes = "### Features\n\n- a\n";
  const first = prependRelease("", { version: "1.2.0", date: "2026-11-26", notes, compareUrl: "" });
  assert.equal(first, "# Changelog\n\n## 1.2.0 (2026-11-26)\n\n### Features\n\n- a\n");
  const second = prependRelease(first, { version: "1.3.0", date: "2026-12-01", notes: "### Bug fixes\n\n- b", compareUrl: "u" });
  assert.equal(
    second,
    "# Changelog\n\n## [1.3.0](u) (2026-12-01)\n\n### Bug fixes\n\n- b\n\n## 1.2.0 (2026-11-26)\n\n### Features\n\n- a\n",
  );
  assert.equal(hasRelease(second, "1.3.0"), true);
  assert.equal(hasRelease(second, "1.2.0"), true);
  assert.equal(hasRelease(second, "1.2"), false);
  assert.equal(hasRelease(second, "1.3.00"), false);
});

test("amo metadata", () => {
  const md = "### Features\n\n- **quality:** choose 720p ([1111111](https://x/commit/1111111aaaa))\n- keep snake_case_names\n";
  assert.equal(toPlainText(md), "Features:\n\n- quality: choose 720p\n- keep snake_case_names");
  assert.equal(toPlainText("_No user-facing changes._\n"), "No user-facing changes.");
  assert.deepEqual(buildMetadata({ notes: md, extra: { version: { license: "MIT" } } }), {
    version: { license: "MIT", release_notes: { "en-US": "Features:\n\n- quality: choose 720p\n- keep snake_case_names" } },
  });
  assert.deepEqual(buildMetadata({ notes: "" }), {});
});
