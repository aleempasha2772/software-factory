import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

export const DIR = ".software-factory";
export interface Config { app: string; model?: string; exclude: string[]; test?: string[] }

export function loadConfig(root: string): Config {
  const file = join(root, DIR, "config.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const app = basename(root).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32).replace(/^-|-$/g, "") || "app";
  return { app, exclude: [] };
}

export function saveConfig(root: string, config: Config): void {
  mkdirSync(join(root, DIR), { recursive: true });
  writeFileSync(join(root, DIR, ".gitignore"), "*\n"); // hides this folder from Git, itself included
  writeFileSync(join(root, DIR, "config.json"), JSON.stringify(config, null, 2) + "\n");
}
