import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { searchTool } from "../src/runtime/copilot.js";
import { listFiles } from "../src/scan/files.js";
import { searchFiles } from "../src/scan/search.js";

let root: string, outside: string;
const put = (path: string, text: string) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
const search = (args: { pattern: string; path?: string; glob?: string; ignoreCase?: boolean }) => searchTool(root).handler!(args, {} as never) as string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "evsf-")); outside = mkdtempSync(join(tmpdir(), "evsf-outside-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  put("src/shop.js", "const total = 1;\nexport { total };\n");
  put("src/deep/cart.ts", "let Total = 2;\n");
});
afterEach(() => { for (const folder of [root, outside]) rmSync(folder, { recursive: true, force: true }); });

test("finds lines, in all files or only in some", () => {
  expect(search({ pattern: "total" }).split("\n")).toEqual(["src/shop.js:1: const total = 1;", "src/shop.js:2: export { total };"]);
  for (const only of [{ glob: "*.ts" }, { glob: "src/**/*.{ts,tsx}" }, { path: "src/deep" }, { path: join(root, "src/deep/cart.ts") }, { path: "src", glob: "deep/*" }]) {
    expect(search({ pattern: "total", ignoreCase: true, ...only })).toBe("src/deep/cart.ts:1: let Total = 2;");
  }
  expect(search({ pattern: "(?i)TOTAL", glob: "*.ts" })).toContain("cart.ts:1:");
  expect(search({ pattern: "nowhere" })).toBe("Nothing found in 2 files.");
});
test("never shows a line from a file with secrets", () => {
  for (const path of ["config/secrets.yml", ".env", "credentials.json", "server.key"]) put(path, "db_password: hunter2\n");
  for (const more of [{}, { path: "config" }, { path: "config/secrets.yml" }, { path: ".env" }, { glob: "*.yml" }]) {
    expect(search({ pattern: "password|hunter2", ...more })).toMatch(/^Nothing found/);
  }
});
test("hides passwords in the other files, and doesn't tell whether a guess is right", () => {
  put("src/db.js", 'const password = "hunter2";\n');
  put("config/app.yml", "password: hunter2\n");
  expect(search({ pattern: "password" }).split("\n")).toEqual(["config/app.yml:1: password: [removed]", 'src/db.js:1: const password = "[removed]";']);
  expect(search({ pattern: "hunter2" })).toMatch(/^Nothing found/);
});
test("gives no line number when removed text moved the lines", () => {
  put("data.sql", "INSERT INTO t VALUES\n(1),\n(2);\nSELECT total;\n");
  expect(search({ pattern: "total", glob: "*.sql" })).toBe("data.sql: SELECT total;");
});
test("stays inside the project", () => {
  writeFileSync(join(outside, "a.txt"), "total\n");
  symlinkSync(outside, join(root, "out"), "junction");
  for (const path of ["..", outside, "out"]) expect(search({ pattern: "total", path })).toBe("Only files of this project can be searched.");
  expect(search({ pattern: "total" })).not.toContain("out");
});
test("doesn't follow a link that took the place of a known folder", () => {
  put("lib/a.txt", "total\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  rmSync(join(root, "lib"), { recursive: true });
  writeFileSync(join(outside, "a.txt"), "total\n");
  symlinkSync(outside, join(root, "lib"), "junction");
  expect(listFiles(root)).toEqual(["src/deep/cart.ts", "src/shop.js"]);
  expect(search({ pattern: "total", glob: "*.txt" })).toMatch(/^Nothing found/);
});
test("searches evsf's own files only when asked, and never the test output of a run", () => {
  put(".gitignore", ".software-factory\n");
  put(".software-factory/map/calls.txt", "total -> cart\n");
  put(".software-factory/runs/1/tests-after.txt", "total hunter2\n");
  expect(search({ pattern: "-> cart" })).toMatch(/^Nothing found/);
  expect(search({ pattern: "total", path: ".software-factory" })).toBe(".software-factory/map/calls.txt:1: total -> cart");
  expect(search({ pattern: "total", path: ".software-factory/runs/1" })).toMatch(/^Nothing found/);
});
test("a wrong or endless pattern doesn't stop the run", () => {
  expect(search({ pattern: "(" })).toMatch(/^The search failed/);
  put("long.txt", `${"a".repeat(60)}!\n`);
  expect(searchFiles(root, { pattern: "^(a+)+$", glob: "long.txt" }, 300)).toMatch(/^The search failed.*timed out/);
});
test("says when there are more lines", () => {
  put("many.txt", "total\n".repeat(500));
  const lines = search({ pattern: "total", glob: "many.txt" }).split("\n");
  expect(lines).toHaveLength(201);
  expect(lines.at(-1)).toContain("There are more");
});
