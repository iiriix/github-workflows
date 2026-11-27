// Conventional Commits (https://www.conventionalcommits.org/en/v1.0.0/) and SemVer helpers.
// Dependency-free so the composite actions can run it with the runner's own `node`.

const HEADER_RE =
  /^(?<type>[a-zA-Z]+)(?:\((?<scope>[^()\r\n]+)\))?(?<bang>!)?: (?<subject>\S.*)$/;
// A BREAKING CHANGE footer runs until the next footer token ("Token: " / "Token #") or the end.
const BREAKING_FOOTER_RE = /(?:^|\n)BREAKING[ -]CHANGE: (?<note>[\s\S]+?)(?=\n[\w-]+(?:: | #)|\s*$)/;
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export const DEFAULT_TYPES = [
  "feat", "fix", "perf", "revert", "docs", "style", "refactor", "test", "build", "ci", "chore",
];

const BUMPS = ["patch", "minor", "major"];

/** Parses a commit header ("type(scope)!: subject"). Returns null when it isn't conventional. */
export function parseHeader(header) {
  const m = HEADER_RE.exec(header.trim());
  if (!m) return null;
  const { type, scope, bang, subject } = m.groups;
  return { type: type.toLowerCase(), scope: scope?.trim() || null, breaking: Boolean(bang), subject: subject.trim() };
}

/** Parses a full commit message. Returns null when the header isn't conventional. */
export function parseCommit(sha, message) {
  const [header = "", ...rest] = message.replace(/\r\n/g, "\n").split("\n");
  const parsed = parseHeader(header);
  if (!parsed) return null;
  const body = rest.join("\n").trim();
  const footer = BREAKING_FOOTER_RE.exec(body);
  const breakingNote = footer ? footer.groups.note.trim() : null;
  return { sha, ...parsed, breaking: parsed.breaking || Boolean(footer), breakingNote };
}

/** The largest bump the commits call for, or null when none of them is releasable. */
export function bumpFor(commits, { minorTypes = ["feat"], patchTypes = ["fix", "perf", "revert"] } = {}) {
  let level = -1;
  for (const c of commits) {
    if (c.breaking) return "major";
    if (minorTypes.includes(c.type)) level = Math.max(level, 1);
    else if (patchTypes.includes(c.type)) level = Math.max(level, 0);
  }
  return level < 0 ? null : BUMPS[level];
}

export function parseSemver(version) {
  const m = SEMVER_RE.exec(version);
  return m ? m.slice(1, 4).map(Number) : null;
}

export function compareSemver(a, b) {
  const [pa, pb] = [parseSemver(a), parseSemver(b)];
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/**
 * Applies a bump. With `preMajorBreakingIsMinor` (the usual 0.x convention), a breaking change
 * before 1.0.0 bumps the minor version and a feature bumps the patch version, so 0.x never turns
 * into 1.0.0 by accident.
 */
export function incSemver(version, bump, { preMajorBreakingIsMinor = true } = {}) {
  const v = parseSemver(version);
  if (!v) throw new Error(`not a MAJOR.MINOR.PATCH version: "${version}"`);
  if (!BUMPS.includes(bump)) throw new Error(`unknown bump "${bump}"`);
  let [major, minor, patch] = v;
  if (major === 0 && preMajorBreakingIsMinor && bump !== "patch") {
    bump = bump === "major" ? "minor" : "patch";
  }
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** The highest `<prefix>MAJOR.MINOR.PATCH` tag in `tags`, ignoring anything else (pre-releases, floating tags). */
export function latestTag(tags, prefix = "v") {
  let best = null;
  for (const tag of tags) {
    if (!tag.startsWith(prefix)) continue;
    const version = tag.slice(prefix.length);
    if (!parseSemver(version)) continue;
    if (!best || compareSemver(version, best.version) > 0) best = { tag, version };
  }
  return best;
}

const SECTIONS = [
  ["breaking", "⚠ Breaking changes"],
  ["feat", "Features"],
  ["fix", "Bug fixes"],
  ["perf", "Performance"],
  ["revert", "Reverts"],
];

/** Markdown release notes (### sections) for the user-facing commits. */
export function renderNotes(commits, { commitUrl = null } = {}) {
  const line = (c, text = c.subject) => {
    const scope = c.scope ? `**${c.scope}:** ` : "";
    const short = c.sha.slice(0, 7);
    const ref = commitUrl ? `([${short}](${commitUrl}/${c.sha}))` : `(${short})`;
    return `- ${scope}${text} ${ref}`;
  };
  const out = [];
  for (const [key, title] of SECTIONS) {
    const items =
      key === "breaking"
        ? commits.filter((c) => c.breaking).map((c) => line(c, c.breakingNote ?? c.subject))
        : commits.filter((c) => c.type === key).map((c) => line(c));
    if (items.length) out.push(`### ${title}`, "", ...items, "");
  }
  return out.length ? out.join("\n").trimEnd() + "\n" : "_No user-facing changes._\n";
}
