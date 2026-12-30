import { posix } from "node:path";

export interface Reference { to: string; line: number; status: "exact" | "guess" }
type Wanted = { name: string; copybook?: boolean };

const COMMENT = /^\s*(\*|\/\*|--|<!--|#(?!\s*include)|\/\/(?!\w+\s+EXEC\b))|^.{6}\*/i;
const KEYWORDS = /\b(import|export|from|require|include|using|use|copy|call|pgm\s*=|program\s*\(|source|src\s*=|file\s*=)/i;
const NOT_A_PROGRAM = /\.(cpy|jcl|bms)$/i;
const withoutExt = (path: string) => path.replace(/\.\w+$/, "");
// Python imports a package by its folder: shop/__init__.py is "shop"
const moduleOf = (path: string) => withoutExt(path).replace(/\/__init__$/, "");

// Works out which file names one line of code points to, in any language.
function namesIn(line: string, mainframe: boolean): Wanted[] {
  if (mainframe) {
    const hits = [...line.matchAll(/\b(?:(COPY|INCLUDE)\s+["']?|CALL\s+["']|PGM\s*=\s*|PROGRAM\s*\(\s*["'])([\w$#@-]+)/gi)];
    return hits.map((h) => ({ name: h[2], copybook: !!h[1] }));
  }
  const quoted = [...line.matchAll(/["'`]([\w@~$./-]+)["'`]/g)].map((m) => ({ name: m[1] }));
  if (quoted.length) return quoted;
  const python = line.match(/^\s*from\s+([\w.]+)\s+import\s+(.+)/);
  if (python) {
    const [, base, rest] = python;
    const dot = base.endsWith(".") ? "" : ".";
    return [base, ...rest.split(",").map((n) => base + dot + (n.trim().match(/^\w+/)?.[0] ?? ""))].map((name) => ({ name }));
  }
  const other = line.match(/\b(?:import|using|use|include|source)\s+(?:static\s+)?<?([\w.:/]+)/);
  return other ? [{ name: other[1].replace(/::/g, ".") }] : [];
}

export function makeFinder(paths: string[]) {
  const exact = new Map(paths.map((p) => [p, p]));
  const bare = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, key: string, value: string) => m.set(key, [...(m.get(key) ?? []), value]);
  for (const p of paths) {
    push(bare, withoutExt(p), p);
    push(byName, posix.basename(moduleOf(p)).toLowerCase(), p);
  }
  const at = (p: string) => exact.get(p) ?? bare.get(p)?.[0] ?? bare.get(withoutExt(p))?.[0] ?? bare.get(`${p}/index`)?.[0] ?? bare.get(`${p}/__init__`)?.[0];

  return function find(from: string, wanted: Wanted, mainframe: boolean): Omit<Reference, "line"> | undefined {
    const { name } = wanted;
    const folder = posix.dirname(from);
    if (name.startsWith(".")) {
      const dots = name.match(/^\.+(?=\w|$)/)?.[0].length ?? 0; // Python: .name, ..name
      const target = dots && !name.includes("/")
        ? posix.join(folder, "../".repeat(dots - 1), name.slice(dots).replace(/\./g, "/"))
        : posix.join(folder, name);
      const to = at(target);
      return to ? { to, status: "exact" } : undefined;
    }
    const clean = name.replace(/^[@~]\//, "").replace(/^\//, "");
    const path = clean.includes("/") ? withoutExt(clean) : /\.(h|hpp|jsp|jspx|html|sh|js|php|py)$/.test(clean) ? withoutExt(clean) : clean.replace(/\./g, "/");
    // A single word such as "react" is an outside package, except in mainframe code and Python
    if (!mainframe && !path.includes("/") && path === clean && !from.endsWith(".py")) return undefined;
    let hits = (byName.get(posix.basename(path).toLowerCase()) ?? []).filter(
      (p) => p !== from && (mainframe || `/${moduleOf(p)}`.endsWith(`/${path}`)));
    if (mainframe && !wanted.copybook) hits = hits.filter((p) => !NOT_A_PROGRAM.test(p));
    // A Python file inside a package is imported with the package name, so its bare name is something else
    if (from.endsWith(".py")) hits = hits.filter((p) => !exact.has(`${moduleOf(p).slice(0, -path.length)}__init__.py`));
    if (mainframe && hits.length > 1) hits = hits.filter((p) => /\.cpy$/i.test(p) === !!wanted.copybook);
    if (hits.length > 1) hits = hits.filter((p) => p.split("/")[0] === from.split("/")[0]);
    return hits.length === 1 ? { to: hits[0], status: "guess" } : undefined;
  };
}

export function readAnyCode(path: string, source: string, find: ReturnType<typeof makeFinder>) {
  const mainframe = /\.(cbl|cob|cpy|jcl|pli|asm|bms)$/i.test(path);
  const references = new Map<string, Reference>();
  const unclear: string[] = [];
  source.split("\n").forEach((line, index) => {
    if (line.length > 500 || !KEYWORDS.test(line) || COMMENT.test(line)) return;
    for (const wanted of namesIn(line, mainframe)) {
      const hit = find(path, wanted, mainframe);
      if (hit && hit.to !== path && !references.has(hit.to)) references.set(hit.to, { ...hit, line: index + 1 });
    }
    const dynamic = mainframe && line.match(/^.{6}\s+CALL\s+([A-Z][\w-]*)|\bPROGRAM\s*\(\s*([A-Z][\w-]*)/i);
    if (dynamic) unclear.push(`${path} line ${index + 1}: ${dynamic[1] ?? dynamic[2]} is a variable, so the program is not known`);
  });
  return { references: [...references.values()], unclear };
}
