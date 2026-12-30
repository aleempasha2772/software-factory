import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { loadConfig, saveConfig } from "../src/config/config.js";
import { nodeIsSupported } from "../src/runtime/doctor.js";
import { scanProject } from "../src/scan/scan.js";
import { pick } from "../src/terminal.js";
import { sampleProject } from "./fixtures/sample.js";

test("the saved model survives a scan and is hidden from Git", async () => {
  const root = sampleProject();
  saveConfig(root, { ...loadConfig(root), model: "auto" });
  await scanProject(root);
  expect(loadConfig(root).model).toBe("auto");
  expect(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })).toBe("");
});
test("only numbers in the list are accepted", () => {
  expect(pick(["a", "b"], "2")).toBe("b");
  for (const wrong of ["0", "3", "", "abc", "1.5", "-1"]) expect(pick(["a", "b"], wrong)).toBeUndefined();
});
test("old Node versions are refused", () => {
  expect(["20.19.0", "22.12.0", "24.1.0"].every(nodeIsSupported)).toBe(true);
  expect(["18.20.0", "20.18.0", "21.7.0", "22.11.0"].some(nodeIsSupported)).toBe(false);
});
