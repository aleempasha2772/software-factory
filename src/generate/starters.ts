import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DIR } from "../config/config.js";
import { MEMORY } from "./shared.js";

const STARTERS: Record<string, string> = {
  [`${DIR}/team-notes.md`]: `# Team notes

> Written by the team. evsf creates this file once and never changes it.
> Agents read it. Write one short line for each point, and delete what is no longer true.

## Systems that call us

- (example) The mobile app calls GET /orders

## Systems we call that the scan did not find

## Past decisions

- (example) 2026-01-15: we kept the old login page, because one customer still needs it

## Our own security rules

## Things that often go wrong
`,
  [`${MEMORY}/index.md`]: `# Memory

> Agents add one line here for each finished task, correction or lesson. evsf creates this file once and never changes it.
> You can edit or delete anything here. Never put passwords or personal data in it.

`,
};

// Files that belong to the team and the agents: created once, and never touched again.
export function saveStarters(root: string): void {
  for (const [path, text] of Object.entries(STARTERS)) {
    const file = join(root, path);
    if (existsSync(file)) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}
