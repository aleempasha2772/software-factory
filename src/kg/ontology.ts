import type { CodeMap, Item } from "./types.js";

// Everything the map may contain, and which things may be connected by which link.
const BUSINESS = ["word", "rule", "area"];
const CODE = ["class", "interface", "record", "enum", "annotation", "endpoint", "table", "topic", "outside service", "file"];
const TYPES = ["class", "interface", "record", "enum", "annotation", "file"];

export const LINKS: Record<string, { from: string[]; to: string[]; means: string }> = {
  "uses": { from: TYPES, to: TYPES, means: "a class needs another class" },
  "refers to": { from: ["file"], to: ["file"], means: "a file imports, includes or calls another file" },
  "offers": { from: TYPES, to: ["endpoint"], means: "a class or file answers this API" },
  "calls": { from: TYPES, to: ["endpoint", "outside service"], means: "a class or file calls this API or service" },
  "stored in": { from: TYPES, to: ["table"], means: "a class is saved in this table" },
  "listens to": { from: TYPES, to: ["topic"], means: "a class receives these messages" },
  "publishes to": { from: TYPES, to: ["topic"], means: "a class sends these messages" },
  "found in": { from: ["word"], to: CODE, means: "a business word lives in this code" },
  "applies to": { from: ["rule"], to: CODE, means: "a business rule must stay true in this code" },
  "covers": { from: ["area"], to: CODE, means: "a risky area includes this code" },
  "part of": { from: ["rule"], to: ["area"], means: "a rule belongs to a risky area" },
};
export const BUSINESS_LINKS = ["found in", "applies to", "covers", "part of"];

// "Python file" and "SQL file" are both files
export const typeOf = (item: Item) => (item.id.startsWith("file:") ? "file" : item.kind);
export const isBusiness = (item: Item) => BUSINESS.includes(item.kind);

// Everything in the map that breaks the rules above. An empty list means that the map is sound.
export function checkMap(map: CodeMap): string[] {
  const items = new Map(map.items.map((i) => [i.id, i]));
  const problems = map.items.filter((i) => ![...BUSINESS, ...CODE].includes(typeOf(i))).map((i) => `${i.id}: unknown kind "${i.kind}"`);
  for (const link of map.links) {
    const [from, to, rule] = [items.get(link.from), items.get(link.to), LINKS[link.kind]];
    const name = `${link.from} ${link.kind} ${link.to}`;
    if (!rule) problems.push(`${name}: unknown link`);
    else if (!from || !to) problems.push(`${name}: one end does not exist`);
    else if (!rule.from.includes(typeOf(from)) || !rule.to.includes(typeOf(to))) problems.push(`${name}: a ${typeOf(from)} can't have this link to a ${typeOf(to)}`);
  }
  return problems;
}
