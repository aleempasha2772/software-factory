#!/usr/bin/env node
import { Command } from "commander";
import { DIR, loadConfig, saveConfig } from "./config/config.js";
import { whoUses } from "./kg/query.js";
import { loadMap } from "./kg/store.js";
import { confirmFile, drafts } from "./knowledge/confirm.js";
import { allowedModels, testModel, withCopilot } from "./runtime/copilot.js";
import { runDoctor } from "./runtime/doctor.js";
import { projectRoot } from "./scan/files.js";
import { scanProject } from "./scan/scan.js";
import { previewSetup, setupAll, setupFiles, setupKnowledge } from "./setup.js";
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
    console.log(`Saved ${chosen.name}. Next: evsf setup`);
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

const setup = program.command("setup").description("Create the documents, skills, agents and instructions for this project")
  .option("--dry-run", "show what would happen, without writing or sending anything")
  .action((options: { dryRun?: boolean }) =>
    options.dryRun ? previewSetup(projectRoot(), console.log) : setupAll(projectRoot(), console.log));

setup.command("knowledge").description("Only the documents. Sends parts of your code to Copilot").action(async () => {
  if (await setupKnowledge(projectRoot(), console.log)) console.log("Next: evsf confirm");
});
setup.command("skills").description("Only the skills. Uses no AI").action(() => setupFiles(projectRoot(), ["skills"], console.log));
setup.command("agents").description("Only the agents. Uses no AI").action(() => setupFiles(projectRoot(), ["agents"], console.log));
setup.command("instructions").description("Only the instructions. Uses no AI").action(() => setupFiles(projectRoot(), ["instructions"], console.log));

program.command("confirm").description("Check the drafts one by one and accept them").action(async () => {
  const root = projectRoot();
  const waiting = drafts(root);
  if (!waiting.length) return console.log("Nothing to confirm.");
  console.log(`${waiting.length} document(s) to check. A source shows where a statement comes from, not that it is true.`);
  for (const path of waiting) {
    console.log(`\nOpen ${path} in your editor. Read it, fix it, and save it.`);
    const answer = await question("Is it correct now? (y = confirm, n = later) ");
    if (answer.toLowerCase() !== "y") { console.log("Left as a draft."); continue; }
    console.log(confirmFile(root, path) ?? "Confirmed.");
  }
  // Skills and instructions are made from these documents, so they get your corrections too
  if (drafts(root).length < waiting.length) {
    console.log("\nUpdating the skills and instructions...");
    await setupFiles(root, ["skills", "instructions"], (line) => { if (!line.startsWith("unchanged")) console.log(line); });
  }
  const left = drafts(root).length;
  console.log(left ? `\n${left} still to check. Run evsf confirm again.` : "\nAll documents are confirmed.");
});

program.parseAsync().catch((error) => {
  console.error(`Problem: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
