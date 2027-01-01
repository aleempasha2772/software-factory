import { join } from "node:path";
import { CopilotClient, defineTool, RuntimeConnection } from "@microsoft/copilot-sdk";
import { z } from "zod";
import { insidePath } from "../run/plan.js";
import { isPrivate } from "../scan/files.js";
import { searchFiles } from "../scan/search.js";

// Starts Copilot, checks the sign-in, runs the work, and always stops Copilot again.
export async function withCopilot<T>(work: (client: CopilotClient) => Promise<T>): Promise<T> {
  const client = new CopilotClient({
    mode: "coding-agent",
    runtime: RuntimeConnection.forSpawnedStdio(),
    github: { useLoggedInUser: true },
  });
  try {
    await client.start();
    const auth = await client.getAuthStatus();
    if (!auth.isAuthenticated) {
      throw new Error("Copilot is not signed in. Run `copilot`, type /login, then try again.");
    }
    return await work(client);
  } finally {
    await client.stop();
  }
}

export async function allowedModels(client: CopilotClient) {
  const models = await client.listModels();
  return models.filter((m) => m.policy?.state !== "disabled");
}

// Every session gets NO tools and skips the project's own instruction files (such as AGENTS.md):
// Copilot works only from the text we send, and can't touch any file.
async function openSession(client: CopilotClient, model: string) {
  return client.createSession({
    model,
    tools: { availableTools: [] },
    instructions: { skipCustomInstructions: true },
    permissions: { onRequest: () => ({ kind: "reject", feedback: "Setup allows no tools." }) },
  });
}

// Not every model can answer in a fixed format, and the setup depends on it. So test exactly that.
export async function testModel(client: CopilotClient, model: string): Promise<void> {
  const session = await openSession(client, model);
  try {
    await session.sendAndWait("Set ok to true.", z.object({ ok: z.boolean() }), 60_000);
  } catch (error) {
    throw new Error(`${model} can't be used for the setup. Choose another one. (${String(error)})`);
  } finally {
    await session.disconnect();
  }
}

export type Ask = <T>(prompt: string, schema: z.ZodType<T>) => Promise<T>;

// Sends one prompt and returns the answer in the given format. Tries up to 3 times.
export function makeAsk(client: CopilotClient, model: string): Ask {
  return async (prompt, schema) => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const session = await openSession(client, model);
      try {
        return await session.sendAndWait(prompt, schema, 180_000);
      } catch (error) {
        lastError = error;
      } finally {
        await session.disconnect();
      }
    }
    throw new Error(`Copilot failed 3 times: ${String(lastError)}`);
  };
}

// Does one step of a run. Without `access`, it can read the project. With a list of files, it can change only those. With "nothing", it only answers.
export type Worker = <T>(prompt: string, schema: z.ZodType<T>, access?: string[] | "nothing") => Promise<T>;

const SEARCH = "search_text";
const READ_TOOLS = ["skill", "view", "glob", SEARCH]; // no shell and no web. Not rg and grep: they also look in files with secrets
const EDIT_TOOLS = ["apply_patch", "edit", "create"];
const STEP_LIMIT = 10 * 60_000;
const MAX_TURNS = 60; // Copilot can go round in circles, and every turn costs

// Decides about every single file access of Copilot. Exported for the tests.
export function gate(root: string, mayChange: string[], log: (line: string) => void, note: Note = () => {}) {
  return (request: { kind: string; path?: string; fileName?: string; fileEdits?: { path?: string }[] }) => {
    const refuse = (feedback: string) => ({ kind: "reject" as const, feedback });
    if (request.kind === "read") {
      const path = insidePath(root, request.path ?? "..");
      if (path === undefined) return refuse("Only files of this project can be read.");
      return isPrivate(path) ? refuse("This file may hold secrets.") : { kind: "approve-once" as const };
    }
    if (request.kind === "write") {
      const names = [request.fileName ?? "..", ...(request.fileEdits ?? []).flatMap((f) => (f.path ? [f.path] : []))];
      const paths = names.map((name) => insidePath(root, name));
      if (paths.every((p) => p !== undefined && mayChange.includes(p))) { note("change", paths[0]!); return { kind: "approve-once" as const }; }
      log(`  refused to change ${names[0]}`);
      return refuse(mayChange.length ? "This file is not in the approved plan. Name it in otherFiles." : "Nothing can be changed in this step.");
    }
    return refuse("This is not allowed in a run.");
  };
}

export function asksForSecrets(args: unknown): boolean {
  if (!args || typeof args !== "object") return false;
  return Object.entries(args).filter(([name]) => /glob|path|file|include/i.test(name))
    .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
    .some((value) => typeof value === "string" && isPrivate(value.replace(/[*{}]/g, "")));
}

// The only text search in a run. Exported for the tests.
export const searchTool = (root: string) => defineTool(SEARCH, {
  description: "Searches the text of the project's files, line by line, with a regular expression. Gives file:line: text. Files that may hold secrets, files that Git ignores and build folders are skipped.",
  parameters: z.object({
    pattern: z.string().describe("JavaScript regular expression"),
    path: z.string().optional().describe("Only this folder or file, for example src. For .software-factory and .github, name the folder here"),
    glob: z.string().optional().describe("Only files with this name, for example *.ts"),
    ignoreCase: z.boolean().optional(),
  }),
  skipPermission: true, // it only reads, and checks the path itself
  defer: "never",
  handler: ({ path, ...search }) => {
    const inside = insidePath(root, path ?? ".");
    if (inside === undefined) return "Only files of this project can be searched.";
    return searchFiles(root, { ...search, path: inside });
  },
});

export type Note = (what: string, detail: string) => void;

// "read src/a.js" for a tool call of Copilot, or nothing when it is not interesting
export function describeCall(root: string, tool: string, args: unknown): [string, string] | undefined {
  const value = (name: string) => { const v = (args as Record<string, unknown> | undefined)?.[name]; return typeof v === "string" ? v : ""; };
  if (tool === "view") return ["read", insidePath(root, value("path") || "..") || value("path")];
  if ([SEARCH, "glob"].includes(tool)) return ["search", value("pattern")];
  if (tool === "skill") return ["skill", value("skill")];
  return undefined;
}

export function makeWorker(client: CopilotClient, model: string, root: string, log: (line: string) => void, note: Note = () => {}): Worker {
  return async (prompt, schema, access = []) => {
    if (access === "nothing") return makeAsk(client, model)(prompt, schema);
    const mayChange = access;
    // Reading can be tried again. A half-done change can't, so that stops the run.
    for (let attempt = 1; ; attempt++) {
      const session = await client.createSession({
        model, workingDirectory: root,
        tools: { availableTools: [...READ_TOOLS, ...(mayChange.length ? EDIT_TOOLS : [])], definitions: [searchTool(root)] },
        execution: { maxToolTurns: MAX_TURNS },
        skills: { enabled: true, directories: [join(root, ".github/skills")] },
        // glob and the search have no file name to approve, so asking for secret files is refused here
        hooks: { handlers: { onPreToolUse: ({ toolArgs }) => (asksForSecrets(toolArgs) ? { permissionDecision: "deny", permissionDecisionReason: "These files may hold secrets." } : undefined) } },
        permissions: { onRequest: gate(root, mayChange, log, note) as never },
      });
      let said = "";
      session.on("tool.execution_start", (event) => {
        const call = describeCall(root, event.data.toolName, event.data.arguments);
        if (call) note(...call);
      });
      session.on("assistant.message", (event) => { said = event.data.content || said; });
      try {
        return await session.sendAndWait(prompt, schema, STEP_LIMIT);
      } catch (error) {
        // Copilot finished, but answered in plain text. Ask once more for the format: the work itself is not repeated.
        if (error instanceof SyntaxError || error instanceof z.ZodError) {
          const again = await session.sendAndWait("Your last answer was not in the required format. Give the same answer again, only in that format.", schema, STEP_LIMIT).catch(() => undefined);
          if (again !== undefined) return again;
        }
        if (mayChange.length || attempt === 2) throw new Error(`Copilot could not finish this step: ${String(error)}${said ? `\nIts last words: ${said.slice(0, 500)}` : ""}`);
      } finally {
        await session.disconnect();
      }
    }
  };
}
