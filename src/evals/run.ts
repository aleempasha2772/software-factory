import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DIR, saveConfig } from "../config/config.js";
import { KINDS } from "../generate/templates.js";
import { carryOn, checkStart } from "../run/runner.js";
import type { Plan } from "../run/plan.js";
import { newRun } from "../run/state.js";
import type { Worker } from "../runtime/copilot.js";
import { changedFiles } from "../run/changes.js";
import { setupFiles } from "../setup.js";
import type { EvalTask } from "./tasks.js";

const HOME = fileURLToPath(new URL("../../evals/", import.meta.url));
export interface EvalResult { passed: boolean; detail: string; seconds: number; repaired?: string } // repaired = the check that failed first

// A fresh copy of the sample project for each task, outside your own project
export async function sandbox(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "evsf-eval-"));
  cpSync(join(HOME, "sample"), root, { recursive: true, filter: (path) => !path.endsWith("docs") });
  mkdirSync(join(root, DIR), { recursive: true });
  cpSync(join(HOME, "sample/docs"), join(root, DIR), { recursive: true });
  saveConfig(root, { app: "shop", exclude: [] });
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=evsf", "-c", "user.email=evsf@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root });
  git("init", "-q"); git("config", "core.autocrlf", "false"); git("add", "-A"); // the same line endings on Windows
  git("commit", "-qm", "sample");
  await setupFiles(root, KINDS, () => {});
  return root;
}

const EMPTY: Plan = { status: "plan", answer: "", files: [], tests: [], risks: [], security: { needed: false, why: "" }, outOfScope: [], usedBy: [], questions: [] };

async function grade(root: string, task: EvalTask, worker: Worker, repaired: (why: string) => void): Promise<string | undefined> {
  const run = newRun(root, task.task, checkStart(root));
  const lines: string[] = [];
  const tools = { worker, log: (line: string) => lines.push(line), question: async () => "y" };
  if (task.kind === "review") {
    for (const { file, from, to } of task.edits!) {
      const old = readFileSync(join(root, file), "utf8");
      if (!old.includes(from)) throw new Error(`The sample changed: ${file} does not fit the task ${task.name}`);
      writeFileSync(join(root, file), old.replace(from, () => to));
    }
    Object.assign(run, { plan: { ...EMPTY, ...task.plan }, changed: changedFiles(root), step: "review", tests: "none" });
    await carryOn(root, run, { ...tools, until: "memory" });
    return task.good!(run);
  }
  const until = task.kind === "plan" ? "approve" as const : "memory" as const;
  let reached = await carryOn(root, run, { ...tools, until });
  // Like a person who lets Copilot repair a failed check, but only once
  if (!reached && run.fix && run.step !== "plan") {
    repaired(run.fix);
    run.step = "implement";
    reached = await carryOn(root, run, { ...tools, until });
  }
  if (task.good) return task.good(run);
  if (!reached) return `stopped at "${run.step}": ${run.stopped}`;
  if (run.end) return `answered "${run.end}": ${run.summary}`;
  cpSync(join(HOME, "hidden", task.hidden!), join(root, "hidden.mjs"));
  const test = spawnSync(process.execPath, ["--test", "hidden.mjs"], { cwd: root, encoding: "utf8", timeout: 30_000 });
  return test.status === 0 ? undefined : `the hidden test fails: ${test.stdout.match(/error: .+/)?.[0] ?? test.stderr.slice(0, 200)}`;
}

export async function runEval(task: EvalTask, workerFor: (root: string) => Worker): Promise<EvalResult> {
  const start = Date.now();
  const root = await sandbox();
  let problem: string | undefined, repaired: string | undefined;
  try { problem = await grade(root, task, workerFor(root), (why) => { repaired = why.replace(/\s+/g, " ").slice(0, 1500); }); }
  catch (error) { problem = error instanceof Error ? error.message : String(error); }
  finally { rmSync(root, { recursive: true, force: true }); }
  return { passed: !problem, detail: (problem ?? "").replace(/\s+/g, " ").slice(0, 300), seconds: Math.round((Date.now() - start) / 1000), ...(repaired ? { repaired } : {}) };
}

export type Results = Record<string, EvalResult>;
// What got better and what got worse since last time. Only tasks that both have can be compared.
export function compare(before: Results, now: Results) {
  const both = Object.keys(now).filter((name) => name in before);
  return {
    better: both.filter((n) => now[n].passed && !before[n].passed),
    worse: both.filter((n) => !now[n].passed && before[n].passed),
  };
}
