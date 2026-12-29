import type { CodeMap, Link } from "./types.js";

// Who uses this class, directly or through the endpoints it offers?
export function whoUses(map: CodeMap, name: string): Link[] {
  const targets = new Set(map.items.filter((i) => i.name === name || i.id === name).map((i) => i.id));
  for (const l of map.links) if (l.kind === "offers" && targets.has(l.from)) targets.add(l.to);
  return map.links.filter((l) => targets.has(l.to) && l.kind !== "offers");
}
