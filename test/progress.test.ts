import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clock, Progress } from "../src/progress.js";
import { describeCall } from "../src/runtime/copilot.js";
import { runTests } from "../src/run/tests.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Plays a terminal: understands "go up" and "delete everything below"
function terminal(columns = 60) {
  const lines = [""];
  return { isTTY: true, columns, lines, text: () => lines.join("\n").trimEnd(), write(text: string) {
    for (const part of text.split(/(\u001b\[\d+A|\u001b\[0J|\n)/)) {
      const up = part.match(/^\u001b\[(\d+)A$/);
      if (up) lines.splice(lines.length - 1 - Number(up[1]), Infinity, "");
      else if (part === "\n") lines.push("");
      else if (part !== "\u001b[0J") lines[lines.length - 1] += part;
    }
  } };
}
beforeEach(() => { vi.useFakeTimers(); vi.stubEnv("CI", ""); vi.stubEnv("TERM", "xterm"); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

test("the clock moves, the last actions are shown, and a finished step is one line", () => {
  const screen = terminal(), p = new Progress(screen);
  p.begin("plan", ["approve", "implement"]);
  for (const n of [1, 2, 3, 4, 5]) p.note("read", `src/${n}.js`);
  vi.advanceTimersByTime(65_000);
  expect(screen.text()).toMatch(/^\S plan +1:0[45]\n    read    src\/2\.js[\s\S]*src\/5\.js\n  approve\n  implement$/);
  p.log("a line that stays");
  p.end(true, "2 files to change");
  expect(screen.text()).toMatch(/^a line that stays\n✓ plan +1:05   2 files to change$/);
});
test("a question has the screen for itself, and the clock waits", async () => {
  const screen = terminal(), p = new Progress(screen);
  p.begin("approve", ["implement"]);
  await p.whileWaiting(async () => { expect(screen.text()).toBe(""); vi.advanceTimersByTime(60_000); expect(screen.text()).toBe(""); });
  p.end(true, "you said yes");
  expect(screen.text()).toMatch(/^✓ approve +0:00   you said yes$/);
});
test("long and strange lines can't break the display", () => {
  const screen = terminal(30), p = new Progress(screen);
  p.begin("tests");
  p.now(`\u001b[31mred\u001b[0m\r\nnext ${"x".repeat(200)}`);
  vi.advanceTimersByTime(1_000);
  expect(screen.lines.every((l) => l.length < 30)).toBe(true);
  p.end(false);
  expect(screen.text()).toMatch(/^✗ tests +0:01$/);
});
test("a file gets plain lines", () => {
  let text = "";
  const p = new Progress({ write: (t) => { text += t; } });
  p.begin("plan", ["approve"]); p.note("read", "a.js"); p.note("read", "a.js"); p.now("x"); vi.advanceTimersByTime(5_000); p.end(true, "ok");
  expect(text).toBe("\n== plan\n  read    a.js\n  done 0:05   ok\n");
  expect(clock(600_000)).toBe("10:00");
});
test("the actions of Copilot get simple names", () => {
  const root = mkdtempSync(join(tmpdir(), "evsf-"));
  expect(describeCall(root, "view", { path: join(root, "src/a.js") })).toEqual(["read", "src/a.js"]);
  expect(describeCall(root, "search_text", { pattern: "total" })).toEqual(["search", "total"]);
  expect(describeCall(root, "apply_patch", "x")).toBeUndefined();
});
test("the last line of the tests is shown while they run", async () => {
  vi.useRealTimers();
  const root = mkdtempSync(join(tmpdir(), "evsf-")), seen: string[] = [];
  writeFileSync(join(root, "slow.mjs"), 'console.log("first"); setTimeout(() => { console.log("last"); process.exitCode = 3; }, 2500);');
  const result = await runTests(root, ["node slow.mjs", "node never.mjs"], join(root, "out.txt"), (l) => seen.push(l));
  expect(new Set(seen.filter(Boolean))).toEqual(new Set(["first"]));
  expect(result).toEqual({ passed: false, output: "node slow.mjs: ended with code 3\nfirst\nlast\n" });
});
