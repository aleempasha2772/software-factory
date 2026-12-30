import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DIR } from "../config/config.js";
import { hash, loadManifest, writeSafely, type Result } from "../generate/write.js";
import type { CodeMap } from "../kg/types.js";
import type { Ask } from "../runtime/copilot.js";
import { partMaterial, partsOf, samples, securityMaterial } from "./material.js";
import { DOCS, docPrompt, Notes, partPrompt, type Doc } from "./prompts.js";

const MAX_NOTES = 120_000; // characters of notes per document
const AT_ONCE = 4;         // calls to Copilot at the same time

interface PartPlan { name: string; prompt: string; notShown: string; cache: string; saved?: Notes }

// Prepares one prompt for each part. `saved` is the earlier answer, when nothing in that part changed.
export function planParts(root: string, map: CodeMap, files: string[]): PartPlan[] {
  return partsOf(map).map(({ name, items }) => {
    const { facts, code, notShown } = partMaterial(root, map, { name, items }, files);
    const prompt = partPrompt(name, facts, code, notShown);
    const cache = join(root, DIR, "notes", `${name.replace(/[^\w.-]+/g, "_").slice(-60)}-${hash(name)}.json`);
    const old = existsSync(cache) ? JSON.parse(readFileSync(cache, "utf8")) : undefined;
    return { name, prompt, notShown, cache, saved: old?.input === hash(prompt) ? old.notes : undefined };
  });
}

// A statement passes only if every source is a real file that was in the prompt.
export function checkNotes(notes: Notes, prompt: string, files: Set<string>) {
  const good: Notes = { sections: [] };
  const doubtful: string[] = [];
  for (const section of notes.sections) {
    const statements = section.statements.filter((s) => {
      const ok = s.sources.length > 0 && s.sources.every((path) => files.has(path) && prompt.includes(path));
      if (!ok) doubtful.push(s.text);
      return ok;
    });
    if (statements.length) good.sections.push({ heading: section.heading, statements });
  }
  return { good, doubtful };
}

function asMarkdown(doc: Doc, notes: Notes, doubtful: string[]): string {
  const lines = [`# ${doc.title}`, "", "> Status: DRAFT. Written by Copilot, not yet checked by a person.", ...(doc.note ? [">", `> ${doc.note}`] : []), ""];
  if (!notes.sections.length) lines.push("Copilot found nothing to say about this in the files it was given.", "");
  for (const section of notes.sections) {
    lines.push(`## ${section.heading}`, "");
    for (const s of section.statements) lines.push(`- ${s.text} (${s.sources.map((x) => `\`${x}\``).join(", ")})`);
    lines.push("");
  }
  if (doubtful.length) lines.push("## Needs review", "", "No valid source was given for these:", "", ...doubtful.map((d) => `- ${d}`), "");
  return lines.join("\n");
}

// Runs a few jobs at a time. When one fails, the others in its group still finish and are saved.
async function inGroups<T>(list: T[], job: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < list.length; i += AT_ONCE) {
    const done = await Promise.allSettled(list.slice(i, i + AT_ONCE).map(job));
    const failed = done.find((d) => d.status === "rejected");
    if (failed) throw failed.reason;
  }
}

export async function draftDocs(
  root: string, app: string, files: string[], stack: string, map: CodeMap, ask: Ask,
  log: (line: string) => void = () => {},
): Promise<Record<string, Result | "up to date">> {
  const known = new Set(files);
  mkdirSync(join(root, DIR, "notes"), { recursive: true });

  // Step A: one call for each part. The answer is saved, so an unchanged part is free next time.
  const parts = planParts(root, map, files);
  await inGroups(parts.filter((p) => !p.saved), async (part) => {
    log(`Reading ${part.name}`);
    const { good, doubtful } = checkNotes(await ask(part.prompt, Notes), part.prompt, known);
    if (doubtful.length) log(`  ${part.name}: left out ${doubtful.length} statements without a valid source`);
    part.saved = good;
    writeFileSync(part.cache, JSON.stringify({ input: hash(part.prompt), notes: good }, null, 2));
  });

  const room = Math.floor(MAX_NOTES / Math.max(parts.length, 1));
  let notes = `${stack}\n`;
  for (const { name, saved } of parts) {
    let text = `\n# Part ${name}\n`, dropped = 0;
    for (const section of saved!.sections) for (const s of section.statements) {
      const line = `${section.heading}: ${s.text} [${s.sources.join(", ")}]\n`;
      if (text.length + line.length <= room) text += line; else dropped++;
    }
    if (dropped) log(`  ${name}: ${dropped} statements did not fit into the documents`);
    notes += text;
  }

  // Step B: one call for each document
  const material = { notes, samples: samples(root, map, files), security: securityMaterial(root, map, files) };
  const results: Record<string, Result | "up to date"> = {};
  await inGroups(DOCS, async (doc) => {
    const path = `${DIR}/${doc.file}`;
    const prompt = docPrompt(doc, app, material[doc.from]);
    if (loadManifest(root)[path]?.input === hash(prompt) && existsSync(join(root, path))) {
      results[path] = "up to date";
      return;
    }
    log(`Writing ${doc.file}`);
    const { good, doubtful } = checkNotes(await ask(prompt, Notes), prompt, known);
    results[path] = writeSafely(root, path, asMarkdown(doc, good, doubtful), "draft", hash(prompt));
  });
  return results;
}
