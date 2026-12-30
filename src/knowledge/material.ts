import type { CodeMap, Item } from "../kg/types.js";
import { readSafe } from "../scan/files.js";
import { isTest, languageOf } from "../scan/languages.js";

const MAX_CODE = 100_000;   // characters of code per call
const MAX_SAMPLES = 40_000; // characters of code for the coding standards
const MAX_FILE = 25_000;    // characters of one file
const MAX_FACTS = 400;      // lines of facts per call
const BIG = 80, SMALL = 10; // files in one part

export interface Part { name: string; items: Item[] }
export interface Material { facts: string; code: string; notShown: string }

// One part is one module. A big module is split by folder, so a large old system also works.
export function partsOf(map: CodeMap): Part[] {
  const parts: Part[] = [];
  const count = (items: Item[]) => new Set(items.map((i) => i.path)).size;
  const split = (name: string, items: Item[], depth: number) => {
    const folders = new Map<string, Item[]>();
    const rest: Item[] = [];
    for (const item of items) {
      const steps = item.path.split("/");
      if (steps.length - 1 <= depth) { rest.push(item); continue; }
      const key = steps.slice(0, depth + 1).join("/");
      folders.set(key, [...(folders.get(key) ?? []), item]);
    }
    if (count(items) <= BIG || folders.size === 0) { parts.push({ name, items }); return; }
    for (const [folder, list] of folders) {
      if (count(list) < SMALL) rest.push(...list);
      else split(folder, list, depth + 1);
    }
    if (rest.length) parts.push({ name: `${name} (other files)`, items: rest });
  };
  for (const module of [...new Set(map.items.map((i) => i.module).filter(Boolean))].sort()) {
    split(module, map.items.filter((i) => i.module === module), 0);
  }
  return parts;
}

function block(root: string, path: string, max: number): { text: string; cut: boolean } {
  const code = readSafe(root, path);
  const cut = code.length > max;
  return { text: `--- ${path}${cut ? " (only the first part is shown)" : ""}\n${code.slice(0, max)}\n`, cut };
}

// The files that tell the most come first: the most connected ones, and the usual starting points
function byImportance(map: CodeMap, items: Item[]): string[] {
  const linked = new Map<string, number>();
  for (const l of map.links) for (const id of [l.from, l.to]) linked.set(id, (linked.get(id) ?? 0) + 1);
  const weight = new Map<string, number>();
  for (const i of items) weight.set(i.path, (weight.get(i.path) ?? 0) + (linked.get(i.id) ?? 0));
  for (const path of weight.keys()) {
    if (/(^|\/)(main|app|index|server|program|routes?|urls)\.\w+$/i.test(path)) weight.set(path, weight.get(path)! + 5);
  }
  return [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)! || (a < b ? -1 : 1));
}

// What Copilot gets to see for one part. `notShown` says what did not fit, so nothing is left out silently.
export function partMaterial(root: string, map: CodeMap, part: Part, files: string[]): Material {
  const ids = new Set(part.items.map((i) => i.id));
  const facts = [
    ...map.links.filter((l) => ids.has(l.from) || ids.has(l.to))
      .map((l) => `${l.from} ${l.kind} ${l.to} (${l.status}, seen in ${l.path})`),
    ...part.items.map((i) => `${i.name} is a ${i.kind} in ${i.path}`),
  ];
  const readme = files.find((f) => f.toLowerCase() === `${part.name}/readme.md`.toLowerCase())
    ?? files.find((f) => /^readme\.md$/i.test(f));

  let code = readme ? block(root, readme, 6_000).text : "";
  let missing = 0, shortened = 0;
  for (const path of byImportance(map, part.items)) {
    const { text, cut } = block(root, path, MAX_FILE);
    if (code.length + text.length > MAX_CODE) { missing++; continue; }
    code += text;
    if (cut) shortened++;
  }
  const notShown = [
    missing && `${missing} less connected files`,
    shortened && `the end of ${shortened} long files`,
    facts.length > MAX_FACTS && `${facts.length - MAX_FACTS} facts`,
  ].filter(Boolean).join(", ");
  return { facts: facts.slice(0, MAX_FACTS).join("\n"), code, notShown };
}

// Real code for the coding standards: 3 files and 2 tests for each of the main languages
export function samples(root: string, map: CodeMap, files: string[]): string {
  const groups = new Map<string, string[]>();
  for (const path of byImportance(map, map.items.filter((i) => i.module))) {
    const language = languageOf(path);
    if (language) groups.set(language, [...(groups.get(language) ?? []), path]);
  }
  const main = [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 6);
  const picked = main.flatMap(([language, paths]) => [
    ...paths.slice(0, 3), ...files.filter((f) => languageOf(f) === language && isTest(f)).slice(0, 2)]);
  const each = Math.min(MAX_FILE, Math.floor(MAX_SAMPLES / Math.max(picked.length, 1)));
  return picked.map((p) => block(root, p, each).text).join("");
}
