import { extname } from "node:path";

// Every language the map covers. To add one, add a line here.
const EXTENSIONS: Record<string, string[]> = {
  Java: [".java"],
  JavaScript: [".js", ".jsx", ".mjs", ".cjs"],
  TypeScript: [".ts", ".tsx", ".mts", ".cts"],
  Vue: [".vue"],
  HTML: [".html", ".htm"],
  JSP: [".jsp", ".jspx"],
  Python: [".py"],
  COBOL: [".cbl", ".cob"],
  Copybook: [".cpy"],
  JCL: [".jcl"],
  BMS: [".bms"],
  "PL/I": [".pli"],
  Assembler: [".asm"],
  Kotlin: [".kt", ".kts"],
  Scala: [".scala"],
  Groovy: [".groovy"],
  Swift: [".swift"],
  Go: [".go"],
  Rust: [".rs"],
  "C#": [".cs"],
  C: [".c", ".h"],
  "C++": [".cpp", ".cc", ".hpp"],
  PHP: [".php"],
  Ruby: [".rb"],
  Shell: [".sh", ".bash"],
  SQL: [".sql"],
};
const BY_EXTENSION = new Map(Object.entries(EXTENSIONS).flatMap(([name, list]) => list.map((ext) => [ext, name] as const)));

export const languageOf = (path: string): string | undefined => BY_EXTENSION.get(extname(path).toLowerCase());

// Java tests always live in src/test, and "test" can be a normal package name, so Java gets its own rule.
export function isTest(path: string): boolean {
  if (/(^|\/)src\/(test|it|integrationTest)\//.test(path)) return true;
  if (path.endsWith(".java")) return false;
  return /(^|\/)(tests?|__tests__|e2e|cypress)\//i.test(path)
    || /\.(test|spec|cy)\.\w+$/.test(path)
    || /(^|\/)(test_[^/]*|[^/]*_test|conftest)\.(py|go)$/.test(path);
}
