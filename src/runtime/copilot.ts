import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import { z } from "zod";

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
