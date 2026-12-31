import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DIR, loadConfig, saveConfig } from "../config/config.js";
import { saveStarters } from "../generate/starters.js";
import { buildMap } from "../kg/build.js";
import { saveIntegrations } from "../kg/integrations.js";
import { checkMap } from "../kg/ontology.js";
import { saveMap } from "../kg/store.js";
import type { CodeMap } from "../kg/types.js";
import { withBusiness } from "../knowledge/business.js";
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

// Reads the project and builds the map. Saves everything in .software-factory/, unless `save` is false.
export async function scanProject(root: string, save = true): Promise<ScanResult> {
  const config = loadConfig(root);
  const files = listFiles(root, config.exclude);
  const stack = detectStack(root, files);
  const map = await buildMap(root, files);
  if (save) {
    saveConfig(root, config);
    const all = withBusiness(root, map);
    saveMap(root, { ...all, unclear: [...all.unclear, ...checkMap(all)] }); // the prompts use the code map only, so words and rules can't influence them
    saveStarters(root);
    saveIntegrations(root, map, stack.map((s) => s.name));
    writeFileSync(join(root, DIR, "stack.json"), JSON.stringify(stack, null, 2) + "\n");
    writeFileSync(join(root, DIR, "tech-stack.md"), stackAsMarkdown(stack));
  }
  return { files, stack, map, otherFiles: countOtherFiles(map) };
}
