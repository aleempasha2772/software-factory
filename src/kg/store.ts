import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DIR } from "../config/config.js";
import type { CodeMap } from "./types.js";

const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r) + "\n").join("");

export function saveMap(root: string, map: CodeMap): void {
  const dir = join(root, DIR, "map");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "items.jsonl"), jsonl(map.items));
  writeFileSync(join(dir, "links.jsonl"), jsonl(map.links));
  writeFileSync(join(dir, "unclear.txt"), map.unclear.map((u) => u + "\n").join(""));
}

export function loadMap(root: string): CodeMap {
  const text = (name: string) => readFileSync(join(root, DIR, "map", name), "utf8").split("\n").filter(Boolean);
  return {
    items: text("items.jsonl").map((l) => JSON.parse(l)),
    links: text("links.jsonl").map((l) => JSON.parse(l)),
    unclear: text("unclear.txt"),
  };
}
