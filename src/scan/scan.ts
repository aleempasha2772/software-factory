import { mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { DIR, loadConfig, saveConfig } from "../config/config.js";
import { buildMap } from "../kg/build.js";
import { saveMap } from "../kg/store.js";
import type { CodeMap } from "../kg/types.js";
import { listFiles } from "./files.js";
import { detectStack, stackAsMarkdown, type Found } from "./stack.js";

export interface ScanResult { files: string[]; stack: Found[]; map: CodeMap; notRead: string }

// Code that the map can't read yet, so the user knows what is missing
const NOT_READ_YET = new Set([".ts", ".tsx", ".js", ".jsx", ".py", ".kt", ".cbl", ".cob", ".cpy", ".swift", ".jsp"]);
function countNotRead(files: string[]): string {
  const counts = new Map<string, number>();
  for (const f of files) {
    const ext = extname(f).toLowerCase();
    if (NOT_READ_YET.has(ext)) counts.set(ext, (counts.get(ext) ?? 0) + 1);
  }
  return [...counts].map(([ext, n]) => `${n} ${ext}`).join(", ");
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
  return { files, stack, map, notRead: countNotRead(files) };
}
