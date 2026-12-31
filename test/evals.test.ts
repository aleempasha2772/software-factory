import { expect, test } from "vitest";
import { compare, runEval } from "../src/evals/run.js";
import { TASKS } from "../src/evals/tasks.js";
import type { Worker } from "../src/runtime/copilot.js";

const quiet: Worker = async (_prompt, schema) => schema.parse({ summary: "", problems: [] });
test("every review task fits the sample, and a reviewer that says nothing fails every task with a real problem", async () => {
  const reviews = TASKS.filter((t) => t.kind === "review");
  const results = await Promise.all(reviews.map((t) => runEval(t, () => quiet)));
  expect(reviews.map((t, i) => [t.name, results[i].passed])).toEqual(reviews.map((t) => [t.name, ["review-good-change", "review-wanted-risk"].includes(t.name)]));
  expect(results.every((r) => !r.detail.includes("does not fit"))).toBe(true);
});
test("two results are compared", () => {
  const r = (passed: boolean) => ({ passed, detail: "", seconds: 1 });
  expect(compare({ a: r(true), b: r(false), c: r(true) }, { a: r(false), b: r(true), c: r(true), d: r(false) })).toEqual({ better: ["b"], worse: ["a"] });
});
