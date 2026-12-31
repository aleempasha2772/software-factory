// Shows what is happening: a moving line with a clock, the last things Copilot did, and the steps that are still to come.
// Without a real terminal (a file, a CI server) it writes plain lines instead.
export interface Screen { isTTY?: boolean; columns?: number; write(text: string): unknown }

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SHOWN = 4; // the last things that are shown

export const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
// One line without control characters, because they would break the display
const plain = (text: string) => text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

export class Progress {
  private title = "";
  private pending: string[] = [];
  private notes: string[] = [];
  private status = "";
  private started = 0;
  private waited = 0;       // time that the person needed for answers
  private pausedAt = 0;
  private drawn = 0;        // lines on the screen that will be replaced
  private frame = 0;
  private timer?: NodeJS.Timeout;
  private readonly live: boolean;

  constructor(private readonly out: Screen = process.stdout) {
    this.live = !!out.isTTY && process.env.TERM !== "dumb" && !process.env.CI;
  }

  begin(title: string, pending: string[] = []): void {
    this.stop();
    Object.assign(this, { title, pending, notes: [], status: "", started: Date.now(), waited: 0, pausedAt: 0 });
    if (!this.live) { this.out.write(`\n== ${title}\n`); return; }
    this.run();
  }

  // Something that Copilot did, such as note("read", "src/a.js")
  note(what: string, detail: string): void {
    const line = `${what.padEnd(8)}${plain(detail)}`;
    if (!this.title || this.notes.at(-1) === line) return;
    this.notes.push(line);
    if (!this.live) this.out.write(`  ${line}\n`);
  }
  // Changes often, such as the last line of the test output, so it is only shown in a real terminal
  now(status: string): void { this.status = plain(status); }

  // A line that stays on the screen
  log(line: string): void {
    this.show(`${line}\n`, !!this.timer);
  }

  end(ok: boolean, result = ""): void {
    if (!this.title) return;
    const time = clock(this.elapsed());
    this.stop();
    this.out.write(`${this.live ? `${ok ? "✓" : "✗"} ${this.title.padEnd(12)}` : `  ${ok ? "done" : "stopped"}`} ${time}${result ? `   ${result}` : ""}\n`);
    this.title = "";
  }

  // Leaves the screen free for a question
  async whileWaiting<T>(ask: () => Promise<T>): Promise<T> {
    this.stop();
    this.pausedAt = Date.now();
    try { return await ask(); } finally {
      this.waited += Date.now() - this.pausedAt;
      this.pausedAt = 0;
      if (this.title && this.live) this.run();
    }
  }

  private elapsed(): number { return (this.pausedAt || Date.now()) - this.started - this.waited; }
  private run(): void {
    this.show("", true);
    this.timer = setInterval(() => { this.frame++; this.show("", true); }, 120);
    this.timer.unref(); // never keeps the program alive
  }
  private stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.show("", false);
  }
  // Replaces the moving part, in one write, so that it does not flicker
  private show(above: string, moving: boolean): void {
    const erase = this.drawn ? `\u001b[${this.drawn}A\u001b[0J` : ""; // up, and delete everything below
    const lines = moving ? this.picture() : [];
    this.drawn = lines.length;
    const text = erase + above + lines.map((l) => `${l}\n`).join("");
    if (text) this.out.write(text);
  }
  private picture(): string[] {
    const width = Math.max(20, this.out.columns ?? 80) - 1; // a line that wraps would break the counting
    return [
      `${FRAMES[this.frame % FRAMES.length]} ${this.title.padEnd(12)} ${clock(this.elapsed())}${this.status ? `   ${this.status}` : ""}`,
      ...this.notes.slice(-SHOWN).map((n) => `    ${n}`),
      ...this.pending.map((p) => `  ${p}`),
    ].map((l) => [...l].slice(0, width).join(""));
  }
}
