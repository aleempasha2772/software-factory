import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { git, isPrivate } from "../scan/files.js";

// The plan has a fixed format, so that code can check the change against it.
export const Plan = z.object({
  status: z.enum(["plan", "already done", "unclear"]),
  answer: z.string(), // the proof when it is done, the questions when it is unclear, otherwise the approach
  files: z.array(z.object({ path: z.string(), action: z.enum(["change", "create"]), reason: z.string() })),
  tests: z.array(z.string()),
  risks: z.array(z.string()),
  security: z.object({ needed: z.boolean(), why: z.string() }),
  outOfScope: z.array(z.string()),
  usedBy: z.array(z.string()), // who uses what changes; empty means that nobody will see a difference
  questions: z.array(z.string()), // decisions that only the person can make; evsf asks them before the approval
});
export type Plan = z.infer<typeof Plan>;

const OFF_LIMITS = /^(\.git|\.github\/(agents|skills|instructions|workflows)|\.software-factory)(\/|$)/i;

// The path inside the project, or undefined when it leads outside, also through a symbolic link
export function insidePath(root: string, path: string): string | undefined {
  const top = realpathSync(root);
  let existing = resolve(top, path);
  const rest: string[] = [];
  while (!existsSync(existing) && dirname(existing) !== existing) {
    if (lstatSync(existing, { throwIfNoEntry: false })) return undefined; // a link that leads nowhere
    rest.unshift(existing.slice(dirname(existing).length).replace(/^[\\/]/, ""));
    existing = dirname(existing);
  }
  const real = relative(top, join(realpathSync(existing), ...rest));
  return real === ".." || real.startsWith(`..${sep}`) || resolve(top, real) !== join(top, real) ? undefined : real.split(sep).join("/");
}

function isIgnored(root: string, path: string): boolean {
  try { git(root, "check-ignore", "-q", "--", path); return true; } catch { return false; }
}

// What is wrong with the plan, before a person has to read it
export function planProblems(root: string, plan: Plan): string[] {
  if (plan.status !== "plan") return [];
  if (!plan.files.length) return ["The plan names no files."];
  return plan.files.flatMap(({ path, action }) => {
    if (path !== posix.normalize(path) || insidePath(root, path) !== path) return [`${path}: write the path from the top folder of the project`];
    if (OFF_LIMITS.test(path)) return [`${path}: this folder can't be changed in a run`];
    if (isPrivate(path)) return [`${path}: this looks like a file with secrets, a person must change it`];
    const file = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (action === "change" && !file?.isFile()) return [`${path}: does not exist, so it can't be changed`];
    if (action === "create" && file) return [`${path}: exists already, so it can't be created`];
    if (action === "create" && isIgnored(root, path)) return [`${path}: Git ignores this file, so the change could not be checked`];
    return [];
  });
}

const list = (title: string, lines: string[]) => (lines.length ? [`${title}:`, ...lines.map((l) => `  - ${l}`)] : []);
export const planAsText = (plan: Plan): string => [
  `Approach: ${plan.answer}`,
  ...list("Files", plan.files.map((f) => `${f.action} ${f.path}: ${f.reason}`)),
  ...list("Tests", plan.tests),
  ...list("Risks", plan.risks),
  `Security check: ${plan.security.needed ? "needed" : "not needed"}. ${plan.security.why}`,
  ...list("Out of scope", plan.outOfScope),
].join("\n");
