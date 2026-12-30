import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { loadManifest, writeSafely } from "../src/generate/write.js";
import { confirmFile, drafts } from "../src/knowledge/confirm.js";
import { sampleProject } from "./fixtures/sample.js";

const DOC = ".software-factory/glossary.md";
const draft = (body: string) => `# Glossary\n\n> Status: DRAFT. Written by Copilot, not yet checked by a person.\n\n${body}\n`;
const day = new Date(2026, 0, 5, 23, 30);
let root: string;
beforeEach(() => { root = sampleProject(); });
const text = (path = DOC) => readFileSync(join(root, path), "utf8");

test("a corrected draft is confirmed and then protected", () => {
  writeSafely(root, DOC, draft("- wrong"), "draft", "input-1");
  expect(drafts(root)).toEqual([DOC]);
  writeFileSync(join(root, DOC), draft("- right"));
  expect(confirmFile(root, DOC, day)).toBeUndefined();
  expect(text()).toMatch(/^# Glossary\n\n> Status: CONFIRMED on 2026-01-05, at commit \w{7,}\.\n\n- right\n$/);
  expect(drafts(root)).toEqual([]);
  expect(loadManifest(root)[DOC].input).toBe("input-1"); // so the next setup makes no new call
  expect(writeSafely(root, DOC, draft("- newer"), "draft")).toBe("kept yours, see .new");
  expect(text()).toContain("- right");
});
test("a document with open points can't be confirmed", () => {
  writeSafely(root, DOC, draft("## Needs review\n\n- unsure"), "draft");
  expect(confirmFile(root, DOC, day)).toMatch(/Needs review/);
  expect(text()).toContain("Status: DRAFT");
  expect(drafts(root)).toEqual([DOC]);
});
test("a confirmed document that was replaced by the newer draft must be checked again", () => {
  writeSafely(root, DOC, draft("- old"), "draft");
  confirmFile(root, DOC, day);
  writeSafely(root, DOC, draft("- newer"), "draft");
  renameSync(join(root, `${DOC}.new`), join(root, DOC));
  expect(drafts(root)).toEqual([DOC]);
  confirmFile(root, DOC, day);
  expect(drafts(root)).toEqual([]);
});
test("templates and deleted files are not listed", () => {
  writeSafely(root, "agent.md", "x", "ready");
  writeSafely(root, DOC, draft("- x"), "draft");
  rmSync(join(root, DOC));
  expect(drafts(root)).toEqual([]);
});
test("a removed status line is put back", () => {
  writeSafely(root, DOC, draft("- x"), "draft");
  writeFileSync(join(root, DOC), "# Glossary\n\n- x\n");
  confirmFile(root, DOC, day);
  expect(text()).toMatch(/^> Status: CONFIRMED/);
});
test("it works before the first commit", () => {
  root = mkdtempSync(join(tmpdir(), "evsf-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeSafely(root, DOC, draft("- x"), "draft");
  expect(confirmFile(root, DOC, day)).toBeUndefined();
  expect(text()).toContain("before the first commit");
});
