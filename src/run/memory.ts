import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { slugOf } from "../generate/areas.js";
import { MEMORY } from "../generate/shared.js";
import { hideSecrets } from "../scan/files.js";

export const Memory = z.object({
  title: z.string(), done: z.string(), why: z.string(),
  learned: z.array(z.string()), open: z.array(z.string()),
  helps: z.string(), // when this entry helps somebody
  wrong: z.array(z.string()), // earlier entries that are no longer true
});
export type Memory = z.infer<typeof Memory>;

const line = (text: string) => hideSecrets(text.replace(/\s+/g, " ").trim());

// Code writes the entry, so a finished task is always saved. Returns the path.
export function saveMemory(root: string, entry: Memory, task: string, today = new Date()): string {
  const dir = join(root, MEMORY);
  mkdirSync(dir, { recursive: true });
  const base = slugOf(entry.title) || "task";
  let name = base;
  for (let n = 2; name === "index" || existsSync(join(dir, `${name}.md`)); n++) name = `${base}-${n}`;
  const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  writeFileSync(join(dir, `${name}.md`), [
    `# ${line(entry.title)}`, `- Date: ${day}`, `- Task: ${line(task)}`, `- Done: ${line(entry.done)}`, `- Why: ${line(entry.why)}`,
    `- Learned: ${entry.learned.map(line).join(" ") || "nothing new"}`, `- Open: ${entry.open.map(line).join(" ") || "nothing"}`, ""].join("\n"));
  const index = join(dir, "index.md");
  const old = existsSync(index) ? readFileSync(index, "utf8") : "# Memory\n\n";
  appendFileSync(index, `${old && !old.endsWith("\n") ? "\n" : ""}- [${line(entry.title).replace(/[[\]]/g, "")}](${name}.md): ${line(entry.helps)}\n`);
  return `${MEMORY}/${name}.md`;
}
