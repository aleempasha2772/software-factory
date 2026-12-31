import { loadConfig } from "../config/config.js";
import { makeWorker, withCopilot } from "../runtime/copilot.js";
import { scanProject } from "../scan/scan.js";
import { Progress } from "../progress.js";
import { pick, question } from "../terminal.js";
import { accept, carryOn, checkStart, decide } from "./runner.js";
import { lastRun, newRun, runFile, saveRun, type Run } from "./state.js";

const progress = new Progress();
const log = (line: string) => progress.log(line);
const ask = (text: string) => progress.whileWaiting(() => question(text));

// After a stop with something to repair, the person decides who repairs it. Returns false to leave it for later.
async function whoRepairs(run: Run): Promise<boolean> {
  if (!run.fix || run.step === "plan") return true;
  run.canAccept ??= !run.fix.startsWith("The tests fail"); // runs that an older version saved
  log(`Last problem:\n${run.fix}\n`);
  log("What should happen?");
  log("  1 = Copilot changes the code until this problem is gone. It may remove something that you asked for");
  log("  2 = I changed the code myself, check it again");
  if (run.canAccept) log("  3 = The code is right as it is, go on");
  log("  Enter = later");
  log("  Or type in your own words what Copilot should do");
  const choices = ["copilot", "me", ...(run.canAccept ? ["accept"] : [])];
  let answer = await question("> ");
  while (/^\d+$/.test(answer) && !pick(choices, answer)) answer = await question(`Type a number from 1 to ${choices.length}, or your own words: `);
  const choice = !answer ? "later" : pick(choices, answer) ?? "words";
  if (choice === "words") decide(run, answer);
  if (choice === "copilot" || choice === "words") run.step = "implement";
  if (choice === "me") run.fix = undefined;
  if (choice === "accept") accept(run);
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
  const interrupted = () => { progress.end(false, "interrupted"); log("The run is saved. Go on with: evsf run --continue"); process.exit(130); };
  process.once("SIGINT", interrupted); // Ctrl+C
  try {
    finished = await withCopilot((client) => carryOn(root, run, { worker: makeWorker(client, model, root, log, (what, detail) => progress.note(what, detail)), question: ask, log, progress }));
  } finally {
    process.off("SIGINT", interrupted);
    if (!finished) { saveRun(root, run); process.exitCode = 1; log("The run is saved. Go on with: evsf run --continue"); }
  }
  if (run.end === "finished") {
    log(`\nDone. Changed: ${run.changed.join(", ")}`);
    log(run.tests === "passed" ? "The tests pass." : "No tests were run, so check the change yourself.");
    log(`Saved to the memory: ${run.memory}\nReport: ${runFile(root, run, "report.md")}\nNothing was committed. Look at the change with: git status and git diff. New files are only in git status`);
  }
}
