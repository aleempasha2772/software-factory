import { expect, test } from "vitest";
import { listFiles } from "../src/scan/files.js";
import { buildMap } from "../src/kg/build.js";
import { whoUses } from "../src/kg/query.js";
import { detectStack } from "../src/scan/stack.js";
import { sampleProject } from "./fixtures/sample.js";

const root = sampleProject();
const files = listFiles(root);

test("secret files are skipped, even when Git has them", () => {
  expect(files).not.toContain(".env");
});
test("the tech stack is found", () => {
  expect(detectStack(root, files).map((s) => s.name)).toEqual(["Java", "Maven", "Spring Boot", "Kafka", "Node.js", "React"]);
});
test("every API is found", async () => {
  const map = await buildMap(root, files);
  expect(map.items.filter((i) => i.kind === "endpoint").map((i) => i.name).sort())
    .toEqual(["GET /claims/{}", "GET /orders/{}", "POST /orders"]);
});
test("a call between two services is linked", async () => {
  const map = await buildMap(root, files);
  expect(whoUses(map, "ClaimController").map((l) => l.from)).toEqual(["order-service:com.x.ClaimClient"]);
});
test("a path the reader can't work out is reported", async () => {
  expect((await buildMap(root, files)).unclear).toHaveLength(1);
});
