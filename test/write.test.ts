import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { hideFromGit, loadManifest, saveManifest, writeSafely } from "../src/generate/write.js";
import { sampleProject } from "./fixtures/sample.js";

const AGENT = ".github/agents/shop-architect.agent.md";
let root: string;
beforeEach(() => { root = sampleProject(); });
const text = (path: string) => readFileSync(join(root, path), "utf8");
const put = (path: string, body: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
};
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

test("a file is created, updated, and left alone when nothing changed", () => {
  expect(writeSafely(root, "a.md", "one", "draft")).toBe("created");
  expect(writeSafely(root, "a.md", "two", "draft")).toBe("updated");
  expect(writeSafely(root, "a.md", "two", "draft")).toBe("unchanged");
  expect(text("a.md")).toBe("two");
  expect(existsSync(join(root, "a.md.new"))).toBe(false);
});
test("a person's edit is never overwritten", () => {
  writeSafely(root, "a.md", "one", "draft");
  put("a.md", "mine");
  expect(writeSafely(root, "a.md", "two", "draft")).toBe("kept yours, see .new");
  expect(text("a.md")).toBe("mine");
  expect(text("a.md.new")).toBe("two");
});
test("a confirmed file is never overwritten", () => {
  writeSafely(root, "a.md", "one", "draft");
  const manifest = loadManifest(root);
  manifest["a.md"].status = "confirmed";
  saveManifest(root, manifest);
  expect(writeSafely(root, "a.md", "two", "draft")).toBe("kept yours, see .new");
  expect(text("a.md")).toBe("one");
});
test("a file that was already in the project is kept", () => {
  put("own.md", "theirs");
  expect(writeSafely(root, "own.md", "ours", "ready")).toBe("kept yours, see .new");
  expect(text("own.md")).toBe("theirs");
});
test("after a person accepts the .new version, updates work again", () => {
  writeSafely(root, "a.md", "one", "draft");
  put("a.md", "mine");
  writeSafely(root, "a.md", "two", "draft");
  renameSync(join(root, "a.md.new"), join(root, "a.md"));
  expect(writeSafely(root, "a.md", "two", "draft", "new input")).toBe("unchanged");
  expect(loadManifest(root)["a.md"].input).toBe("new input");
  expect(writeSafely(root, "a.md", "three", "draft")).toBe("updated");
});
test("nothing shows up in Git, and other ignore rules stay", () => {
  const exclude = join(root, ".git/info/exclude");
  mkdirSync(dirname(exclude), { recursive: true });
  writeFileSync(exclude, "my-own-rule\n");
  writeSafely(root, ".software-factory/application.md", "x", "draft");
  writeSafely(root, AGENT, "x", "ready");
  hideFromGit(root);
  const once = readFileSync(exclude, "utf8");
  hideFromGit(root);
  expect(readFileSync(exclude, "utf8")).toBe(once);
  expect(once).toMatch(/^my-own-rule$/m);
  expect(git("status", "--porcelain")).toBe("");
});
test("our .new copy of the team's own agent file is hidden too", () => {
  put(AGENT, "theirs");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "team agent");
  expect(writeSafely(root, AGENT, "ours", "ready")).toBe("kept yours, see .new");
  hideFromGit(root);
  expect(git("status", "--porcelain")).toBe("");
});
