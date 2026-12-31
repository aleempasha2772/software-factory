import { loadConfig } from "./config/config.js";
import { KINDS, templateFiles, type Kind } from "./generate/templates.js";
import { hideFromGit, outdated, previewWrite, removeOutdated, writeSafely } from "./generate/write.js";
import { BUSINESS_MAP, draftBusinessMap, planBusinessMap } from "./knowledge/business.js";
import { draftDocs, planParts } from "./knowledge/draft.js";
import { DOCS } from "./knowledge/prompts.js";
import { Progress } from "./progress.js";
import { makeAsk, withCopilot, type Ask } from "./runtime/copilot.js";
import { scanProject, type ScanResult } from "./scan/scan.js";
import { stackAsMarkdown } from "./scan/stack.js";
import { question } from "./terminal.js";

type Log = (line: string) => void;
const show = (log: Log, result: string, path: string) => log(`${result.padEnd(22)} ${path}`);

function savedModel(root: string): string {
  const { model } = loadConfig(root);
  if (!model) throw new Error("Choose a model first: evsf model");
  return model;
}

function planKnowledge(root: string, { files, map }: ScanResult, log: Log): number {
  const parts = planParts(root, map, files);
  if (!parts.length) throw new Error("No code was found that the map can read.");
  const changed = parts.filter((p) => !p.saved);
  for (const p of changed.filter((x) => x.notShown)) log(`Does not fit, ${p.name}: ${p.notShown}`);
  log(`Copilot will be called up to ${changed.length + DOCS.length} times with ${savedModel(root)}. Parts of your code are sent to it.`);
  return changed.length + DOCS.length;
}

// Shows a clock and counts the answers while Copilot works
async function showing<T>(title: string, most: number, work: (watch: (ask: Ask) => Ask, line: Log) => Promise<T>): Promise<T> {
  const progress = new Progress();
  let answers = 0;
  const count = () => progress.now(`${answers} of ${most > 1 ? "up to " : ""}${most} answers`);
  const watch = (ask: Ask): Ask => async (prompt, schema) => { const answer = await ask(prompt, schema); answers++; count(); return answer; };
  progress.begin(title);
  count();
  try {
    const result = await work(watch, (line) => { const [what, ...rest] = line.trim().split(" "); if (/^(Reading|Writing)$/.test(what)) progress.note(what, rest.join(" ")); else progress.log(line); });
    progress.end(true, `${answers} answers`);
    return result;
  } catch (error) { progress.end(false); throw error; }
}

// Copilot writes the documents. Returns false when the user says no.
export async function setupKnowledge(root: string, log: Log, scan?: ScanResult): Promise<boolean> {
  const model = savedModel(root);
  const result = scan ?? await scanProject(root);
  const most = planKnowledge(root, result, log);
  if ((await question("Continue? (y/n) ")).toLowerCase() !== "y") {
    log("Nothing was sent, and no documents were written.");
    return false;
  }
  const { files, stack, map } = result;
  const written = await showing("Copilot writes", most, (watch, line) => withCopilot((client) =>
    draftDocs(root, loadConfig(root).app, files, stackAsMarkdown(stack), map, watch(makeAsk(client, model)), line)));
  for (const [path, outcome] of Object.entries(written)) show(log, outcome, path);
  return true;
}

// Copilot connects the business words, rules and areas to the code. One call. Returns false when the user says no.
export async function setupOntology(root: string, log: Log): Promise<boolean> {
  const model = savedModel(root);
  const { map } = await scanProject(root);
  const plan = planBusinessMap(root, map);
  if (!plan.subjects.length) throw new Error("There are no words or areas yet. Run evsf setup knowledge first.");
  if (plan.upToDate) { log("The business map is up to date."); return true; }
  if (plan.subjects.some((s) => s.status !== "confirmed")) {
    log("The glossary or the change areas are still drafts. Run evsf confirm first, or you may have to do this again.");
  }
  log(`Copilot will be called once with ${model}. It gets ${plan.subjects.length} words, rules and areas, and the names of ${plan.items.length} code items. No code is sent.`);
  if ((await question("Continue? (y/n) ")).toLowerCase() !== "y") { log("Nothing was sent."); return false; }
  show(log, await showing("Copilot links", 1, (watch) => withCopilot((client) => draftBusinessMap(root, plan, watch(makeAsk(client, model))))), BUSINESS_MAP);
  await scanProject(root); // puts the new links into the map
  return true;
}

const oldFiles = (root: string, kinds: Kind[], paths: string[]) => kinds.flatMap((kind) => outdated(root, `.github/${kind}/`, paths));

// Skills, agents and instructions come from templates and your documents, so nothing is sent anywhere.
export async function setupFiles(root: string, kinds: Kind[], log: Log, scan?: ScanResult): Promise<void> {
  const { files } = scan ?? await scanProject(root);
  const wanted = templateFiles(root, loadConfig(root).app, kinds, files);
  for (const [path, text] of Object.entries(wanted)) show(log, writeSafely(root, path, text, "ready"), path);
  const old = oldFiles(root, kinds, Object.keys(wanted));
  removeOutdated(root, old);
  for (const path of old) show(log, "removed, not used now", path);
  hideFromGit(root);
}

export async function setupAll(root: string, log: Log): Promise<void> {
  savedModel(root);
  const scan = await scanProject(root);
  const wrote = await setupKnowledge(root, log, scan);
  await setupFiles(root, KINDS, log, scan);
  log(wrote ? "Next: evsf confirm" : "Skills, agents and instructions are ready. For the documents, run: evsf setup knowledge");
}

// Shows what setup would do. Writes nothing and calls nobody.
export async function previewSetup(root: string, log: Log): Promise<void> {
  const scan = await scanProject(root, false);
  planKnowledge(root, scan, log);
  const wanted = templateFiles(root, loadConfig(root).app, KINDS, scan.files);
  for (const [path, text] of Object.entries(wanted)) show(log, `would be: ${previewWrite(root, path, text)}`, path);
  for (const path of oldFiles(root, KINDS, Object.keys(wanted))) show(log, "would be: removed", path);
  log("Nothing was written or sent.");
}
