import { BUSINESS_LINKS, isBusiness } from "./ontology.js";
import type { CodeMap, Item, Link, Status } from "./types.js";

// Who uses this class or file, directly or through the endpoints it offers?
export function whoUses(map: CodeMap, name: string): Link[] {
  const targets = new Set(map.items.filter((i) => i.name === name || i.id === name || (i.id.startsWith("file:") && i.name.replace(/\.\w+$/, "") === name)).map((i) => i.id));
  for (const l of map.links) if (l.kind === "offers" && targets.has(l.from)) targets.add(l.to);
  return map.links.filter((l) => targets.has(l.to) && l.kind !== "offers" && !BUSINESS_LINKS.includes(l.kind));
}

export interface AppliedRule { text: string; area: string; status: Status; items: string[] }

// The rules that must stay true in these items. A rule counts as confirmed only when both the rule and its link are.
export function rulesOn(map: CodeMap, ids: Set<string>): AppliedRule[] {
  const byId = new Map(map.items.map((i) => [i.id, i]));
  return map.items.filter((i) => i.kind === "rule").flatMap((rule) => {
    const links = map.links.filter((l) => l.from === rule.id && l.kind === "applies to" && ids.has(l.to));
    if (!links.length) return [];
    const area = map.links.find((l) => l.from === rule.id && l.kind === "part of")?.to;
    return [{
      text: rule.name, area: (area && byId.get(area)?.name) ?? "", items: links.map((l) => l.to),
      status: rule.status === "confirmed" && links.some((l) => l.status === "confirmed") ? "confirmed" as const : "guess" as const,
    }];
  });
}
export const rulesForFiles = (map: CodeMap, paths: string[]) =>
  rulesOn(map, new Set(map.items.filter((i) => !isBusiness(i) && paths.includes(i.path)).map((i) => i.id)));

const plain = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

// The business words and areas that a task talks about, with the code they live in
export function namedIn(map: CodeMap, task: string): { item: Item; links: Link[] }[] {
  const text = plain(task);
  return map.items.filter((i) => i.kind === "word" || i.kind === "area").filter((i) => {
    const name = plain(i.name).trimEnd();
    const one = name.replace(/s$/, "");
    return one.trim().length > 2 && [one, `${one}s`, `${one}es`].some((n) => text.includes(`${n} `));
  }).map((item) => ({ item, links: map.links.filter((l) => l.from === item.id && l.kind !== "part of") }));
}

// Finds things by their name: first the same name, otherwise names that contain it
export function findItems(map: CodeMap, name: string): Item[] {
  const wanted = name.toLowerCase();
  const same = map.items.filter((i) => i.id.toLowerCase() === wanted || i.name.toLowerCase() === wanted);
  return same.length ? same : map.items.filter((i) => i.name.toLowerCase().includes(wanted));
}

// Everything the map knows about one thing, as lines to show
export function about(map: CodeMap, item: Item): string[] {
  const byId = new Map(map.items.map((i) => [i.id, i]));
  const place = (id: string) => { const i = byId.get(id); return i ? `${i.kind} ${i.name}  ${i.path}:${i.line}` : id; };
  const lines = [`${item.kind}: ${item.name}${item.status ? `  [${item.status}]` : ""}`];
  if (item.text) lines.push(`  ${item.text}`);
  const ids = new Set([item.id]);
  if (isBusiness(item)) {
    for (const l of map.links.filter((x) => x.from === item.id && x.kind !== "part of")) {
      ids.add(l.to);
      lines.push(`  ${l.kind}: ${place(l.to)}  [${l.status}]${l.why ? `  ${l.why}` : ""}`);
    }
  } else {
    lines.push(`  in: ${item.path}:${item.line}`);
    for (const l of map.links.filter((x) => x.kind === "offers" && x.from === item.id)) ids.add(l.to);
    for (const l of map.links.filter((x) => x.to === item.id && (x.kind === "found in" || x.kind === "covers"))) {
      lines.push(`  ${byId.get(l.from)?.kind}: ${byId.get(l.from)?.name}  [${l.status}]`);
    }
    for (const l of whoUses(map, item.id)) lines.push(`  ${l.kind === "calls" ? "called by" : "used by"}: ${place(l.from)}  [${l.status}]`);
  }
  const rules = item.kind === "area"
    ? map.links.filter((l) => l.to === item.id && l.kind === "part of").map((l) => ({ text: byId.get(l.from)!.name, status: l.status }))
    : item.kind === "rule" ? [] : rulesOn(map, ids);
  for (const r of rules) lines.push(`  rule: ${r.text}  [${r.status}]`);
  return lines;
}
