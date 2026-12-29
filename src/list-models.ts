import { getCopilotModels } from "./models.js";

try {
  const models = await getCopilotModels();
  console.log(`Copilot returned ${models.length} model(s):`);
  console.table(models);
  if (models.length === 1 && models[0].id === "auto") {
    console.log("Only Auto is available, so this account can't choose a specific model.");
  }
} catch (error) {
  console.error(`Problem: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}