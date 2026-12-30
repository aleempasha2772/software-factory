#!/usr/bin/env node
import { Command } from "commander";
import { DIR, loadConfig, saveConfig } from "./config/config.js";
import { whoUses } from "./kg/query.js";
import { loadMap } from "./kg/store.js";
import { draftDocs, planParts } from "./knowledge/draft.js";
import { DOCS } from "./knowledge/prompts.js";
import { allowedModels, makeAsk, testModel, withCopilot } from "./runtime/copilot.js";
import { runDoctor } from "./runtime/doctor.js";
import { projectRoot } from "./scan/files.js";
import { scanProject } from "./scan/scan.js";
import { stackAsMarkdown } from "./scan/stack.js";
import { pick, question } from "./terminal.js";

const program = new Command("evsf").description("Sets up a software factory in this project");

program.command("doctor").description("Check that everything needed is here").action(() => runDoctor(console.log));

program.command("model").description("Choose the Copilot model for the setup").action(async () => {
  const root = projectRoot();
  await withCopilot(async (client) => {
    const models = await allowedModels(client);
    if (!models.length) throw new Error("No models are allowed for this account. Ask your GitHub admin.");
    const saved = loadConfig(root).model;
    models.forEach((m, i) => {
      const cost = m.billing?.multiplier;
      const notes = [cost === undefined ? "" : `cost x${cost}`, m.id === saved ? "current" : ""].filter(Boolean).join(", ");
      console.log(`${String(i + 1).padStart(3)}  ${m.name}${notes ? `  (${notes})` : ""}`);
    });
    let chosen;
    while (!(chosen = pick(models, await question(`Choose a model (1-${models.length}): `)))) {
      console.log("That number is not in the list.");
    }
    console.log(`Testing ${chosen.name}...`);
    await testModel(client, chosen.id);
    saveConfig(root, { ...loadConfig(root), model: chosen.id });
    console.log(`Saved ${chosen.name}. Next: evsf scan`);
  });
});

program.command("scan").description("Find the tech stack and build the code map. Uses no AI").action(async () => {
  const { files, stack, map, otherFiles } = await scanProject(projectRoot());
  const count = (...kinds: string[]) => map.items.filter((i) => kinds.includes(i.kind)).length;
  console.log(`Files found:  ${files.length}`);
  console.log(`Tech stack:   ${stack.map((s) => s.name).join(", ") || "nothing recognised"}`);
  console.log(`Java types:   ${count("class", "interface", "record", "enum")}`);
  console.log(`APIs:         ${count("endpoint")}`);
  if (otherFiles) console.log(`Other files:  ${otherFiles}`);
  console.log(`Links:        ${map.links.length}`);
  console.log(`Unclear:      ${map.unclear.length}  (see ${DIR}/map/unclear.txt)`);
});

program.command("apis").description("List every REST API in the map").action(() => {
  for (const i of loadMap(projectRoot()).items.filter((x) => x.kind === "endpoint")) {
    console.log(`${i.name}  [${i.module}]  ${i.path}:${i.line}`);
  }
});

program.command("who-uses <name>").description("Show what uses a class or file").action((name: string) => {
  const links = whoUses(loadMap(projectRoot()), name);
  if (!links.length) console.log(`Nothing found for ${name}.`);
  for (const l of links) console.log(`${l.from}  ${l.kind}  ${l.to}  [${l.status}]  ${l.path}:${l.line}`);
});

const setup = program.command("setup").description("Create the factory files for this project");

setup.command("knowledge").description("Let Copilot write the documents. Sends parts of your code to Copilot").action(async () => {
  const root = projectRoot();
  const { app, model } = loadConfig(root);
  if (!model) throw new Error("Choose a model first: evsf model");
  const { files, stack, map } = await scanProject(root);
  const parts = planParts(root, map, files);
  if (!parts.length) throw new Error("No code was found that the map can read.");

  const changed = parts.filter((p) => !p.saved);
  for (const p of changed.filter((x) => x.notShown)) console.log(`Does not fit, ${p.name}: ${p.notShown}`);
  console.log(`Copilot will be called up to ${changed.length + DOCS.length} times with ${model}. Parts of your code are sent to it.`);
  if ((await question("Continue? (y/n) ")).toLowerCase() !== "y") return console.log("Stopped. Nothing was sent.");

  const results = await withCopilot((client) =>
    draftDocs(root, app, files, stackAsMarkdown(stack), map, makeAsk(client, model), console.log));
  for (const [path, result] of Object.entries(results)) console.log(`${result.padEnd(22)} ${path}`);
  console.log("Next: read the drafts and correct them.");
});

program.parseAsync().catch((error) => {
  console.error(`Problem: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
