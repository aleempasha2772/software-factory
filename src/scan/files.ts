import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const BLOCKED_FOLDERS = /(^|\/)(node_modules|target|build|dist|vendor|\.software-factory)\//;
const PRIVATE_FOLDERS = /(^|\/)\.(git|aws|kube|ssh)(\/|$)/i; // .git/config can hold a token
const BLOCKED_FILES = [
  /^\.env/i, /\.env$/i, /\.(pem|key|p12|pfx|jks|keystore)$/i, /^id_(rsa|ed25519)/i,
  /^(\.npmrc|\.yarnrc\.yml|[._]netrc|\.pypirc|\.pgpass|\.htpasswd)$/i, // logins
  /\.tfvars(\.json)?$/i, /\.tfstate(\.backup)?$/i, /kubeconfig/i, /service[-_]?account.*\.json$/i,
  /credential|secret/i, /\.(log|dump|csv|xlsx?|zip|jar|class)$/i,
];
// Data files that look like they hold secrets. Source code such as SecretService.java is fine.
export const isPrivate = (path: string): boolean =>
  PRIVATE_FOLDERS.test(path) || (!/\.(java|ts|tsx|js|jsx|py|cbl|cob|cpy)$/i.test(path) && BLOCKED_FILES.some((rule) => rule.test(basename(path))));
const MAX_BYTES = 1_000_000;

export function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
}

export function projectRoot(): string {
  try { return git(process.cwd(), "rev-parse", "--show-toplevel").trim(); }
  catch { throw new Error("Run this inside a Git project."); }
}

// Is this a real file, and no link in its path? Git can list files behind a link: on Windows it walks through a junction like through a normal folder.
export function realFile(root: string): (path: string) => boolean {
  const top = realpathSync(root);
  const folders = new Map<string, boolean>();
  const realFolder = (folder: string) => {
    try { return realpathSync(join(top, folder)) === join(top, folder); } catch { return false; }
  };
  return (path) => {
    const folder = dirname(path);
    if (!folders.has(folder)) folders.set(folder, realFolder(folder));
    return folders.get(folder)! && !!lstatSync(join(top, path), { throwIfNoEntry: false })?.isFile();
  };
}

export function listFiles(root: string, exclude: string[] = []): string[] {
  const all = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  const isReal = realFile(root);
  return [...new Set(all.split("\0"))].filter((path) => {
    if (!path || BLOCKED_FOLDERS.test(path)) return false;
    if (isPrivate(path)) return false;
    if (exclude.some((folder) => path.startsWith(folder))) return false;
    return isReal(path) && lstatSync(join(root, path)).size <= MAX_BYTES;
  }).sort();
}

export const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

const SECRET = "(?:password|passwd|secret|token|api[_-]?key)";
const HIDE: [RegExp, string][] = [
  [new RegExp(`(${SECRET}\\w*["']?\\s*[=:]\\s*)(["'])(?:(?!\\2).)+\\2`, "gi"), "$1$2[removed]$2"], // password = "x"
  [/\b([A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY)[A-Z0-9_]*=)[^\s"',;$()]+/g, "$1[removed]"], // DB_PASSWORD=x
  [/(IDENTIFIED\s+BY\s+)(["'])(?:(?!\2).)+\2/gi, "$1$2[removed]$2"],
  [/(:\/\/[^\s:/@"']+:)[^\s@/"']+@/g, "$1[removed]@"], // https://user:x@host
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[removed]"],
];
export const hideSecrets = (code: string): string =>
  HIDE.reduce((text, [find, replace]) => text.replace(find, replace), code);

// Use this for everything that goes into a prompt. SQL files also lose their data rows, because those can be real records.
export function readSafe(root: string, path: string): string {
  let code = hideSecrets(read(root, path));
  // Settings and text files have no quotes around values: "password: abc"
  if (/\.(md|txt|ya?ml|properties|toml|ini|conf|xml)$/i.test(path)) {
    code = code.replace(new RegExp(`^(.*${SECRET}[\\w.-]*["'\`]?\\s*[:=]\\s*)(?!["']?\\[removed\\])\\S+`, "gim"), "$1[removed]")
      .replace(new RegExp(`(<[\\w.-]*${SECRET}[\\w.-]*>)[^<]+(<)`, "gi"), "$1[removed]$2");
  }
  return /\.sql$/i.test(path) ? code.replace(/\bVALUES\b[\s\S]*?(?:;[ \t]*\r?$|(?![\s\S]))/gim, "VALUES [removed];") : code;
}
