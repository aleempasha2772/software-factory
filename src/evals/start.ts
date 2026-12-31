import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DIR, loadConfig, saveConfig } from "../config/config.js";
import { makeWorker, withCopilot } from "../runtime/copilot.js";
import { Progress } from "../progress.js";
import { question } from "../terminal.js";
import { compare, runEval, type Results } from "./run.js";
import { TASKS } from "./tasks.js";

const AT_ONCE = 3;
interface Saved { date: string; model: string; results: Results }

function lastResults(folder: string, model: string): Saved | undefined {
  if (!existsSync(folder)) return undefined;
  const all = readdirSync(folder).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(folder, f), "utf8")) as Saved);
  return all.filter((s) => s.model === model).at(-1);
}

export async function startEvals(root: string, options: { only?: string; list?: boolean }): Promise<void> {
  const tasks = TASKS.filter((t) => t.name.includes(options.only ?? ""));
  if (!tasks.length) throw new Error("No task has that name. See: evsf eval --list");
  if (options.list) { for (const t of tasks) console.log(`${t.name.padEnd(22)} ${t.about}`); return; }
  const config = loadConfig(root);
  if (!config.model) throw new Error("Choose a model first: evsf model");
  const model = config.model;
  const steps = tasks.reduce((sum, t) => sum + (t.kind === "run" ? 3 : 1), 0);
  console.log(`${tasks.length} tasks on a small sample project, not on your code. About ${steps} steps with ${model}. Each step uses your Copilot plan.`);
  if ((await question("Continue? (y/n) ")).toLowerCase() !== "y") return;

  const results: Results = {};
  const waiting = [...tasks];
  const progress = new Progress();
  progress.begin("evals");
  const count = () => progress.now(`${Object.keys(results).length} of ${tasks.length} finished`);
  count();
  await withCopilot((client) => Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let task = waiting.shift(); task; task = waiting.shift()) {
      progress.note("start", task.name);
      const result = results[task.name] = await runEval(task, (sandbox) => makeWorker(client, model, sandbox, () => {}));
      count();
      progress.log(`${result.passed ? "pass" : "FAIL"}  ${task.name.padEnd(22)} ${String(result.seconds).padStart(3)}s  ${result.repaired ? "(after one repair) " : ""}${result.detail}`);
    }
  }))).finally(() => progress.end(Object.keys(results).length === tasks.length));

  const folder = join(root, DIR, "evals");
  const before = lastResults(folder, model);
  saveConfig(root, config); // makes sure that the folder is hidden from Git
  mkdirSync(folder, { recursive: true });
  const date = new Date().toISOString();
  writeFileSync(join(folder, `${date.slice(0, 19).replace(/[:T]/g, "-")}.json`), JSON.stringify({ date, model, results } satisfies Saved, null, 2) + "\n");
  console.log(`\n${Object.values(results).filter((r) => r.passed).length} of ${tasks.length} passed.`);
  if (!before) return console.log("This is the first result for this model. The next one is compared with it.");
  const { better, worse } = compare(before.results, results);
  console.log(`Since ${before.date.slice(0, 10)}: better: ${better.join(", ") || "none"}. Worse: ${worse.join(", ") || "none"}.`);
  if (better.length || worse.length) console.log("Copilot does not answer the same every time. Run a changed task again with --only before you trust the difference.");
}
