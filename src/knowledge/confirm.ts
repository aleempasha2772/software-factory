import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hash, loadManifest, saveManifest } from "../generate/write.js";
import { git } from "../scan/files.js";

const DRAFT_LINE = /^> Status: DRAFT.*$/m;

// Documents that a person still has to check. The status line in the file counts too:
// someone may have replaced a confirmed document with our newer .new version.
export function drafts(root: string): string[] {
  return Object.entries(loadManifest(root)).filter(([path, entry]) => {
    if (entry.status === "ready" || !existsSync(join(root, path))) return false;
    return entry.status === "draft" || DRAFT_LINE.test(readFileSync(join(root, path), "utf8"));
  }).map(([path]) => path).sort();
}

function currentCommit(root: string): string {
  try { return `at commit ${git(root, "rev-parse", "--short", "HEAD").trim()}`; }
  catch { return "before the first commit"; }
}

// Returns a problem to show the user, or nothing when the file is confirmed.
export function confirmFile(root: string, path: string, today = new Date()): string | undefined {
  const file = join(root, path);
  const text = readFileSync(file, "utf8");
  if (/^## Needs review/m.test(text)) return `${path} still has a "Needs review" part. Fix or delete it first.`;

  const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const status = `> Status: CONFIRMED on ${day}, ${currentCommit(root)}.`;
  // If the person removed the status line, put it back at the top
  const done = DRAFT_LINE.test(text) ? text.replace(DRAFT_LINE, status) : `${status}\n\n${text}`;
  writeFileSync(file, done);

  const manifest = loadManifest(root);
  manifest[path] = { ...manifest[path], hash: hash(done), status: "confirmed" };
  saveManifest(root, manifest);
  return undefined;
}
