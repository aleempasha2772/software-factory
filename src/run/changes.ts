import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git, hideSecrets, isPrivate, realFile } from "../scan/files.js";

const MAX_DIFF = 100_000; // characters

// Every file that differs from the last commit, new files included. This comes from Git, not from what an agent says.
export function changedFiles(root: string): string[] {
  return git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames")
    .split("\0").filter(Boolean).map((line) => line.slice(3)).sort();
}
export const currentCommit = (root: string) => git(root, "rev-parse", "HEAD").trim();

export function diffOf(root: string, paths: string[]): string {
  const safe = paths.filter((p) => !isPrivate(p));
  if (!safe.length) return "";
  const names = (...flags: string[]) => new Set(git(root, "--literal-pathspecs", ...flags, "--", ...safe).split("\0").filter(Boolean));
  const untracked = names("ls-files", "-z", "--others", "--exclude-standard");
  const tracked = safe.filter((p) => !untracked.has(p));
  const old = tracked.length ? git(root, "--literal-pathspecs", "diff", "--no-ext-diff", "--no-color", "HEAD", "--", ...tracked) : "";
  const isReal = realFile(root);
  const created = [...untracked].map((p) => !isReal(p) ? `new link ${p} (evsf does not open links)\n` : `new file ${p}\n${readFileSync(join(root, p), "utf8").split("\n").map((l) => `+${l}`).join("\n")}\n`).join("");
  const all = hideSecrets(old + created);
  return all.length > MAX_DIFF ? `${all.slice(0, MAX_DIFF)}\n(The diff is longer. Open the other changed files yourself.)` : all;
}
