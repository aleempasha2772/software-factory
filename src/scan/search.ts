import { readdirSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { DIR } from "../config/config.js";
import { isPrivate, listFiles, read, readSafe } from "./files.js";

const MAX_LINES = 200;
const MAX_WIDTH = 300;
const TIME_LIMIT = 20_000;

export interface Search { pattern: string; path?: string | undefined; glob?: string | undefined; ignoreCase?: boolean | undefined }

// The files that evsf made are hidden from Git, so listFiles doesn't know them. Runs and evals stay out: they hold raw test output.
function ownFiles(root: string, folder: string): string[] {
  let entries;
  try { entries = readdirSync(join(root, folder), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return [`${DIR}/runs`, `${DIR}/evals`].includes(path) ? [] : ownFiles(root, path);
    return entry.isFile() && !isPrivate(path) ? [path] : []; // no symbolic links
  });
}

// "*.js" fits in every folder, "src/**/*.{js,ts}" only from the top folder
function globRule(glob: string): RegExp {
  const parts = glob.replace(/^\.?\//, "").split(/(\*\*\/|\*+|\?|\{[^{}]*\})/).map((part) => {
    if (part === "**/") return "(?:.*/)?";
    if (/^\*+$/.test(part)) return part === "*" ? "[^/]*" : ".*";
    if (part === "?") return "[^/]";
    const plain = (text: string) => text.replace(/[.+^$()|[\]\\{}*?]/g, "\\$&");
    return /^\{.*\}$/.test(part) ? `(?:${part.slice(1, -1).split(",").map((p) => plain(p).replace(/\\\*/g, "[^/]*")).join("|")})` : plain(part);
  });
  return new RegExp(`^${glob.includes("/") ? "" : "(?:.*/)?"}${parts.join("")}$`);
}

function find(root: string, { pattern, path = "", glob, ignoreCase }: Search): string {
  const rule = new RegExp(pattern.replace(/^\(\?i\)/, ""), ignoreCase || pattern.startsWith("(?i)") ? "i" : "");
  const named = glob ? globRule(glob) : undefined;
  // evsf's own files are searched only when Copilot asks for them
  const own = [DIR, ".github"].find((folder) => path === folder || path.startsWith(`${folder}/`));
  const files = [...new Set([...listFiles(root), ...(own ? ownFiles(root, own) : [])])]
    .filter((file) => (!path || file === path || file.startsWith(`${path}/`)) && (!named || named.test(file) || (!!path && named.test(file.slice(path.length + 1)))));
  const found: string[] = [];
  for (const file of files) {
    // Search the cleaned text, not the real one: otherwise a search for a password would say whether it is there
    const text = readSafe(root, file);
    if (text.includes("\0")) continue; // not a text file
    const lines = text.split(/\r?\n/);
    const sameLines = lines.length === read(root, file).split(/\r?\n/).length; // removed text can move the lines
    for (const [i, line] of lines.entries()) {
      if (!rule.test(line)) continue;
      if (found.length === MAX_LINES) return `${found.join("\n")}\nOnly the first ${MAX_LINES} lines are shown. There are more: search again with a path or a glob.`;
      found.push(`${file}:${sameLines ? `${i + 1}:` : ""} ${line.trim().slice(0, MAX_WIDTH)}`);
    }
  }
  return found.length ? found.join("\n") : `Nothing found in ${files.length} files.`;
}

// Searches the project for Copilot, but never in files that look like secrets. `path` must already be checked to be inside the project.
// Copilot writes the pattern, and a bad one can take forever. Only node:vm can stop it.
export function searchFiles(root: string, search: Search, limit = TIME_LIMIT): string {
  try { return runInNewContext("find()", { find: () => find(root, search) }, { timeout: limit }) as string; }
  catch (error) { return `The search failed: ${error instanceof Error ? error.message : String(error)}. Try a simpler pattern.`; }
}
