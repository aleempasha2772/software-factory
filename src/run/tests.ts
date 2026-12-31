import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { loadConfig } from "../config/config.js";
import { findTests } from "../generate/test-commands.js";
import { hideSecrets, listFiles } from "../scan/files.js";

const TIME_LIMIT = 15 * 60_000;
const SHOWN = 6_000; // characters of the output that are kept: the end says what failed

export interface TestResult { passed: boolean; output: string }
export type RunTests = (root: string, commands: string[], file: string, tail?: (line: string) => void) => TestResult | Promise<TestResult>;

// The team's own command from config.json wins. Otherwise: the tests of the parts that the plan touches.
export function testCommandsFor(root: string, paths: string[]): string[] {
  const config = loadConfig(root);
  if (config.test?.length) return config.test;
  const all = findTests(root, listFiles(root, config.exclude));
  const touched = all.filter((t) => paths.some((p) => p.startsWith(t.dir)));
  return (touched.length ? touched : all).map((t) => t.command);
}

function runOne(root: string, command: string, out: number): Promise<string> {
  return new Promise((resolve) => {
    let late = false;
    const child = spawn(command, { cwd: root, shell: true, stdio: ["ignore", out, out], env: { ...process.env, CI: "true" } });
    const limit = setTimeout(() => { late = true; child.kill(); }, TIME_LIMIT);
    const done = (problem: string) => { clearTimeout(limit); resolve(problem); };
    child.on("error", (error) => done(error.message));
    child.on("exit", (code, signal) => done(late ? `took longer than ${TIME_LIMIT / 60_000} minutes` : code === 0 ? "" : `ended with code ${code ?? signal}`));
  });
}

function lastLine(file: string): string {
  const { size } = statSync(file);
  const from = Math.max(0, size - 2_000);
  const buffer = Buffer.alloc(size - from);
  const input = openSync(file, "r");
  try { readSync(input, buffer, 0, buffer.length, from); } finally { closeSync(input); }
  return hideSecrets(buffer.toString("utf8")).split(/[\r\n]+/).filter((l) => l.trim()).at(-1) ?? "";
}

// Runs the commands one by one and stops at the first that fails. The full output goes to `file`.
export const runTests: RunTests = async (root, commands, file, tail) => {
  const out = openSync(file, "w");
  const watch = tail && setInterval(() => tail(lastLine(file)), 1_000);
  let failed = "";
  try {
    for (const command of commands) {
      const problem = await runOne(root, command, out);
      if (problem) { failed = `${command}: ${problem}`; break; }
    }
  } finally { clearInterval(watch); closeSync(out); }
  const text = hideSecrets(readFileSync(file, "utf8").replace(/\u001b\[[0-9;]*m/g, ""));
  return { passed: !failed, output: `${failed ? `${failed}\n` : ""}${text.slice(-SHOWN)}` };
};
