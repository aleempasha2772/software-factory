import { loadConfig } from "../config/config.js";
import { makeWorker, withCopilot } from "../runtime/copilot.js";
import { scanProject } from "../scan/scan.js";
import { pick, question } from "../terminal.js";
import { carryOn, checkStart, decide } from "./runner.js";
import { lastRun, newRun, runFile, saveRun, type Run } from "./state.js";

const log = (line: string) => console.log(line);

// After a stop with something to repair, the person decides who repairs it. Returns false to leave it for later.
async function whoRepairs(run: Run): Promise<boolean> {
  if (!run.fix || run.step === "plan") return true;
  log(`Last problem:\n${run.fix}\n`);
  const answer = await question("1 = let Copilot repair it, 2 = I repaired it, check again, 3 = later, or type an answer for Copilot: ");
  const choice = pick(["copilot", "me", "later"], answer) ?? (/^\d*$/.test(answer) ? "later" : "copilot");
  if (choice === "copilot" && !/^\d+$/.test(answer)) decide(run, answer);
  if (choice === "copilot") run.step = "implement";
  if (choice === "me") run.fix = undefined;
  return choice !== "later";
}

export async function startRun(root: string, task: string | undefined, goOn: boolean): Promise<void> {
  const { model } = loadConfig(root);
  if (!model) throw new Error("Choose a model first: evsf model");
  let run: Run;
  if (goOn) {
    const last = lastRun(root);
    if (!last || last.step === "done") throw new Error('There is no open run. Start one: evsf run "<task>"');
    run = last;
    log(`Going on with: ${run.task}  (step: ${run.step})`);
    if (!await whoRepairs(run)) return;
  } else {
    if (!task?.trim()) throw new Error('Say what must be done: evsf run "<task>"');
    const base = checkStart(root);
    await scanProject(root); // the plan needs a fresh map
    run = newRun(root, task.trim(), base);
    log(`Copilot (${model}) reads the parts of your code that it needs, and does about 4 steps. Each step uses your Copilot plan.`);
  }
  let finished = false;
  try {
    finished = await withCopilot((client) => carryOn(root, run, { worker: makeWorker(client, model, root, log), question, log }));
  } finally {
    if (!finished) { saveRun(root, run); process.exitCode = 1; log("The run is saved. Go on with: evsf run --continue"); }
  }
  if (run.end === "finished") {
    log(`\nDone. Changed: ${run.changed.join(", ")}`);
    log(run.tests === "passed" ? "The tests pass." : "No tests were run, so check the change yourself.");
    log(`Saved to the memory: ${run.memory}\nReport: ${runFile(root, run, "report.md")}\nNothing was committed. Look at the change with: git diff`);
  }
}
