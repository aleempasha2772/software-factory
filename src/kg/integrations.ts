import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DIR } from "../config/config.js";
import type { CodeMap, Item } from "./types.js";

const DATABASES = /^(PostgreSQL|MySQL|Oracle|MongoDB|Redis|Elasticsearch)$/;
const list = (rows: string[]) => (rows.length ? rows : ["None found."]);
const table = (head: string[], rows: string[][]) =>
  rows.length ? [`| ${head.join(" | ")} |`, `|${"---|".repeat(head.length)}`, ...rows.map((r) => `| ${r.join(" | ")} |`)] : ["None found."];
const joined = (names: Set<string> | undefined) => (names?.size ? [...names].sort().join(", ") : "-");

// Everything that goes in and out of the project. Made only from the map, so no AI is involved.
export function integrationsAsMarkdown(map: CodeMap, stack: string[]): string {
  const byId = new Map(map.items.map((i) => [i.id, i]));
  const modules = [...new Set(map.items.map((i) => i.module).filter(Boolean))].sort();
  const dependsOn = new Map<string, Set<string>>(), usedBy = new Map<string, Set<string>>();
  const connect = (from: string, to: string) => {
    if (!from || !to || from === to) return;
    dependsOn.set(from, (dependsOn.get(from) ?? new Set()).add(to));
    usedBy.set(to, (usedBy.get(to) ?? new Set()).add(from));
  };
  const linksOf = (kind: string) => map.links.filter((l) => l.kind === kind)
    .map((l) => ({ ...l, source: byId.get(l.from), target: byId.get(l.to) }))
    .filter((l): l is typeof l & { source: Item; target: Item } => !!l.source && !!l.target);

  const calls = linksOf("calls"), sends = linksOf("publishes to"), listens = linksOf("listens to");
  for (const l of [...calls, ...linksOf("uses"), ...linksOf("refers to")]) connect(l.source.module, l.target.module || l.target.name);
  for (const s of sends) for (const r of listens) if (s.to === r.to) connect(r.source.module, s.source.module);

  const uncertain = new Set(map.links.filter((l) => l.kind === "offers" && l.status === "guess").map((l) => l.to));
  const check = (guess: boolean) => (guess ? "check in the code" : "sure");
  const lines = ["# Integrations", "",
    "> Made by `evsf scan` from the code map. Don't edit it, because the next scan replaces it.",
    `> Write what the code can't show in \`${DIR}/team-notes.md\`.`, "",
    "## Services in this project", "",
    ...table(["Service or module", "APIs", "Depends on (upstream)", "Used by (downstream)"], modules.map((m) => [
      m, String(map.items.filter((i) => i.module === m && i.kind === "endpoint").length), joined(dependsOn.get(m)), joined(usedBy.get(m))])), "",
    "## Inbound: what others can call or send", ""];
  for (const m of modules) {
    const apis = map.items.filter((i) => i.module === m && i.kind === "endpoint");
    const topics = listens.filter((l) => l.source.module === m);
    if (!apis.length && !topics.length) continue;
    lines.push(`### ${m}`, "", ...apis.map((a) => `- \`${a.name}\` (\`${a.path}:${a.line}\`)${uncertain.has(a.id) ? ", check the full path in the code" : ""}`),
      ...topics.map((t) => `- Listens to topic \`${t.target.name}\` (\`${t.path}\`)`), "");
  }
  if (lines.at(-2)?.startsWith("## Inbound")) lines.push("None found.", "");
  lines.push("## Outbound: what this project calls or sends", "",
    ...table(["From", "To", "Where", "How sure"], [
      ...calls.map((l) => [l.source.module, l.target.module ? `${l.target.module}: \`${l.target.name}\`` : `${l.target.name} (outside this project)`, `\`${l.path}:${l.line}\``, check(l.status === "guess")]),
      ...sends.map((l) => [l.source.module, `topic \`${l.target.name}\``, `\`${l.path}:${l.line}\``, "sure"])]), "",
    "## Data", "",
    ...list([...stack.filter((s) => DATABASES.test(s)).map((s) => `- Uses ${s}`),
      ...linksOf("stored in").map((l) => `- Table \`${l.target.name}\`, from \`${l.source.name}\` in ${l.source.module}`)]), "",
    "## What this list can't show", "",
    "- Systems outside this project that call it. Nothing in this code names them.",
    "- Addresses that come from settings, and calls in languages other than Java, JavaScript, TypeScript and Python.");
  if (map.unclear.length) lines.push(`- ${map.unclear.length} places that the scan could not follow: see \`${DIR}/map/unclear.txt\`.`);
  return lines.join("\n") + "\n";
}

const TEAM_NOTES = `# Team notes

> Written by the team. evsf creates this file once and never changes it.
> Agents read it. Write one short line for each point, and delete what is no longer true.

## Systems that call us

- (example) The mobile app calls GET /orders

## Systems we call that the scan did not find

## Past decisions

- (example) 2026-01-15: we kept the old login page, because one customer still needs it

## Our own security rules

## Things that often go wrong
`;

export function saveIntegrations(root: string, map: CodeMap, stack: string[]): void {
  mkdirSync(join(root, DIR), { recursive: true });
  writeFileSync(join(root, DIR, "integrations.md"), integrationsAsMarkdown(map, stack));
  const notes = join(root, DIR, "team-notes.md");
  if (!existsSync(notes)) writeFileSync(notes, TEAM_NOTES);
}
