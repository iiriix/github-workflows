import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bumpFor, incSemver, latestTag, parseCommit, parseHeader, renderNotes,
} from "../lib/conventional.mjs";

test("parseHeader", async (t) => {
  const cases = [
    ["feat: add x", { type: "feat", scope: null, breaking: false, subject: "add x" }],
    ["fix(quality): pick 720p", { type: "fix", scope: "quality", breaking: false, subject: "pick 720p" }],
    ["feat(api)!: drop v1", { type: "feat", scope: "api", breaking: true, subject: "drop v1" }],
    ["refactor!: rename", { type: "refactor", scope: null, breaking: true, subject: "rename" }],
    ["FEAT: shouty", { type: "feat", scope: null, breaking: false, subject: "shouty" }],
    ["add ir domain", null],
    ["feat:missing space", null],
    ["feat: ", null],
    ["feat(): empty scope", null],
    ['Revert "feat: x"', null],
    ["Merge pull request #1 from a/b", null],
  ];
  for (const [header, want] of cases) {
    await t.test(header, () => assert.deepEqual(parseHeader(header), want));
  }
});

test("parseCommit detects BREAKING CHANGE footers", () => {
  const c = parseCommit("abc", "feat: new storage\n\nBody text.\n\nBREAKING CHANGE: settings are reset\nacross two lines\nRefs: #12\n");
  assert.equal(c.breaking, true);
  assert.equal(c.breakingNote, "settings are reset\nacross two lines");
  assert.equal(parseCommit("abc", "fix: x\n\nBREAKING-CHANGE: y").breakingNote, "y");
  assert.equal(parseCommit("abc", "fix: x\n\nmentions BREAKING CHANGE: inline").breaking, false);
  assert.equal(parseCommit("abc", "chore: x").breaking, false);
});

test("bumpFor", async (t) => {
  const c = (type, breaking = false) => ({ type, breaking });
  const cases = [
    ["nothing", [], null],
    ["chores only", [c("chore"), c("docs"), c("ci")], null],
    ["fix", [c("chore"), c("fix")], "patch"],
    ["perf", [c("perf")], "patch"],
    ["feat beats fix", [c("fix"), c("feat")], "minor"],
    ["breaking chore", [c("feat"), c("chore", true)], "major"],
  ];
  for (const [name, commits, want] of cases) {
    await t.test(name, () => assert.equal(bumpFor(commits), want));
  }
  await t.test("custom types", () => assert.equal(bumpFor([c("deps")], { patchTypes: ["deps"] }), "patch"));
});

test("incSemver", async (t) => {
  const cases = [
    ["1.1.0", "patch", {}, "1.1.1"],
    ["1.1.3", "minor", {}, "1.2.0"],
    ["1.4.3", "major", {}, "2.0.0"],
    ["0.1.0", "patch", {}, "0.1.1"],
    ["0.1.2", "minor", {}, "0.1.3"],
    ["0.1.2", "major", {}, "0.2.0"],
    ["0.0.0", "minor", {}, "0.0.1"],
    ["0.1.2", "minor", { preMajorBreakingIsMinor: false }, "0.2.0"],
    ["0.1.2", "major", { preMajorBreakingIsMinor: false }, "1.0.0"],
  ];
  for (const [from, bump, opts, want] of cases) {
    await t.test(`${from} ${bump} ${JSON.stringify(opts)}`, () => assert.equal(incSemver(from, bump, opts), want));
  }
  await t.test("rejects bad input", () => {
    assert.throws(() => incSemver("1.0", "patch"));
    assert.throws(() => incSemver("1.0.0", "huge"));
  });
});

test("latestTag picks the highest strict version tag", () => {
  const tags = ["v1.2.0", "v1.10.0", "v1.9.9", "v2.0.0-rc.1", "v1", "v1.10", "release-3", "x1.99.0"];
  assert.deepEqual(latestTag(tags), { tag: "v1.10.0", version: "1.10.0" });
  assert.deepEqual(latestTag(["1.0.0", "2.0.0"], ""), { tag: "2.0.0", version: "2.0.0" });
  assert.equal(latestTag([]), null);
});

test("renderNotes", () => {
  const commits = [
    parseCommit("1111111aaaa", "feat(quality): choose 720p"),
    parseCommit("2222222bbbb", "fix: unmute on Android"),
    parseCommit("3333333cccc", "chore: tidy"),
    parseCommit("4444444dddd", "feat!: new settings\n\nBREAKING CHANGE: settings are reset"),
  ];
  assert.equal(
    renderNotes(commits, { commitUrl: "https://x/commit" }),
    [
      "### ⚠ Breaking changes",
      "",
      "- settings are reset ([4444444](https://x/commit/4444444dddd))",
      "",
      "### Features",
      "",
      "- **quality:** choose 720p ([1111111](https://x/commit/1111111aaaa))",
      "- new settings ([4444444](https://x/commit/4444444dddd))",
      "",
      "### Bug fixes",
      "",
      "- unmute on Android ([2222222](https://x/commit/2222222bbbb))",
      "",
    ].join("\n"),
  );
  assert.equal(renderNotes([commits[2]]), "_No user-facing changes._\n");
});
