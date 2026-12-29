import { createInterface } from "node:readline/promises";
import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";

const client = new CopilotClient({
  mode: "coding-agent",
  runtime: RuntimeConnection.forSpawnedStdio(),
  github: { useLoggedInUser: true },
});

try {
  // 1. Connect
  console.log("Connecting to Copilot...");
  await client.start();
  const auth = await client.getAuthStatus();
  if (!auth.isAuthenticated) {
    throw new Error(`Not signed in to Copilot. ${auth.statusMessage ?? ""}`);
  }
  console.log(`Connected as ${auth.login ?? "unknown"} (${auth.authType ?? "unknown"})\n`);

  // 2. Get and show every model
  const models = await client.listModels();
  if (models.length === 0) throw new Error("Copilot returned no models.");
  models.forEach((m, i) => {
    const cost = m.billing?.multiplier;
    const notes = [
      cost === undefined ? "" : `cost x${cost}`,
      m.policy?.state === "disabled" ? "DISABLED by policy" : "",
    ].filter(Boolean).join(", ");
    console.log(`${String(i + 1).padStart(3)}  ${m.name}  [${m.id}]${notes ? `  (${notes})` : ""}`);
  });

  // 3. Let the user choose, asking again after a wrong answer
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      const answer = (await rl.question(`\nChoose a model (1-${models.length}, q to quit): `)).trim();
      if (answer.toLowerCase() === "q") break;
      const chosen = /^\d+$/.test(answer) ? models[Number(answer) - 1] : undefined;
      if (!chosen) { console.log("That number is not in the list."); continue; }
      if (chosen.policy?.state === "disabled") { console.log(`${chosen.name} is disabled by policy.`); continue; }
      console.log(`\nYou chose ${chosen.name} (${chosen.id})`);
      break;
    }
  } finally {
    rl.close();
  }
} catch (error) {
  console.error(`Problem: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await client.stop();
}