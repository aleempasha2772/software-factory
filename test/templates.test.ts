import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { loadConfig } from "../src/config/config.js";
import { agentFiles } from "../src/generate/agents.js";
import { sectionsOf } from "../src/generate/areas.js";
import { instructionFiles } from "../src/generate/instructions.js";
import { skillFiles } from "../src/generate/skills.js";
import { KINDS } from "../src/generate/templates.js";
import { findTestCommands } from "../src/generate/test-commands.js";
import { previewWrite, writeSafely } from "../src/generate/write.js";
import { listFiles } from "../src/scan/files.js";
import { scanProject } from "../src/scan/scan.js";
import { setupFiles } from "../src/setup.js";
import { sampleProject } from "./fixtures/sample.js";

let root: string;
beforeEach(() => { root = sampleProject(); });
const quiet = () => {};
const put = (path: string, body: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
};
const commands = () => findTestCommands(root, listFiles(root));
const status = () => execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });

const text = (path: string) => readFileSync(join(root, path), "utf8");
const AREAS = `# Change areas

> Status: DRAFT. Written by Copilot, not yet checked by a person.

## Order status

- Rule: A closed order never opens again. (\`order-service/src/main/java/com/x/Order.java\`)
- Check: The claim service reads the same status. (\`claim-service/src/main/java/com/y/ClaimController.java\`)
`;
const STANDARDS = "# Coding standards\n\n> Status: CONFIRMED on 2026-01-05, at commit abc.\n\n## Java\n\n- Use constructor injection. (`a/B.java`)\n\n## Something else\n\n- No language. (`x`)\n";

test("skills, agents and instructions are created and hidden from Git", async () => {
  const lines: string[] = [];
  await setupFiles(root, KINDS, (l) => lines.push(l));
  expect(lines).toHaveLength(10 + 5 + 1);
  expect(lines.every((l) => l.startsWith("created"))).toBe(true);
  expect(status()).toBe("");
  lines.length = 0;
  await setupFiles(root, KINDS, (l) => lines.push(l));
  expect(lines.every((l) => l.startsWith("unchanged"))).toBe(true);
});
test("each language and each area of the project gets its own files", async () => {
  put(".software-factory/change-areas.md", AREAS);
  put(".software-factory/coding-standards.md", STANDARDS);
  await setupFiles(root, KINDS, quiet);
  const { app } = loadConfig(root);
  const java = text(".github/instructions/java.instructions.md");
  expect(java).toMatch(/^---\napplyTo: "\*\*\/\*\.java"\n---\n/);
  expect(java).toContain("- Use constructor injection.");
  expect(java).toContain("which a person has checked");
  const area = text(".github/instructions/order-status.instructions.md");
  expect(area).toContain('applyTo: "claim-service/src/main/java/com/y/*.java,order-service/src/main/java/com/x/*.java"');
  expect(area).not.toContain("A closed order");
  expect(area).toContain("Nobody has checked the rules");
  const skill = text(`.github/skills/${app}-order-status-impact/SKILL.md`);
  expect(skill).toContain("The claim service reads the same status.");
  expect(skill).toContain("nobody has checked yet");
  expect(existsSync(join(root, ".github/instructions/something-else.instructions.md"))).toBe(false);
});
test("the rules of an area reach the instructions only after a person confirmed them", async () => {
  put(".software-factory/change-areas.md", AREAS.replace(/Status: DRAFT.*/, "Status: CONFIRMED on 2026-01-05, at commit abc."));
  await setupFiles(root, KINDS, quiet);
  const area = text(".github/instructions/order-status.instructions.md");
  expect(area).toContain("- A closed order never opens again.");
  expect(area).not.toContain("The claim service reads");
});
test("files of an old version are removed, but not when a person changed them", async () => {
  put(".software-factory/change-areas.md", AREAS + "\n## Prices\n\n- Rule: Never below zero. (`order-service/pom.xml`)\n");
  await setupFiles(root, KINDS, quiet);
  const { app } = loadConfig(root);
  put(".github/instructions/prices.instructions.md", "mine");
  put(".software-factory/change-areas.md", AREAS);
  const lines: string[] = [];
  await setupFiles(root, KINDS, (l) => lines.push(l));
  expect(lines.filter((l) => l.startsWith("removed"))).toHaveLength(1);
  expect(existsSync(join(root, `.github/skills/${app}-prices-impact`))).toBe(false);
  expect(text(".github/instructions/prices.instructions.md")).toBe("mine");
  expect(existsSync(join(root, `.github/skills/${app}-order-status-impact/SKILL.md`))).toBe(true);
});
test("the memory is created once and never changed by evsf", async () => {
  await setupFiles(root, KINDS, quiet);
  const index = ".software-factory/memory/index.md";
  expect(text(index)).toContain("# Memory");
  put(index, "- [Pay](pay.md): the pay task");
  await setupFiles(root, KINDS, quiet);
  expect(text(index)).toBe("- [Pay](pay.md): the pay task");
});
test("the team's own file is kept", async () => {
  await scanProject(root);
  const path = `.github/skills/${loadConfig(root).app}-review/SKILL.md`;
  put(path, "theirs");
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], { cwd: root });
  await setupFiles(root, ["skills"], quiet);
  expect(text(path)).toBe("theirs");
  expect(status()).toBe("");
});
test("only the implementer can edit, and no agent can run commands", () => {
  const tools = Object.fromEntries(Object.entries(agentFiles("shop")).map(([path, body]) =>
    [path.match(/shop-(.+)\.agent/)![1], JSON.parse(body.match(/^tools: (.+)$/m)![1])]));
  const readOnly = ["read", "search"];
  expect(tools).toEqual({ architect: readOnly, implementer: ["read", "search", "edit"], reviewer: readOnly, qa: readOnly, "security-reviewer": readOnly });
});
test("every agent and skill that the texts mention exists, and the names are valid", () => {
  const areas = { sections: sectionsOf(AREAS), confirmed: false };
  const files = { ...agentFiles("shop"), ...skillFiles("shop", [], areas), ...instructionFiles("shop", { sections: [], confirmed: false }, areas) };
  const names = Object.keys(files).map((p) => p.match(/\/(shop-[a-z-]+)(?:\.agent\.md|\/SKILL\.md)$/)?.[1]);
  for (const [path, body] of Object.entries(files)) {
    for (const [, name] of body.matchAll(/\b(shop-[a-z-]*[a-z])/g)) expect(names, `${name} in ${path}`).toContain(name);
    expect(body).not.toMatch(/\{app\}|undefined/);
    if (path.endsWith("SKILL.md")) expect(body.match(/^name: (.+)$/m)![1]).toBe(path.split("/")[2]);
  }
});
test("test commands are found", () => {
  put("web/package.json", '{"scripts":{"test":"vitest"}}');
  put("order-service/mvnw", "");
  put("my app/build.gradle", "");
  put("tools/test_pay.py", "");
  put("empty/package.json", "{}");
  put("claim-service/sub/pom.xml", "");
  expect(commands()).toEqual([
    "mvn -f claim-service/pom.xml test", "./order-service/mvnw -f order-service/pom.xml test",
    'gradle -p "./my app/" test', "npm --prefix ./web/ test", "python -m pytest"]);
});
test("a preview writes nothing", async () => {
  await scanProject(root, false);
  expect(previewWrite(root, "a.md", "x")).toBe("created");
  expect(existsSync(join(root, ".software-factory"))).toBe(false);
  expect(existsSync(join(root, "a.md"))).toBe(false);
  writeSafely(root, "a.md", "x", "ready");
  expect(previewWrite(root, "a.md", "y")).toBe("updated");
  writeFileSync(join(root, "a.md"), "mine");
  expect(previewWrite(root, "a.md", "y")).toBe("kept yours, see .new");
});
