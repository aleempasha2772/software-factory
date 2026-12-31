import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import { listFiles } from "../src/scan/files.js";
import { buildMap } from "../src/kg/build.js";
import { whoUses } from "../src/kg/query.js";
import { detectStack } from "../src/scan/stack.js";
import { isTest, languageOf } from "../src/scan/languages.js";
import { sampleProject } from "./fixtures/sample.js";

const root = sampleProject();
const files = listFiles(root);

test("secret files are skipped, even when Git has them", () => {
  expect(files).not.toContain(".env");
});
test("the tech stack is found", () => {
  expect(detectStack(root, files).map((s) => s.name)).toEqual(["Java", "Maven", "Spring Boot", "Kafka", "Node.js", "React"]);
});
test("every API is found", async () => {
  const map = await buildMap(root, files);
  expect(map.items.filter((i) => i.kind === "endpoint").map((i) => i.name).sort())
    .toEqual(["GET /claims/{}", "GET /orders/{}", "POST /orders"]);
});
test("a call between two services is linked", async () => {
  const map = await buildMap(root, files);
  expect(whoUses(map, "ClaimController").map((l) => l.from)).toEqual(["order-service:com.x.ClaimClient"]);
});
test("a path the reader can't work out is reported", async () => {
  expect((await buildMap(root, files)).unclear).toHaveLength(1);
});
test("files in other languages are in the map, with their links", async () => {
  const project = sampleProject();
  const add = (path: string, code: string) => {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), code);
  };
  add("web/src/app.ts", "import { load } from './api.js';");
  add("web/src/api.ts", "export const load = 1;");
  add("web/src/app.test.ts", "import './app.js';");
  add("batch/MAIN.cbl", "           CALL 'PAYCALC'.");
  add("batch/PAYCALC.cbl", "       PROGRAM-ID. PAYCALC.");
  const map = await buildMap(project, listFiles(project));
  expect(map.items.filter((i) => i.id.startsWith("file:")).map((i) => `${i.kind} ${i.path} in ${i.module}`)).toEqual([
    "COBOL file batch/MAIN.cbl in root", "COBOL file batch/PAYCALC.cbl in root",
    "TypeScript file web/src/api.ts in web", "TypeScript file web/src/app.ts in web"]);
  expect(whoUses(map, "PAYCALC").map((l) => l.from)).toEqual(["file:batch/MAIN.cbl"]);
  expect(whoUses(map, "api.ts").map((l) => l.from)).toEqual(["file:web/src/app.ts"]);
});
test("languages and test files are recognised", () => {
  expect(languageOf("a/PAY.CBL")).toBe("COBOL");
  expect(languageOf("README.md")).toBeUndefined();
  expect(["src/test/java/A.java", "web/a.spec.ts", "tests/a.py", "x/test_a.py"].every(isTest)).toBe(true);
  expect(["src/main/java/com/x/test/A.java", "src/latest/a.ts", "contest.py"].some(isTest)).toBe(false);
});
test("several scans at the same time share one Java reader", async () => {
  vi.resetModules();
  const { startJavaReader } = await import("../src/scan/readers/java.js");
  const first = startJavaReader();
  expect(startJavaReader()).toBe(first);
  await first;
});
