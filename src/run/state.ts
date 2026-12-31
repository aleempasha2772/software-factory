import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DIR } from "../config/config.js";
import { slugOf } from "../generate/areas.js";
import type { Plan } from "./plan.js";

export type Step = "plan" | "approve" | "first tests" | "implement" | "check files" | "tests" | "review" | "memory" | "done";
export interface Problem { level: "must fix" | "should fix" | "ask developer"; file: string; line: number; text: string }
export interface Run {
  id: string; task: string; base: string; step: Step;
  plan?: Plan;
  approved?: string;       // the hash of the plan that the person said yes to
  testsBefore?: boolean;   // the tests passed before the change
  leftovers: string[];     // files that the tests themselves create
  changed: string[];
  tests?: "passed" | "none";
  problems: Problem[];
  summary?: string;
  fix?: string;            // what the implementer has to repair
  canAccept?: boolean;     // the person may keep the code as it is, which is never possible for failing tests
  notDone?: string[];      // what the implementer says is open
  missing?: string[];      // planned files that were not changed
  unchanged?: string[];    // planned files that the person accepted without a change
  answers?: string[];      // decisions of the person, they count for every later step
  notes: string[];         // corrections and stops, for the memory
  memory?: string;
  stopped?: string;
  end?: "finished" | "already done" | "unclear";
}

const folder = (root: string) => join(root, DIR, "runs");
export const runFile = (root: string, run: Run, name: string) => join(folder(root), run.id, name);

export function saveRun(root: string, run: Run): void {
  mkdirSync(join(folder(root), run.id), { recursive: true });
  writeFileSync(runFile(root, run, "run.json"), JSON.stringify(run, null, 2) + "\n");
}
export function newRun(root: string, task: string, base: string, now = new Date()): Run {
  const id = `${now.toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${slugOf(task) || "task"}`;
  return { id, task, base, step: "plan", leftovers: [], changed: [], problems: [], notes: [] };
}
export function lastRun(root: string): Run | undefined {
  if (!existsSync(folder(root))) return undefined;
  const id = readdirSync(folder(root)).filter((name) => existsSync(join(folder(root), name, "run.json"))).sort().at(-1);
  return id ? JSON.parse(readFileSync(join(folder(root), id, "run.json"), "utf8")) : undefined;
}
