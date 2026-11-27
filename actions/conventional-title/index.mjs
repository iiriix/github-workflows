// Fails when a pull request title isn't a Conventional Commits header with an allowed type.
import { DEFAULT_TYPES, parseHeader } from "../../lib/conventional.mjs";
import { error, input, listInput, notice, run } from "../../lib/gha.mjs";

run(async () => {
  const title = input("title");
  const types = listInput("types", DEFAULT_TYPES);
  const requireScope = input("require-scope", "false") === "true";

  const parsed = parseHeader(title);
  const problems = [];
  if (!parsed) {
    problems.push('it must look like "type(optional scope)!: subject", e.g. "feat(quality): pick 720p by default"');
  } else {
    if (!types.includes(parsed.type)) problems.push(`type "${parsed.type}" isn't one of: ${types.join(", ")}`);
    if (requireScope && !parsed.scope) problems.push("a scope is required");
  }

  if (problems.length) {
    for (const p of problems) error(`PR title "${title}": ${p}`, "Conventional PR title");
    throw new Error("the PR title is used as the squash-merge commit message, which decides the next version");
  }
  const effect = parsed.breaking ? "major" : parsed.type === "feat" ? "minor" : ["fix", "perf", "revert"].includes(parsed.type) ? "patch" : "no";
  notice(`PR title OK: ${parsed.type}${parsed.breaking ? "!" : ""}, ${effect} release when merged`);
});
