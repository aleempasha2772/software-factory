#!/usr/bin/env node
import { Command } from "commander";
import { DIR } from "./config/config.js";
import { whoUses } from "./kg/query.js";
import { loadMap } from "./kg/store.js";
import { projectRoot } from "./scan/files.js";
import { scanProject } from "./scan/scan.js";

const program = new Command("evsf").description("Sets up a software factory in this project");

program.command("scan").description("Find the tech stack and build the code map. Uses no AI").action(async () => {
  const { files, stack, map, notRead } = await scanProject(projectRoot());
  const count = (...kinds: string[]) => map.items.filter((i) => kinds.includes(i.kind)).length;
  console.log(`Files found:  ${files.length}`);
  console.log(`Tech stack:   ${stack.map((s) => s.name).join(", ") || "nothing recognised"}`);
  console.log(`Java types:   ${count("class", "interface", "record", "enum")}`);
  console.log(`APIs:         ${count("endpoint")}`);
  console.log(`Links:        ${map.links.length}`);
  console.log(`Unclear:      ${map.unclear.length}  (see ${DIR}/map/unclear.txt)`);
  if (notRead) console.log(`Not mapped:   ${notRead} files (no reader for these yet)`);
});

program.command("apis").description("List every REST API in the map").action(() => {
  for (const i of loadMap(projectRoot()).items.filter((x) => x.kind === "endpoint")) {
    console.log(`${i.name}  [${i.module}]  ${i.path}:${i.line}`);
  }
});

program.command("who-uses <name>").description("Show what uses a class").action((name: string) => {
  const links = whoUses(loadMap(projectRoot()), name);
  if (!links.length) console.log(`Nothing found for ${name}.`);
  for (const l of links) console.log(`${l.from}  ${l.kind}  ${l.to}  [${l.status}]  ${l.path}:${l.line}`);
});

program.parseAsync().catch((error) => {
  console.error(`Problem: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
