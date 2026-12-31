import { loadConfig } from "./config/config.js";
import { KINDS, templateFiles, type Kind } from "./generate/templates.js";
import { hideFromGit, outdated, previewWrite, removeOutdated, writeSafely } from "./generate/write.js";
import { draftDocs, planParts } from "./knowledge/draft.js";
import { DOCS } from "./knowledge/prompts.js";
import { makeAsk, withCopilot } from "./runtime/copilot.js";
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

function planKnowledge(root: string, { files, map }: ScanResult, log: Log): void {
  const parts = planParts(root, map, files);
  if (!parts.length) throw new Error("No code was found that the map can read.");
  const changed = parts.filter((p) => !p.saved);
  for (const p of changed.filter((x) => x.notShown)) log(`Does not fit, ${p.name}: ${p.notShown}`);
  log(`Copilot will be called up to ${changed.length + DOCS.length} times with ${savedModel(root)}. Parts of your code are sent to it.`);
}

// Copilot writes the documents. Returns false when the user says no.
export async function setupKnowledge(root: string, log: Log, scan?: ScanResult): Promise<boolean> {
  const model = savedModel(root);
  const result = scan ?? await scanProject(root);
  planKnowledge(root, result, log);
  if ((await question("Continue? (y/n) ")).toLowerCase() !== "y") {
    log("Nothing was sent, and no documents were written.");
    return false;
  }
  const { files, stack, map } = result;
  const written = await withCopilot((client) =>
    draftDocs(root, loadConfig(root).app, files, stackAsMarkdown(stack), map, makeAsk(client, model), log));
  for (const [path, outcome] of Object.entries(written)) show(log, outcome, path);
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
