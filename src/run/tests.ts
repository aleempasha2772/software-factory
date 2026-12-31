import { spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { loadConfig } from "../config/config.js";
import { findTests } from "../generate/test-commands.js";
import { hideSecrets, listFiles } from "../scan/files.js";

const TIME_LIMIT = 15 * 60_000;
const SHOWN = 6_000; // characters of the output that are kept: the end says what failed

export interface TestResult { passed: boolean; output: string }
export type RunTests = (root: string, commands: string[], file: string) => TestResult;

// The team's own command from config.json wins. Otherwise: the tests of the parts that the plan touches.
export function testCommandsFor(root: string, paths: string[]): string[] {
  const config = loadConfig(root);
  if (config.test?.length) return config.test;
  const all = findTests(root, listFiles(root, config.exclude));
  const touched = all.filter((t) => paths.some((p) => p.startsWith(t.dir)));
  return (touched.length ? touched : all).map((t) => t.command);
}

// Runs the commands one by one and stops at the first that fails. The full output goes to `file`.
export const runTests: RunTests = (root, commands, file) => {
  const out = openSync(file, "w");
  let failed = "";
  try {
    for (const command of commands) {
      const done = spawnSync(command, { cwd: root, shell: true, stdio: ["ignore", out, out], timeout: TIME_LIMIT, env: { ...process.env, CI: "true" } });
      if (done.status === 0) continue;
      failed = `${command}: ${done.error ? done.error.message : `ended with code ${done.status ?? done.signal}`}`;
      break;
    }
  } finally { closeSync(out); }
  const text = hideSecrets(readFileSync(file, "utf8").replace(/\u001b\[[0-9;]*m/g, ""));
  return { passed: !failed, output: `${failed ? `${failed}\n` : ""}${text.slice(-SHOWN)}` };
};
