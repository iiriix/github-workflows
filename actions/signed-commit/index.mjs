// Commits local files to a branch through the GraphQL createCommitOnBranch mutation. GitHub signs
// the commit (it shows as "Verified"), and expectedHeadOid makes it fail instead of overwriting
// when the branch moved on since the workflow started.
import { existsSync, readFileSync } from "node:fs";
import { input, notice, run, setOutput } from "../../lib/gha.mjs";

const MUTATION = `mutation($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid url } }
}`;

run(async () => {
  const token = input("token");
  const repository = input("repository", process.env.GITHUB_REPOSITORY);
  const branch = input("branch");
  const expectedHead = input("expected-head");
  const message = input("message");
  const files = input("files").split("\n").map((f) => f.trim()).filter(Boolean);
  const url = process.env.GITHUB_GRAPHQL_URL || "https://api.github.com/graphql";

  for (const [name, value] of Object.entries({ token, repository, branch, "expected-head": expectedHead, message })) {
    if (!value) throw new Error(`input ${name} is required`);
  }
  if (!files.length) throw new Error("input files is required");

  const additions = [];
  const deletions = [];
  for (const path of files) {
    if (existsSync(path)) additions.push({ path, contents: readFileSync(path).toString("base64") });
    else deletions.push({ path });
  }
  const [headline, ...rest] = message.split("\n");
  const variables = {
    input: {
      branch: { repositoryNameWithOwner: repository, branchName: branch },
      expectedHeadOid: expectedHead,
      message: { headline, ...(rest.join("\n").trim() && { body: rest.join("\n").trim() }) },
      fileChanges: { additions, deletions },
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "user-agent": "signed-commit-action" },
    body: JSON.stringify({ query: MUTATION, variables }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.errors?.length || !json.data?.createCommitOnBranch?.commit) {
    const detail = json.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`;
    throw new Error(`createCommitOnBranch on ${repository}@${branch} failed: ${detail}`);
  }
  const { oid, url: commitUrl } = json.data.createCommitOnBranch.commit;
  notice(`Committed ${files.join(", ")} to ${branch}: ${commitUrl}`);
  setOutput("sha", oid);
  setOutput("url", commitUrl);
});
