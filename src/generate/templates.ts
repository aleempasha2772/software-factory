import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DIR } from "../config/config.js";
import { agentFiles } from "./agents.js";
import { sectionsOf } from "./areas.js";
import { instructionFiles, type Checked } from "./instructions.js";
import { skillFiles } from "./skills.js";
import { findTestCommands } from "./test-commands.js";

export type Kind = "skills" | "agents" | "instructions";
export const KINDS: Kind[] = ["skills", "agents", "instructions"];

function readDocument(root: string, file: string): Checked {
  const path = join(root, DIR, file);
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  return { sections: sectionsOf(text), confirmed: /^> Status: CONFIRMED/m.test(text) };
}

// All files of the given kinds. Languages and areas come from the documents, so each project gets its own set.
export function templateFiles(root: string, app: string, kinds: Kind[], files: string[]): Record<string, string> {
  const areas = readDocument(root, "change-areas.md");
  return {
    ...(kinds.includes("skills") ? skillFiles(app, findTestCommands(root, files), areas) : {}),
    ...(kinds.includes("agents") ? agentFiles(app) : {}),
    ...(kinds.includes("instructions") ? instructionFiles(app, readDocument(root, "coding-standards.md"), areas) : {}),
  };
}
