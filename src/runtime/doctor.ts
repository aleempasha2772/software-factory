import { loadConfig } from "../config/config.js";
import { projectRoot } from "../scan/files.js";
import { allowedModels, testModel, withCopilot } from "./copilot.js";

export function nodeIsSupported(version: string): boolean {
  const [major, minor] = version.split(".").map(Number);
  return (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22;
}

// Checks everything the setup needs, and stops with a clear message at the first problem.
export async function runDoctor(log: (line: string) => void): Promise<void> {
  if (!nodeIsSupported(process.versions.node)) {
    throw new Error(`Node ${process.versions.node} is not supported. Install Node 22.12 or newer.`);
  }
  log(`OK  Node ${process.versions.node}`);
  const root = projectRoot();
  log(`OK  Git project ${root}`);
  const { model } = loadConfig(root);

  await withCopilot(async (client) => {
    const auth = await client.getAuthStatus();
    log(`OK  Copilot signed in as ${auth.login ?? "unknown"}`);
    const models = await allowedModels(client);
    if (!models.length) throw new Error("No models are allowed for this account. Ask your GitHub admin.");
    log(`OK  ${models.length} model(s) allowed`);
    if (!model) return log("Ready. Next: evsf model");
    if (!models.some((m) => m.id === model)) {
      throw new Error(`Your saved model "${model}" is no longer offered. Choose another one: evsf model`);
    }
    await testModel(client, model);
    log(`OK  Model ${model} answers`);
    log("Ready.");
  });
}
