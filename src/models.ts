import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";

export interface CopilotModel {
  id: string;
  name: string;
  vendor?: string;
  cost?: number;
  enabled: boolean;
}

// Returns every chat model that Copilot offers to the signed-in account.
export async function getCopilotModels(): Promise<CopilotModel[]> {
  const client = new CopilotClient({
    mode: "coding-agent",
    runtime: RuntimeConnection.forSpawnedStdio(),
    github: { useLoggedInUser: true },
  });
  try {
    await client.start();
    const auth = await client.getAuthStatus();
    if (!auth.isAuthenticated) {
      throw new Error("Not signed in. Run `copilot`, type /login, then try again.");
    }
    const models = await client.listModels();
    return models.map((m) => ({
      id: m.id,
      name: m.name,
      vendor: m.vendor,
      cost: m.billing?.multiplier,
      enabled: m.policy?.state !== "disabled",
    }));
  } finally {
    await client.stop();
  }
}