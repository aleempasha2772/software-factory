import { posix } from "node:path";
import { globsOf } from "../scan/languages.js";

export interface Point { text: string; sources: string[] }
export interface Section { title: string; slug: string; points: Point[] }

export const slugOf = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24).replace(/-$/, "");

// Reads "## Title" and "- text (`file`, `file`)" from a document that Copilot wrote and a person may have changed.
export function sectionsOf(markdown: string): Section[] {
  const sections: Section[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const title = line.match(/^##\s+(.+)/)?.[1].trim();
    if (title) { sections.push({ title, slug: slugOf(title), points: [] }); continue; }
    const point = line.match(/^\s*[-*]\s+(.+)/)?.[1];
    if (!point || !sections.length) continue;
    const proof = point.match(/\s*\(((?:`[^`]+`(?:,\s*)?)+)\)\s*$/);
    sections.at(-1)!.points.push({
      text: proof ? point.slice(0, proof.index) : point,
      sources: proof ? [...proof[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]) : [],
    });
  }
  return sections.filter((s) => s.slug && s.points.length && s.title !== "Needs review");
}

// The files that an area is about: the same kind of file, in the folders of its sources
export const globsOfArea = (area: Section): string[] =>
  [...new Set(area.points.flatMap((p) => p.sources).map((path) => {
    const folder = posix.dirname(path);
    return `${folder === "." ? "" : `${folder}/`}*${posix.extname(path) || posix.basename(path)}`;
  }))].sort();

export const globsOfLanguage = (section: Section): string[] => globsOf(section.title);
