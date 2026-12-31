import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { buildMap } from "../src/kg/build.js";
import type { CodeMap } from "../src/kg/types.js";
import { draftDocs, planParts } from "../src/knowledge/draft.js";
import { partsOf } from "../src/knowledge/material.js";
import type { Ask } from "../src/runtime/copilot.js";
import { hideSecrets, listFiles, readSafe } from "../src/scan/files.js";
import { scanProject } from "../src/scan/scan.js";
import { sampleProject } from "./fixtures/sample.js";

let root: string;
beforeEach(() => { root = sampleProject(); });
const text = (path: string) => readFileSync(join(root, path), "utf8");
const put = (path: string, body: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
};

// A stand-in for Copilot: one honest statement, one with an invented file
function fakeCopilot(failOn?: string) {
  const prompts: string[] = [];
  const ask = (async (prompt: string) => {
    prompts.push(prompt);
    if (failOn && prompt.includes(failOn)) throw new Error("no answer");
    const real = prompt.match(/[\w-]+\/src\/main\/java\/[\w/]+\.java/)![0];
    return { sections: [{ heading: "Purpose", statements: [
      { text: "A true statement.", sources: [real] },
      { text: "An invented statement.", sources: ["no/Such.java"] },
    ] }] };
  }) as Ask;
  return { ask, prompts };
}
async function run(ask: Ask) {
  const { files, map } = await scanProject(root);
  return draftDocs(root, "shop", files, "# Tech stack", map, ask);
}

test("the documents are created, checked and hidden from Git", async () => {
  const { ask, prompts } = fakeCopilot();
  const results = await run(ask);
  expect(Object.values(results)).toEqual(Array(6).fill("created"));
  expect(prompts).toHaveLength(2 + 6); // 2 modules, 6 documents
  const doc = text(".software-factory/architecture.md");
  expect(doc).toMatch(/Status: DRAFT/);
  expect(doc).toMatch(/- A true statement\. \(`\w/);
  expect(doc).toMatch(/## Needs review[\s\S]*An invented statement/);
  expect(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })).toBe("");
});
test("secrets are not sent", async () => {
  const { ask, prompts } = fakeCopilot();
  await run(ask);
  expect(prompts.join()).toContain("OrderController");
  expect(prompts.join()).not.toMatch(/hunter2|TOKEN=abc/);
});
test("a second run makes no calls", async () => {
  await run(fakeCopilot().ask);
  const second = fakeCopilot();
  expect(new Set(Object.values(await run(second.ask)))).toEqual(new Set(["up to date"]));
  expect(second.prompts).toHaveLength(0);
});
test("only the changed module is read again", async () => {
  await run(fakeCopilot().ask);
  const path = "claim-service/src/main/java/com/y/ClaimController.java";
  put(path, text(path).replace("on(", "handle("));
  const second = fakeCopilot();
  await run(second.ask);
  expect(second.prompts.filter((p) => p.includes("describe the part"))).toHaveLength(1);
});
test("after a failure, finished parts are not asked again", async () => {
  await expect(run(fakeCopilot('part "claim-service"').ask)).rejects.toThrow("no answer");
  const second = fakeCopilot();
  await run(second.ask);
  expect(second.prompts.filter((p) => p.includes("describe the part"))).toHaveLength(1);
});
test("a person's correction is kept", async () => {
  await run(fakeCopilot().ask);
  put(".software-factory/glossary.md", "my words");
  put("claim-service/src/main/java/com/y/Extra.java", "package com.y; class Extra {}");
  const { ask } = fakeCopilot();
  const results = await run((async (p: string, s: never) => {
    const answer = await ask(p, s) as { sections: { statements: { text: string }[] }[] };
    answer.sections[0].statements[0].text = "A newer statement.";
    return answer;
  }) as Ask);
  expect(results[".software-factory/glossary.md"]).toBe("kept yours, see .new");
  expect(text(".software-factory/glossary.md")).toBe("my words");
});
test("a very long file is shortened, and that is reported", async () => {
  put("order-service/src/main/java/com/x/Huge.java", `package com.x; class Huge { /* ${"x".repeat(50_000)} */ }`);
  const files = listFiles(root);
  const part = planParts(root, await buildMap(root, files), files).find((p) => p.name === "order-service")!;
  expect(part.notShown).toBe("the end of 1 long files");
  expect(part.prompt).toContain("Huge.java (only the first part is shown)");
});
test("files that don't fit are counted", async () => {
  for (let i = 0; i < 12; i++) put(`order-service/src/main/java/com/x/Big${i}.java`, `package com.x; class Big${i} { /* ${"x".repeat(12_000)} */ }`);
  const files = listFiles(root);
  const part = planParts(root, await buildMap(root, files), files).find((p) => p.name === "order-service")!;
  expect(part.notShown).toMatch(/^[45] less connected files$/);
});
test("a big module is split by folder, and no file is lost", () => {
  const items = Array.from({ length: 200 }, (_, i) => {
    const path = `src/area${i % 4}/File${i}.cbl`;
    return { id: `file:${path}`, kind: "COBOL file", name: `File${i}.cbl`, module: "root", path, line: 1 };
  });
  const parts = partsOf({ items, links: [], unclear: [] } as CodeMap);
  expect(parts.map((p) => p.name)).toEqual(["src/area0", "src/area1", "src/area2", "src/area3"]);
  expect(parts.flatMap((p) => p.items)).toHaveLength(200);
});
test("passwords are removed in the usual forms", () => {
  const hidden = [
    'String PASSWORD = "hunter2";', '{"password": "hunter2"}', "export DB_PASSWORD=hunter2", "//DD PASSWORD=hunter2,DISP=SHR",
    "CREATE USER a IDENTIFIED BY 'hunter2';", "jdbc://admin:hunter2@db/x",
    "-----BEGIN RSA PRIVATE KEY-----\nhunter2\n-----END RSA PRIVATE KEY-----"];
  for (const line of hidden) expect(hideSecrets(line)).not.toContain("hunter2");
  const code = "token = readToken(); if (password == null) return http://host:8080/a;";
  expect(hideSecrets(code)).toBe(code);
});
test("passwords without quotes are removed from settings and text files", () => {
  put("a/application.yml", "spring:\n  datasource:\n    password: hunter2\n    url: jdbc:x\napi-key: hunter2");
  put("a/README.md", "Login with password: hunter2 today");
  put("a/pom.xml", "<db.password>hunter2</db.password><version>1</version>");
  for (const f of ["a/application.yml", "a/README.md", "a/pom.xml"]) expect(readSafe(root, f)).not.toContain("hunter2");
  expect(readSafe(root, "a/application.yml")).toContain("url: jdbc:x");
  expect(readSafe(root, "a/pom.xml")).toContain("<version>1</version>");
});
test("the security document is written from security code first", async () => {
  put("order-service/src/main/java/com/x/SecurityConfig.java", "package com.x; class SecurityConfig { SecurityFilterChain chain(HttpSecurity http) { return null; } }");
  const { ask, prompts } = fakeCopilot();
  await run(ask);
  const prompt = prompts.find((p) => p.includes('write the "Security" document'))!;
  expect(prompt).toContain("GET /orders/{}");
  expect(prompt).toContain("SecurityFilterChain");
  expect(prompt).not.toContain("--- order-service/src/main/java/com/x/OrderDto.java");
  expect(text(".software-factory/security.md")).toMatch(/not what is right/);
});
test("SQL files are sent without their data rows", () => {
  put("db/data.sql", "CREATE TABLE owners (id INT, name TEXT);\nINSERT INTO owners VALUES\n (1, 'Ann; Lee'),\n (2, 'Bob');\nCREATE INDEX i ON owners (name);\nINSERT INTO owners VALUES (3, 'Cid')");
  const sent = readSafe(root, "db/data.sql");
  expect(sent).not.toMatch(/Ann|Lee|Bob|Cid/);
  expect(sent).toMatch(/CREATE TABLE[\s\S]*CREATE INDEX/);
});
