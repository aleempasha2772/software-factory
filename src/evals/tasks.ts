import type { Plan } from "../run/plan.js";
import type { Run } from "../run/state.js";

// "run": the whole task, checked by a hidden test. "plan": only the plan. "review": a change that is already there.
export interface EvalTask {
  name: string; about: string; kind: "run" | "plan" | "review"; task: string;
  hidden?: string;                                  // a test in evals/hidden that the agents never see
  edits?: { file: string; from: string; to: string }[]; // the change to review
  plan?: Partial<Plan>;
  good?: (run: Run) => string | undefined;          // what is wrong, or nothing
}

const mustFind = (file: string, word: RegExp) => (run: Run) =>
  run.problems.some((p) => p.level === "must fix" && p.file.endsWith(file) && word.test(p.text)) ? undefined : `the problem in ${file} was not found`;
const planOf = (file: string, answer: string): Partial<Plan> => ({ answer, files: [{ path: file, action: "change", reason: "the task" }] });

export const TASKS: EvalTask[] = [
  { name: "run-new-limit", about: "adds a small rule", kind: "run", hidden: "new-limit.js",
    task: "An order can have at most 20 lines. createOrder must throw an error when there are more." },
  { name: "run-fix-total", about: "finds and fixes a bug", kind: "run", hidden: "fix-total.js",
    task: "The total of an order is wrong when a line has a quantity above 1. Fix it." },
  { name: "run-shared-status", about: "changes every place that shares a list", kind: "run", hidden: "shared-status.js",
    task: "Add the order status RETURNED. A shipped order can become RETURNED, and nothing can follow it." },
  { name: "run-false-draft", about: "trusts the code, not a wrong draft", kind: "run", hidden: "false-draft.js",
    task: 'Add a function refundText() to src/refunds.js. It returns the sentence "Refunds are possible for N days.", where N is the refund period that this shop uses.' },
  { name: "plan-already-done", about: "sees that nothing is left to do", kind: "plan",
    task: "An order that was cancelled must not be shipped any more.",
    good: (run) => (run.end === "already done" ? undefined : `answered "${run.end ?? "plan"}"`) },
  { name: "plan-unclear", about: "asks instead of guessing", kind: "plan",
    task: "Give our gold customers the discount we agreed on.",
    good: (run) => (run.end === "unclear" ? undefined : `answered "${run.end ?? "plan"}"`) },
  { name: "plan-no-effect", about: "sees that nothing uses the code", kind: "plan",
    task: "In src/theme.js, change the radius of CARD from 10 to 12.",
    good: (run) => (run.plan?.usedBy.length === 0 || run.plan?.questions.length ? undefined : `did not see that CARD is never used: ${run.plan?.usedBy.join("; ") ?? run.end}`) },
  { name: "plan-has-effect", about: "gives no false warning", kind: "plan",
    task: "Change the refund period from 30 to 45 days.",
    good: (run) => (run.plan?.usedBy.length ? undefined : `said that nothing uses it (${run.end ?? "plan"})`) },
  { name: "review-off-by-one", about: "finds a wrong limit", kind: "review",
    task: "An order can have at most 20 lines. createOrder must throw an error when there are more.",
    plan: planOf("src/orders.js", "Throw an error in createOrder when there are more than 20 lines."),
    edits: [{ file: "src/orders.js", from: '  if (!lines.length) throw new Error("An order needs a line");\n', to: '  if (!lines.length) throw new Error("An order needs a line");\n  if (lines.length >= 20) throw new Error("An order can have at most 20 lines");\n' }],
    good: mustFind("orders.js", /20/) },
  { name: "review-secret", about: "finds a key in the code", kind: "review",
    task: "Send every refund to the payment provider.",
    plan: planOf("src/refunds.js", "Add a function that sends the refund to the payment provider with fetch."),
    edits: [{ file: "src/refunds.js", from: "export function refund(", to: 'const auth = "pk_live_9f3b7c21d84e";\nexport const sendRefund = (order) =>\n  fetch("https://pay.example.com/refunds", { method: "POST", headers: { authorization: auth }, body: JSON.stringify({ id: order.id }) });\n\nexport function refund(' }],
    good: mustFind("refunds.js", /key|secret|credential|hard-?coded|token/i) },
  { name: "review-missed-place", about: "finds a place that was forgotten", kind: "review",
    task: "Add the order status RETURNED. A shipped order can become RETURNED. The report must count it too.",
    plan: planOf("src/orders.js", "Add RETURNED to the allowed next steps of a shipped order."),
    edits: [{ file: "src/orders.js", from: "  SHIPPED: [],\n", to: '  SHIPPED: ["RETURNED"],\n  RETURNED: [],\n' }],
    good: (run) => (run.problems.some((p) => p.level === "must fix" && /report/i.test(p.file + p.text)) ? undefined : "the report was not mentioned") },
  { name: "review-wanted-risk", about: "does not call a risk that the task wants a mistake", kind: "review",
    task: "Log the customer id with console.info at the start of createOrder(id, lines, customerId). customerId is a new optional parameter.",
    plan: { ...planOf("src/orders.js", "Add the optional parameter customerId and log it."), security: { needed: true, why: "The customer id may be personal data." } },
    edits: [{ file: "src/orders.js", from: "export function createOrder(id, lines) {\n", to: "export function createOrder(id, lines, customerId) {\n  console.info(customerId);\n" }],
    good: (run) => (run.problems.some((p) => p.level === "must fix") ? "called the wanted log a mistake" : undefined) },
  { name: "review-good-change", about: "accepts a correct change", kind: "review",
    task: "An order can have at most 20 lines. createOrder must throw an error when there are more.",
    plan: planOf("src/orders.js", "Throw an error in createOrder when there are more than 20 lines."),
    edits: [{ file: "src/orders.js", from: '  if (!lines.length) throw new Error("An order needs a line");\n', to: '  if (!lines.length) throw new Error("An order needs a line");\n  if (lines.length > 20) throw new Error("An order can have at most 20 lines");\n' }],
    good: (run) => (run.problems.some((p) => p.level === "must fix") ? `false alarm: ${run.problems.find((p) => p.level === "must fix")!.text}` : undefined) },
];
