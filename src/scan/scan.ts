import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DIR, loadConfig, saveConfig } from "../config/config.js";
import { buildMap } from "../kg/build.js";
import { saveMap } from "../kg/store.js";
import type { CodeMap } from "../kg/types.js";
import { listFiles } from "./files.js";
import { detectStack, stackAsMarkdown, type Found } from "./stack.js";

export interface ScanResult { files: string[]; stack: Found[]; map: CodeMap; otherFiles: string }

// For example "44 COBOL, 62 Copybook": the files in the map that are not Java
function countOtherFiles(map: CodeMap): string {
  const counts = new Map<string, number>();
  for (const { kind } of map.items.filter((i) => i.id.startsWith("file:"))) {
    const language = kind.replace(/ file$/, "");
    counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([language, n]) => `${n} ${language}`).join(", ");
}

// Reads the project, builds the map and saves everything in .software-factory/
export async function scanProject(root: string): Promise<ScanResult> {
  const config = loadConfig(root);
  const files = listFiles(root, config.exclude);
  const stack = detectStack(root, files);
  const map = await buildMap(root, files);

  mkdirSync(join(root, DIR), { recursive: true });
  writeFileSync(join(root, DIR, ".gitignore"), "*\n"); // hides this folder from Git, itself included
  saveConfig(root, config);
  saveMap(root, map);
  writeFileSync(join(root, DIR, "stack.json"), JSON.stringify(stack, null, 2) + "\n");
  writeFileSync(join(root, DIR, "tech-stack.md"), stackAsMarkdown(stack));
  return { files, stack, map, otherFiles: countOtherFiles(map) };
}
