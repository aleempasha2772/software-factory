import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { sandbox } from "../src/evals/run.js";
import { changedFiles, diffOf } from "../src/run/changes.js";
import { planProblems, type Plan } from "../src/run/plan.js";
import { accept, NO_EFFECT, carryOn, checkStart } from "../src/run/runner.js";
import { lastRun, newRun, type Run } from "../src/run/state.js";
import { asksForSecrets, gate, type Worker } from "../src/runtime/copilot.js";
import { scanProject } from "../src/scan/scan.js";

const outside = mkdtempSync(join(tmpdir(), "evsf-outside-")); // a folder that is not in the project
let root: string, run: Run, lines: string[];
const plan = (...paths: string[]): Plan => ({
  status: "plan", answer: "do it", files: paths.map((path) => ({ path, action: "change", reason: "r" })), tests: [], risks: [], security: { needed: false, why: "" }, outOfScope: [], usedBy: ["the shop"], questions: [] });
const add = (path: string, text = "\n// more\n") => writeFileSync(join(root, path), (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : "") + text);
const DONE = { summary: "did it", question: "", notDone: [], otherFiles: [] };
const FINE = { summary: "good", problems: [] };
const MEMORY = { title: "More orders", done: "d", why: "w", learned: ["l"], open: [], helps: "for orders", wrong: [] };

// Plays Copilot: each step gives its answers one after another. A function may change files first.
type Answer = object | (() => object);
function worker(answers: Record<"plan" | "implement" | "review" | "memory", Answer[]>, seen: string[] = []): Worker {
  return async (prompt, schema) => {
    const step = prompt.startsWith("You are the architect") ? "plan" : prompt.startsWith("You are a senior") ? "implement" : prompt.startsWith("You are the reviewer") ? "review" : "memory";
    seen.push(prompt);
    const next = answers[step].shift();
    if (!next) throw new Error(`no answer left for ${step}`);
    return schema.parse(typeof next === "function" ? next() : next);
  };
}
const go = (w: Worker, answers: string[] = ["y"]) => carryOn(root, run, { worker: w, log: (l) => lines.push(l), question: async () => answers.shift() ?? "n" });
const change = (path = "src/orders.js", text?: string) => () => { add(path, text); return DONE; };

beforeEach(async () => { root = await sandbox(); run = newRun(root, "Change an order", checkStart(root)); lines = []; });
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a task goes through every step and is saved to the memory", async () => {
  const seen: string[] = [];
  expect(await go(worker({ plan: [plan("src/orders.js")], implement: [change()], review: [FINE], memory: [MEMORY] }, seen))).toBe(true);
  expect(run).toMatchObject({ end: "finished", tests: "passed", changed: ["src/orders.js"], memory: ".software-factory/memory/more-orders.md" });
  expect(readFileSync(join(root, ".software-factory/memory/index.md"), "utf8")).toContain("- [More orders](more-orders.md): for orders");
  expect(seen.at(-1)).toContain("the tests were run after the change and they pass");
  expect(seen[0]).toContain('word "Order"'); // the map helps the architect
  expect(changedFiles(root)).toEqual(["src/orders.js"]); // nothing of evsf shows up in Git
});
test("nothing is changed without a yes", async () => {
  expect(await go(worker({ plan: [plan("src/orders.js")], implement: [], review: [], memory: [] }), ["n"])).toBe(false);
  expect(run.step).toBe("approve");
  run.step = "implement"; // even when the saved step is wrong
  expect(await go(worker({ plan: [], implement: [change()], review: [], memory: [] }))).toBe(false);
  expect(changedFiles(root)).toEqual([]);
});
test("a plan that changed after the approval must be approved again", async () => {
  run.plan = plan("src/orders.js"); run.step = "approve";
  await go(worker({ plan: [], implement: [], review: [], memory: [] })).catch(() => {}); // the yes is saved, then the fake has no answer
  run.plan.files.push({ path: "src/refunds.js", action: "change", reason: "sneaked in" });
  run.step = "implement";
  expect(await go(worker({ plan: [], implement: [change()], review: [], memory: [] }))).toBe(false);
  expect(run.stopped).toContain("no approval");
});
test("a correction leads to a new plan", async () => {
  const seen: string[] = [];
  await go(worker({ plan: [plan("src/orders.js"), plan("src/refunds.js")], implement: [change("src/refunds.js")], review: [FINE], memory: [MEMORY] }, seen), ["use refunds", "y"]);
  expect(seen[1]).toContain("use refunds");
  expect(run.end).toBe("finished");
});
test("a question is asked before the approval, and the answer reaches every later step", async () => {
  const seen: string[] = [];
  const asked = { ...plan("src/orders.js"), questions: ["May the customer id be logged?"] };
  expect(await go(worker({ plan: [asked], implement: [change()], review: [FINE], memory: [MEMORY] }, seen), ["yes, it is a random id", "y"])).toBe(true);
  for (const prompt of seen.slice(1)) expect(prompt).toContain("May the customer id be logged? Answer: yes, it is a random id");
});
test("a question from the implementer or the reviewer is asked at once, and the work goes on", async () => {
  const seen: string[] = [];
  const w = worker({ plan: [plan("src/orders.js")], implement: [{ ...DONE, question: "May it be logged?" }, change()], review: [{ summary: "s", problems: [{ level: "ask developer", file: "src/orders.js", line: 2, text: "Is the log wanted?" }] }, FINE], memory: [MEMORY] }, seen);
  expect(await go(w, ["y", "yes, log it", "yes, wanted"])).toBe(true);
  expect(seen[2]).toContain("Answer: yes, log it");
  expect(seen[4]).toContain("Is the log wanted? Answer: yes, wanted");
});
test("what the implementer calls open goes to the reviewer and does not stop the run", async () => {
  const seen: string[] = [];
  const w = worker({ plan: [plan("src/orders.js")], implement: [() => { add("src/orders.js"); return { ...DONE, notDone: ["The memory was not saved"] }; }], review: [FINE], memory: [MEMORY] }, seen);
  expect(await go(w)).toBe(true);
  expect(seen[2]).toContain("- The memory was not saved");
});
test("the person can keep the code as it is, but never with failing tests", async () => {
  const bad = { summary: "s", problems: [{ level: "must fix", file: "src/orders.js", line: 1, text: "logs an id" }] };
  const seen: string[] = [];
  const w = worker({ plan: [plan("src/orders.js", "src/report.js")], implement: [change()], review: [bad, FINE], memory: [MEMORY] }, seen);
  expect(await go(w)).toBe(false); // report.js was not changed
  expect(run.canAccept).toBe(true);
  accept(run);
  expect(await go(w)).toBe(false); // the reviewer is not happy
  accept(run);
  expect(await go(w)).toBe(true);
  expect(seen[3]).toContain("keeps the code as it is: The reviewer found");
  execFileSync("git", ["checkout", "-q", "."], { cwd: root });
  run = newRun(root, "z", run.base);
  expect(await go(worker({ plan: [plan("src/orders.js")], implement: [change("src/orders.js", "\nthrow new Error('x');\n")], review: [], memory: [] }))).toBe(false);
  expect(run.canAccept).toBe(false);
});
test("the person is warned when nothing uses the change, but only then", async () => {
  const asked: string[] = [];
  const question = async (text: string) => { asked.push(text); return "y"; };
  const start = (p: Plan) => carryOn(root, run, { worker: worker({ plan: [p], implement: [], review: [], memory: [] }), log: () => {}, question, until: "first tests" });
  await start(plan("src/orders.js"));
  expect(asked).toHaveLength(1); // the approval
  run = newRun(root, "x", run.base);
  await start({ ...plan("src/orders.js"), usedBy: [] });
  expect(asked[1]).toContain(NO_EFFECT);
  expect(run.answers).toHaveLength(1);
});
test("a question without an answer changes nothing", async () => {
  expect(await go(worker({ plan: [{ ...plan("src/orders.js"), questions: ["Log it?"] }], implement: [change()], review: [], memory: [] }), [""])).toBe(false);
  expect(run.step).toBe("approve");
  expect(changedFiles(root)).toEqual([]);
});
test("a file outside the plan stops the run", async () => {
  const w = worker({ plan: [plan("src/orders.js")], implement: [() => { add("src/orders.js"); add("src/new.js"); return DONE; }], review: [FINE], memory: [MEMORY] });
  expect(await go(w)).toBe(false);
  expect(run.stopped).toContain("src/new.js");
  rmSync(join(root, "src/new.js"));
  expect(await go(w)).toBe(true); // goes on after the person cleaned up
});
test("failing tests stop the run, and the repair gets the output", async () => {
  const seen: string[] = [];
  const w = worker({ plan: [plan("src/orders.js")], implement: [change("src/orders.js", "\nthrow new Error('broken on purpose');\n"),
    () => { writeFileSync(join(root, "src/orders.js"), readFileSync(join(root, "src/orders.js"), "utf8").replace(/throw new Error\('broken.*/, "// ok")); return DONE; }], review: [FINE], memory: [MEMORY] }, seen);
  expect(await go(w)).toBe(false);
  expect(run.step).toBe("check files");
  expect(run.fix).toContain("broken on purpose");
  run.step = "implement";
  expect(await go(w)).toBe(true);
  expect(seen[2]).toContain("broken on purpose");
});
test("tests that fail before the change stop the run", async () => {
  add("test/shop.js", "\ntest('old problem', () => assert.fail());\n");
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "x"], { cwd: root });
  run = newRun(root, "x", checkStart(root));
  expect(await go(worker({ plan: [plan("src/orders.js")], implement: [], review: [], memory: [] }))).toBe(false);
  expect(run.stopped).toContain("before anything was changed");
});
test("a serious finding stops the run, a small one does not", async () => {
  const found = (level: string) => ({ summary: "s", problems: [{ level, file: "src/orders.js", line: 3, text: "bad" }] });
  const w = worker({ plan: [plan("src/orders.js")], implement: [change()], review: [found("must fix"), found("should fix")], memory: [MEMORY] });
  expect(await go(w)).toBe(false);
  expect(run.fix).toContain("bad");
  expect(await go(w)).toBe(true);
});
test("a missing file or an unfinished part stops the run", async () => {
  expect(await go(worker({ plan: [plan("src/orders.js", "src/report.js")], implement: [change()], review: [], memory: [] }))).toBe(false);
  expect(run.fix).toContain("src/report.js");
  run = newRun(root, "y", run.base); execFileSync("git", ["checkout", "-q", "."], { cwd: root });
  expect(await go(worker({ plan: [plan("src/orders.js")], implement: [() => { add("src/orders.js"); return { ...DONE, otherFiles: [{ path: "src/report.js", why: "same list" }] }; }], review: [], memory: [] }))).toBe(false);
  expect(run.step).toBe("plan"); // needs a new plan and a new approval
});
test("a task that is done or unclear ends without a change", async () => {
  expect(await go(worker({ plan: [{ ...plan(), status: "already done", answer: "see orders.js" }], implement: [], review: [], memory: [] }))).toBe(true);
  expect(run.end).toBe("already done");
});
test("a run is saved and refuses a wrong start", async () => {
  await go(worker({ plan: [plan("src/orders.js")], implement: [], review: [], memory: [] }), ["n"]);
  expect(lastRun(root)).toMatchObject({ id: run.id, step: "approve" });
  add("src/orders.js");
  expect(() => checkStart(root)).toThrow("Commit or stash");
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "x"], { cwd: root });
  await expect(go(worker({ plan: [], implement: [], review: [], memory: [] }))).rejects.toThrow("new commit");
});
test("bad plans are refused by code", () => {
  symlinkSync(outside, join(root, "out"), "junction");
  writeFileSync(join(root, ".gitignore"), "gen/\n");
  const bad = (path: string, action: "change" | "create" = "create") => planProblems(root, { ...plan(), files: [{ path, action, reason: "" }] }).length;
  for (const path of ["../x.js", "/etc/x", "out/x.js", ".git/config", ".github/workflows/x.yml", ".software-factory/x", ".env", "src/orders.js", "./src/new.js", "gen/x.js"]) expect(bad(path), path).toBe(1);
  expect(bad("src/none.js", "change")).toBe(1);
  expect(bad("src/deep/new.js")).toBe(0);
});
test("Copilot can only read the project and change the planned files", () => {
  symlinkSync(outside, join(root, "out"), "junction");
  const decide = gate(root, ["src/orders.js"], () => {});
  const ok = (request: Parameters<typeof decide>[0]) => decide(request).kind === "approve-once";
  expect(ok({ kind: "read", path: join(root, "src/refunds.js") })).toBe(true);
  for (const path of ["/etc/hosts", join(root, "out/hosts"), join(root, ".env"), undefined]) expect(ok({ kind: "read", path })).toBe(false);
  expect(ok({ kind: "write", fileName: join(root, "src/orders.js") })).toBe(true);
  expect(ok({ kind: "write", fileName: join(root, "src/refunds.js") })).toBe(false);
  expect(ok({ kind: "write", fileName: join(root, "src/orders.js"), fileEdits: [{ path: join(root, "src/refunds.js") }] })).toBe(false);
  for (const kind of ["shell", "url", "mcp", "memory"]) expect(ok({ kind })).toBe(false);
  expect(asksForSecrets({ pattern: "KEY", glob: "**/.env*" })).toBe(true);
  expect(asksForSecrets({ pattern: "secret", path: "src" })).toBe(false);
});
test("the diff doesn't show files behind a link", () => {
  writeFileSync(join(outside, "private.txt"), "from outside\n");
  symlinkSync(outside, join(root, "link"), "junction");
  const diff = diffOf(root, changedFiles(root));
  expect(diff).toContain("new link link");
  expect(diff).not.toContain("from outside");
});
test("the diff shows new files and hides secrets", () => {
  add("src/orders.js"); add("src/new.js", 'const password = "hunter2";\n');
  const diff = diffOf(root, changedFiles(root));
  expect(diff).toContain("+// more");
  expect(diff).toContain("new file src/new.js");
  expect(diff).not.toContain("hunter2");
});
