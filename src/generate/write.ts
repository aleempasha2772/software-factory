import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DIR } from "../config/config.js";
import { git } from "../scan/files.js";

type Status = "draft" | "confirmed" | "ready"; // "ready" = made from a template, nothing to confirm
interface Entry { hash: string; status: Status; input?: string }
export type Manifest = Record<string, Entry>;
export type Result = "created" | "updated" | "unchanged" | "kept yours, see .new";

export const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const manifestPath = (root: string) => join(root, DIR, "manifest.json");

export function loadManifest(root: string): Manifest {
  return existsSync(manifestPath(root)) ? JSON.parse(readFileSync(manifestPath(root), "utf8")) : {};
}
export function saveManifest(root: string, manifest: Manifest): void {
  mkdirSync(join(root, DIR), { recursive: true });
  writeFileSync(manifestPath(root), JSON.stringify(manifest, null, 2) + "\n");
}

// The one place that writes generated files. It never overwrites a person's work.
export function writeSafely(root: string, path: string, text: string, status: Status, input?: string): Result {
  const manifest = loadManifest(root);
  const file = join(root, path);
  const entry = manifest[path];
  const current = existsSync(file) ? readFileSync(file, "utf8") : undefined;

  if (current === text) {
    // Refresh the entry: the person may have accepted our .new version, so the old hash is out of date
    manifest[path] = { hash: hash(text), status: entry?.status === "confirmed" ? "confirmed" : status, input };
    saveManifest(root, manifest);
    return "unchanged";
  }
  const isTheirs = current !== undefined && (!entry || entry.hash !== hash(current) || entry.status === "confirmed");
  mkdirSync(dirname(file), { recursive: true });
  if (isTheirs) {
    writeFileSync(file + ".new", text);
    if (entry) { entry.input = input; saveManifest(root, manifest); }
    return "kept yours, see .new";
  }
  writeFileSync(file, text);
  manifest[path] = { hash: hash(text), status, input };
  saveManifest(root, manifest);
  return current === undefined ? "created" : "updated";
}

// Hides the factory from Git on this computer only. The project's own .gitignore is not touched.
export function hideFromGit(root: string): void {
  const file = resolve(root, git(root, "rev-parse", "--git-path", "info/exclude").trim());
  const start = "# software-factory start", end = "# software-factory end";
  const old = existsSync(file) ? readFileSync(file, "utf8") : "";
  const rest = old.replace(new RegExp(`\\n?${start}[\\s\\S]*?${end}\\n?`), "\n").trimEnd();
  const paths = Object.keys(loadManifest(root)).filter((p) => !p.startsWith(DIR)).sort();
  // The .github line also covers a .new file next to a file that the team already had
  const lines = [start, `/${DIR}/`, "/.github/**/*.new", ...paths.flatMap((p) => [`/${p}`, `/${p}.new`]), end];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${rest}\n${lines.join("\n")}\n`.trimStart());
}
