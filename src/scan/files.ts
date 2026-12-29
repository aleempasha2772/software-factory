import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const BLOCKED_FOLDERS = /(^|\/)(node_modules|target|build|dist|vendor|\.software-factory)\//;
const BLOCKED_FILES = [
  /^\.env/i, /\.(pem|key|p12|pfx|jks|keystore)$/i, /^id_(rsa|ed25519)/i,
  /credential|secret/i, /\.(log|dump|csv|xlsx?|zip|jar|class)$/i,
];
const MAX_BYTES = 1_000_000;

export function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
}

export function projectRoot(): string {
  try { return git(process.cwd(), "rev-parse", "--show-toplevel").trim(); }
  catch { throw new Error("Run this inside a Git project."); }
}

export function listFiles(root: string, exclude: string[] = []): string[] {
  const all = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  return [...new Set(all.split("\0"))].filter((path) => {
    if (!path || BLOCKED_FOLDERS.test(path)) return false;
    // Block secret-looking data files, but keep source code such as SecretService.java
    const isCode = /\.(java|ts|tsx|js|jsx|py|cbl|cob|cpy)$/i.test(path);
    if (!isCode && BLOCKED_FILES.some((rule) => rule.test(basename(path)))) return false;
    if (exclude.some((folder) => path.startsWith(folder))) return false;
    const info = lstatSync(join(root, path), { throwIfNoEntry: false });
    return !!info && info.isFile() && info.size <= MAX_BYTES; // also skips symbolic links
  }).sort();
}

export const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

// Runs on every piece of code before it goes into a prompt.
export function hideSecrets(code: string): string {
  return code.replace(
    /((?:password|passwd|secret|token|api[_-]?key)\w*\s*[=:]\s*)(["'])(?:(?!\2).)+\2/gi,
    "$1$2[removed]$2",
  );
}
