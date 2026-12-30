import type { WebCall } from "./java-calls.js";

export interface Route { verb: string; path: string; line: number }

const JS = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|vue)$/i;
const join = (...parts: string[]) => {
  const path = `/${parts.join("/")}`.replace(/\$\{[^}]*\}|\{[^}]*\}|<[^>]*>|:\w+\??|\[[^\]]*\]/g, "{}").replace(/\/+/g, "/");
  return path.length > 1 ? path.replace(/\/$/, "") : path;
};

// Finds APIs and outgoing web calls in JavaScript, TypeScript and Python, by their usual patterns.
// A prefix that is added in another file is not seen, so the map marks these APIs as "guess".
export function readWeb(file: string, source: string): { routes: Route[]; calls: WebCall[] } {
  const routes: Route[] = [], calls: WebCall[] = [];
  const lines = source.split("\n");
  const starts: number[] = [];
  let total = 0;
  for (const l of lines) { starts.push(total); total += l.length + 1; }
  const each = (pattern: RegExp, found: (m: RegExpMatchArray, line: number) => void) => {
    for (const m of source.matchAll(pattern)) {
      let low = 0, high = starts.length - 1;
      while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= m.index!) low = mid; else high = mid - 1; }
      if (!/^\s*(\/\/|\*|\/\*|#)/.test(lines[low]) && lines[low].length <= 500) found(m, low + 1);
    }
  };

  if (JS.test(file)) {
    each(/\b(?:\w*(?:app|router|server|fastify))\.(get|post|put|delete|patch|all)\(\s*(["'`])(\/[^"'`]*)\2\s*,/gi,
      (m, line) => routes.push({ verb: m[1].toLowerCase() === "all" ? "ANY" : m[1].toUpperCase(), path: join(m[3]), line }));
    const nest = source.match(/@Controller\(\s*(?:["'`]([^"'`]*)["'`])?/);
    if (nest) each(/@(Get|Post|Put|Delete|Patch|All)\(\s*(?:["'`]([^"'`]*)["'`])?\s*\)/g,
      (m, line) => routes.push({ verb: m[1] === "All" ? "ANY" : m[1].toUpperCase(), path: join(nest[1] ?? "", m[2] ?? ""), line }));
    const next = file.match(/(?:^|\/)app\/(.*\/)?route\.[tj]sx?$/); // Next.js: the folder is the path
    if (next) each(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|DELETE|PATCH)\b/g,
      (m, line) => routes.push({ verb: m[1], path: join((next[1] ?? "").replace(/\([^)]*\)\//g, "")), line }));

    each(/(?<![\w.])(?:fetch|axios|\$http|(?:this\.)?http|got|ky)(?:\.(get|post|put|delete|patch))?(?:<[^>()]*>)?\(\s*(["'`])((?:https?:\/\/|\/|\w[\w-]*\/)[^"'`\s]*)\2/g, (m, line) => {
      const options = source.slice(m.index!, m.index! + 250).match(/\bmethod\s*:\s*["'`](\w+)/)?.[1];
      const url = m[3].replace(/\$\{[^}]*\}/g, "{}");
      calls.push({ verb: (m[1] ?? options ?? "GET").toUpperCase(), url: /^https?:/.test(url) ? url : `?/${url.replace(/^\//, "")}`, line });
    });
  }

  if (/\.py$/i.test(file)) {
    const prefixes = [...source.matchAll(/(?:url_prefix|(?:APIRouter\([^)]*)prefix)\s*=\s*["']([^"']*)["']/g)].map((m) => m[1]);
    const prefix = prefixes.length === 1 ? prefixes[0] : "";
    each(/^[ \t]*@\w+\.(get|post|put|delete|patch)\(\s*(["'])(\/[^"']*|)\2/gm,
      (m, line) => routes.push({ verb: m[1].toUpperCase(), path: join(prefix, m[3]), line }));
    each(/^[ \t]*@\w+\.route\(\s*(["'])([^"']*)\1([^)]*)/gm, (m, line) => {
      const verbs = m[3].match(/methods\s*=\s*[[({]([^\])}]*)/)?.[1].match(/\w+/g) ?? ["GET"];
      for (const verb of verbs) routes.push({ verb: verb.toUpperCase(), path: join(prefix, m[2]), line });
    });
    if (/(^|\/)urls\.py$/.test(file)) each(/\bpath\(\s*(["'])([^"']*)\1\s*,(?!\s*(?:\w+\.)?include\b)/g,
      (m, line) => routes.push({ verb: "ANY", path: join(m[2]), line }));
    each(/\b(?:requests|httpx)\.(get|post|put|delete|patch)\(\s*f?(["'])(https?:\/\/[^"'\s]*)\2/g,
      (m, line) => calls.push({ verb: m[1].toUpperCase(), url: m[3], line }));
  }
  return { routes, calls };
}
