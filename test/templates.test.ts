import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { agentFiles, skillFiles } from "../src/generate/templates.js";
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

test("skills and agents are created and hidden from Git", async () => {
  const lines: string[] = [];
  await setupFiles(root, ["skills", "agents"], (l) => lines.push(l));
  expect(lines).toHaveLength(7);
  expect(lines.every((l) => l.startsWith("created"))).toBe(true);
  expect(existsSync(join(root, ".github/skills/trace-code/SKILL.md"))).toBe(true);
  expect(status()).toBe("");
  lines.length = 0;
  await setupFiles(root, ["agents"], (l) => lines.push(l));
  expect(lines.every((l) => l.startsWith("unchanged"))).toBe(true);
});
test("the team's own skill is kept", async () => {
  put(".github/skills/build-and-test/SKILL.md", "theirs");
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], { cwd: root });
  await setupFiles(root, ["skills"], quiet);
  expect(readFileSync(join(root, ".github/skills/build-and-test/SKILL.md"), "utf8")).toBe("theirs");
  expect(status()).toBe("");
});
test("only the senior engineer can edit, and no agent can run commands", () => {
  const tools = Object.fromEntries(Object.entries(agentFiles("shop")).map(([path, text]) =>
    [path.match(/shop-(.+)\.agent/)![1], JSON.parse(text.match(/^tools: (.+)$/m)![1])]));
  expect(tools).toEqual({
    architect: ["read", "search"], "senior-engineer": ["read", "search", "edit"], reviewer: ["read", "search"],
    "security-reviewer": ["read", "search"] });
});
test("every agent and skill that the texts mention exists", () => {
  const files = { ...agentFiles("shop"), ...skillFiles("shop", []) };
  const paths = Object.keys(files).join("\n");
  for (const text of Object.values(files)) {
    for (const [, name] of text.matchAll(/\b(shop-[a-z-]+[a-z])/g)) expect(paths).toContain(`/${name}.agent.md`);
    for (const [, name] of text.matchAll(/\bskill ([a-z]+(?:-[a-z]+)+)/g)) expect(paths).toContain(`/${name}/SKILL.md`);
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
