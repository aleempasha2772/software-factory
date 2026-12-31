#!/usr/bin/env node
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { DIR, loadConfig, saveConfig } from "./config/config.js";
import { about, findItems, whoUses } from "./kg/query.js";
import { loadMap } from "./kg/store.js";
import { BUSINESS_MAP } from "./knowledge/business.js";
import { confirmFile, drafts } from "./knowledge/confirm.js";
import { allowedModels, testModel, withCopilot } from "./runtime/copilot.js";
import { runDoctor } from "./runtime/doctor.js";
import { startEvals } from "./evals/start.js";
import { startRun } from "./run/start.js";
import { projectRoot } from "./scan/files.js";
import { scanProject } from "./scan/scan.js";
import { previewSetup, setupAll, setupFiles, setupKnowledge, setupOntology } from "./setup.js";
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
  const business = loadMap(projectRoot()).items.filter((i) => ["word", "rule", "area"].includes(i.kind)).length;
  if (business) console.log(`Business:     ${business} words, rules and areas`);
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

program.command("about <name>").description("Show what the map knows about a business word, rule, area, class, table or API").action((name: string) => {
  const map = loadMap(projectRoot());
  const found = findItems(map, name);
  if (!found.length) console.log(`Nothing found for ${name}.`);
  for (const item of found.slice(0, 5)) console.log(`${about(map, item).join("\n")}\n`);
  if (found.length > 5) console.log(`${found.length - 5} more. Use a more exact name.`);
});

const setup = program.command("setup").description("Create the documents, skills, agents and instructions for this project")
  .option("--dry-run", "show what would happen, without writing or sending anything")
  .action((options: { dryRun?: boolean }) =>
    options.dryRun ? previewSetup(projectRoot(), console.log) : setupAll(projectRoot(), console.log));

setup.command("knowledge").description("Only the documents. Sends parts of your code to Copilot").action(async () => {
  if (await setupKnowledge(projectRoot(), console.log)) console.log("Next: evsf confirm");
});
setup.command("ontology").description("Link business words, rules and areas to the code. One Copilot call").action(async () => {
  if (await setupOntology(projectRoot(), console.log)) console.log("Next: evsf confirm");
});
setup.command("skills").description("Only the skills. Uses no AI").action(() => setupFiles(projectRoot(), ["skills"], console.log));
setup.command("agents").description("Only the agents. Uses no AI").action(() => setupFiles(projectRoot(), ["agents"], console.log));
setup.command("instructions").description("Only the instructions. Uses no AI").action(() => setupFiles(projectRoot(), ["instructions"], console.log));

program.command("run [task]").description("Carry out a task: plan, your approval, change, checks, tests, review, memory")
  .option("--continue", "go on with the last run")
  .action((task: string | undefined, options: { continue?: boolean }) => startRun(projectRoot(), task, !!options.continue));

program.command("eval").description("Let the agents do sample tasks, and compare the result with last time")
  .option("--only <name>", "only the tasks with this text in their name")
  .option("--list", "show the tasks, without calling Copilot")
  .action((options: { only?: string; list?: boolean }) => startEvals(projectRoot(), options));

program.command("confirm").description("Check the drafts one by one and accept them").action(async () => {
  const root = projectRoot();
  const waiting = drafts(root);
  if (!waiting.length) return console.log(`Nothing to confirm.${existsSync(join(root, BUSINESS_MAP)) ? "" : " Next: evsf setup ontology"}`);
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
  if (!left && !existsSync(join(root, BUSINESS_MAP))) console.log("Next: evsf setup ontology");
});

program.parseAsync().catch((error) => {
  console.error(`Problem: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
