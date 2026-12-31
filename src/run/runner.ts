import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { loadConfig } from "../config/config.js";
import { hash } from "../generate/write.js";
import { MEMORY } from "../generate/shared.js";
import { loadMap } from "../kg/store.js";
import type { Progress } from "../progress.js";
import type { Worker } from "../runtime/copilot.js";
import { changedFiles, currentCommit, diffOf } from "./changes.js";
import { Memory, saveMemory } from "./memory.js";
import { Plan, planAsText, planProblems } from "./plan.js";
import { implementPrompt, memoryPrompt, planPrompt, reviewPrompt } from "./prompts.js";
import { runFile, saveRun, type Run, type Step } from "./state.js";
import { runTests as realTests, testCommandsFor, type RunTests } from "./tests.js";

const Work = z.object({ summary: z.string(), question: z.string(), notDone: z.array(z.string()), otherFiles: z.array(z.object({ path: z.string(), why: z.string() })) });
export const Review = z.object({
  summary: z.string(),
  problems: z.array(z.object({ level: z.enum(["must fix", "should fix", "ask developer"]), file: z.string(), line: z.number(), text: z.string() })),
});

export interface Tools {
  worker: Worker;
  question: (text: string) => Promise<string>;
  log: (line: string) => void;
  runTests?: RunTests;
  progress?: Progress;
  until?: Step; // evals stop before this step
}

// A check that failed. The run is saved and can go on later.
class Stop extends Error {}
const approval = (plan: Plan) => hash(JSON.stringify(plan));

export const NO_EFFECT = "Nothing seems to use the code that this plan changes, so you may see no difference. Is that what you want?";

// Each step does one thing and returns the next step. Only code decides if a check has passed.
const STEPS: Record<Exclude<Step, "done">, (root: string, run: Run, tools: Tools) => Promise<Step>> = {
  async plan(root, run, { worker, log }) {
    const app = loadConfig(root).app;
    let problems: string[] = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const plan = await worker(planPrompt(root, app, run, loadMap(root), problems), Plan);
      problems = planProblems(root, plan);
      const forgotten = run.changed.filter((p) => !plan.files.some((f) => f.path === p));
      if (plan.status === "plan" && forgotten.length) problems.push(`These files are already changed, so the plan must name them: ${forgotten.join(", ")}`);
      if (problems.length) continue;
      if (plan.status !== "plan") {
        run.end = plan.status;
        run.summary = plan.answer;
        log(`${plan.status === "unclear" ? "The task is not clear yet. Start again with the answers in the task" : "This is already done"}:\n${plan.answer}`);
        return "done";
      }
      run.plan = plan;
      run.fix = run.approved = undefined;
      return "approve";
    }
    throw new Stop(`The plan is not usable:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  },

  async approve(root, run, { question, log }) {
    const plan = run.plan!;
    const commands = testCommandsFor(root, plan.files.map((f) => f.path));
    log(`\n${planAsText(plan)}\n`);
    log(commands.length ? `evsf will run these tests on your computer: ${commands.join(" ; ")}`
      : 'No test command was found, so nothing will prove that the change works. You can set one in .software-factory/config.json: "test": ["..."]');
    // Known by its empty list, so this warning does not depend on Copilot remembering to give it
    if (plan.usedBy?.length === 0) plan.questions = [NO_EFFECT, ...(plan.questions ?? []).slice(0, 3)];
    for (const open of plan.questions ?? []) {
      await askPerson(run, open, question);
    }
    if (plan.usedBy?.length === 0) plan.usedBy = ["nothing, and the person knows it"];
    if (plan.questions?.length) plan.questions = []; // answered, so a second try does not ask again
    const answer = await question("Approve this plan? (y = yes, n = stop, or type what must change) ");
    if (/^(y|yes)$/i.test(answer)) { run.approved = approval(plan); return run.testsBefore ? "implement" : "first tests"; }
    if (!answer || /^(n|no)$/i.test(answer)) throw new Stop("The plan was not approved. Nothing was changed.");
    run.fix = answer;
    run.notes.push(`The user corrected the plan: ${answer}`);
    return "plan";
  },

  // Tests that fail already would hide what the change breaks
  async "first tests"(root, run, tools) {
    const commands = testCommandsFor(root, run.plan!.files.map((f) => f.path));
    if (commands.length) {
      const { passed, output } = await (tools.runTests ?? realTests)(root, commands, runFile(root, run, "tests-before.txt"), (line) => tools.progress?.now(line));
      if (!passed) throw new Stop(`The tests fail before anything was changed. Fix that first, or set another command in .software-factory/config.json ("test": ["..."]).\n${output}`);
      run.leftovers = changedFiles(root);
    }
    run.testsBefore = true;
    return "implement";
  },

  async implement(root, run, { worker, log, question }) {
    if (run.approved !== approval(run.plan!)) throw new Stop("This plan has no approval."); // never edit without a yes to exactly this plan
    const work = await worker(implementPrompt(root, loadConfig(root).app, run, loadMap(root)), Work, run.plan!.files.map((f) => f.path));
    run.summary = work.summary;
    run.fix = run.missing = undefined;
    log(work.summary);
    run.changed = changedFiles(root).filter((p) => !run.leftovers.includes(p));
    if (work.otherFiles.length) {
      run.step = "plan";
      run.fix = `the implementer also needs ${work.otherFiles.map((f) => `${f.path} (${f.why})`).join(", ")}`;
      run.notes.push(`The first plan missed files: ${work.otherFiles.map((f) => f.path).join(", ")}`);
      throw new Stop(`The plan is not complete: ${run.fix}. Continue to get a new plan.`);
    }
    if (work.question.trim()) {
      await askPerson(run, work.question, question);
      return "implement"; // now with the answer
    }
    run.notDone = work.notDone; // only a remark for the reviewer: Git, the tests and the review decide
    return "check files";
  },

  async "check files"(root, run) {
    run.changed = changedFiles(root).filter((p) => !run.leftovers.includes(p));
    const planned = run.plan!.files.map((f) => f.path);
    const extra = run.changed.filter((p) => !planned.includes(p));
    if (extra.length) throw new Stop(`These files are not in the plan, but they were changed:\n${extra.map((p) => `- ${p}`).join("\n")}\nLook at them and undo them, then continue.`);
    const missing = planned.filter((p) => !run.changed.includes(p) && !run.unchanged?.includes(p));
    if (missing.length) {
      run.missing = missing;
      return repair(run, "check files", `The plan names these files, but they were not changed: ${missing.join(", ")}`, true);
    }
    return "tests";
  },

  async tests(root, run, tools) {
    const commands = testCommandsFor(root, run.plan!.files.map((f) => f.path));
    if (!commands.length) { run.tests = "none"; return "review"; }
    const { passed, output } = await (tools.runTests ?? realTests)(root, commands, runFile(root, run, "tests-after.txt"), (line) => tools.progress?.now(line));
    if (!passed) return repair(run, "check files", `The tests fail:\n${output}`);
    run.tests = "passed";
    return "review";
  },

  async review(root, run, { worker, log, question }) {
    const reviewed = currentState(root, run);
    const result = await worker(reviewPrompt(root, loadConfig(root).app, run, loadMap(root), diffOf(root, run.changed)), Review);
    if (currentState(root, run) !== reviewed) { run.step = "check files"; throw new Stop("The files changed during the review. Continue to check them again."); }
    run.problems = result.problems;
    log(result.summary);
    for (const p of result.problems) log(`  ${p.level}: ${p.file}:${p.line} ${p.text}`);
    const must = result.problems.filter((p) => p.level === "must fix");
    const open = result.problems.filter((p) => p.level === "ask developer");
    for (const p of open) await askPerson(run, `${p.file}:${p.line} ${p.text}`, question);
    if (open.length && !must.length) return "review"; // the reviewer looks again, with the answers
    if (must.length) return repair(run, "check files", `The reviewer found:\n${must.map((p) => `- ${p.file}:${p.line} ${p.text}`).join("\n")}`, true);
    return "memory";
  },

  async memory(root, run, { worker, log }) {
    const index = join(root, MEMORY, "index.md");
    const entry = await worker(memoryPrompt(run, existsSync(index) ? readFileSync(index, "utf8").slice(0, 20_000) : ""), Memory, "nothing");
    run.memory = saveMemory(root, entry, run.task);
    if (entry.wrong.length) log(`These memory entries may be wrong now, please look: ${entry.wrong.join(", ")}`);
    run.end = "finished";
    return "done";
  },
};

const currentState = (root: string, run: Run) => hash(changedFiles(root).join("\n") + diffOf(root, run.changed));

// Something that the person decided. Every later step gets it, and it goes into the memory.
export function decide(run: Run, decision: string): void {
  run.answers = [...(run.answers ?? []), decision];
  run.notes.push(`The user decided: ${decision}`);
}

const MAX_QUESTIONS = 6; // for one run, so that it can't ask forever
async function askPerson(run: Run, open: string, question: Tools["question"]): Promise<void> {
  if ((run.answers?.length ?? 0) >= MAX_QUESTIONS) throw new Stop(`Copilot keeps asking. Its last question: ${open}`);
  const said = await question(`Copilot asks: ${open}\nYour answer: `);
  if (!said) throw new Stop(`This question has no answer yet: ${open}`);
  decide(run, `${open} Answer: ${said}`);
}

// The person keeps the code as it is. The checks still run, but this point is settled.
export function accept(run: Run): void {
  decide(run, `The developer saw this and keeps the code as it is: ${run.fix}`);
  run.unchanged = [...(run.unchanged ?? []), ...(run.missing ?? [])];
  run.fix = run.missing = run.canAccept = undefined;
  run.step = "check files";
}

// Stops the run with something to repair. `next` is where it goes on when the person repaired it.
function repair(run: Run, next: Step, problem: string, canAccept = false): never {
  run.canAccept = canAccept;
  run.step = next;
  run.fix = problem;
  run.notes.push(problem.slice(0, 600));
  throw new Stop(problem);
}

export function checkStart(root: string): string {
  let base: string;
  try { base = currentCommit(root); } catch { throw new Error("Make a first commit before you start a run."); }
  const open = changedFiles(root);
  if (open.length) throw new Error(`Commit or stash your changes first, so that the run can tell its own changes apart:\n${open.slice(0, 10).map((p) => `- ${p}`).join("\n")}`);
  return base;
}

const ORDER = Object.keys(STEPS) as Step[];
// A few words for the line of a finished step
function resultOf(root: string, step: Step, run: Run): string {
  switch (step) {
    case "plan": return run.end ?? `${run.plan!.files.length} files to change`;
    case "approve": return run.step === "plan" ? "you want a new plan" : "you said yes";
    case "first tests": return testCommandsFor(root, run.plan!.files.map((f) => f.path)).length ? "passed" : "no tests found";
    case "tests": return run.tests === "none" ? "no tests found" : "passed";
    case "implement": return `${run.changed.length} files changed`;
    case "check files": return "only planned files changed";
    case "review": return run.step === "review" ? "looks again with your answer" : "nothing that must be fixed";
    case "memory": return "saved";
    default: return "";
  }
}

// Carries out the run from its current step. Returns true when it reached the end.
export async function carryOn(root: string, run: Run, tools: Tools): Promise<boolean> {
  const { log } = tools;
  if (currentCommit(root) !== run.base) throw new Error("There is a new commit since this run started. Start a new run.");
  run.stopped = undefined;
  while (run.step !== "done" && run.step !== tools.until) {
    saveRun(root, run);
    const now = run.step;
    if (tools.progress) tools.progress.begin(now, ORDER.slice(ORDER.indexOf(now) + 1));
    else log(`\n== ${now}`);
    try {
      run.step = await STEPS[now](root, run, tools);
      tools.progress?.end(true, resultOf(root, now, run));
    } catch (error) {
      tools.progress?.end(false);
      run.stopped = error instanceof Error ? error.message : String(error);
      saveRun(root, run);
      if (!(error instanceof Stop)) throw error;
      log(`\nStopped at "${now}". ${run.stopped}`);
      return false;
    }
  }
  saveRun(root, run);
  if (run.end === "finished") writeFileSync(runFile(root, run, "report.md"), report(run));
  return true;
}

export function report(run: Run): string {
  return [`# ${run.task}`, "", planAsText(run.plan!), "", `Done: ${run.summary}`, `Changed: ${run.changed.join(", ")}`,
    `Tests: ${run.tests === "passed" ? "passed" : "there were none to run"}`,
    `Review: ${run.problems.length ? run.problems.map((p) => `${p.level}: ${p.file}:${p.line} ${p.text}`).join("; ") : "no problems"}`,
    `Memory: ${run.memory}`, ""].join("\n");
}
