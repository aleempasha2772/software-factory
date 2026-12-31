import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { checkMap } from "../src/kg/ontology.js";
import { about, findItems, namedIn, rulesForFiles, whoUses } from "../src/kg/query.js";
import { loadMap } from "../src/kg/store.js";
import { BUSINESS_MAP, draftBusinessMap, planBusinessMap, subjectsOf } from "../src/knowledge/business.js";
import { confirmFile, drafts } from "../src/knowledge/confirm.js";
import { writeSafely } from "../src/generate/write.js";
import type { Ask } from "../src/runtime/copilot.js";
import { scanProject } from "../src/scan/scan.js";
import { sampleProject } from "./fixtures/sample.js";

const SERVICE = "order-service/src/main/java/com/x/OrderService.java";
const ORDER = "order-service/src/main/java/com/x/Order.java";
const DRAFT = "> Status: DRAFT. Written by Copilot, not yet checked by a person.";
let root: string;
beforeEach(() => {
  root = sampleProject();
  mkdirSync(join(root, ".software-factory"));
  writeSafely(root, ".software-factory/glossary.md", `# Glossary\n\n${DRAFT}\n\n## Words\n\n- Claim: A request for money: yes. (\`${SERVICE}\`)\n`, "draft");
  writeSafely(root, ".software-factory/change-areas.md", `# Change areas\n\n${DRAFT}\n\n## Order status\n\n- Rule: A closed order stays closed. (\`${ORDER}\`)\n- Check: The report. (\`${ORDER}\`)\n`, "draft");
});
// Answers with the ids that belong to the names, plus one id that does not exist
const fake: Ask = async (prompt, schema) => {
  const id = (name: string) => prompt.match(new RegExp(`\`([^\`]*${name})\``))![1];
  return schema.parse({ links: [
    { subject: "S1", item: id("OrderService"), why: "asks for the claim" }, { subject: "S1", item: "root:Invented", why: "x" },
    { subject: "S3", item: id("com\\.x\\.Order"), why: "holds the status" }, { subject: "S9", item: id("OrderService"), why: "x" }] });
};
const build = async () => {
  const { map } = await scanProject(root);
  await draftBusinessMap(root, planBusinessMap(root, map), fake);
  await scanProject(root);
  return loadMap(root);
};

test("words, areas and rules come from the documents", () => {
  expect(subjectsOf(root).map((s) => [s.kind, s.name, s.status])).toEqual([
    ["word", "Claim", "guess"], ["area", "Order status", "guess"], ["rule", "A closed order stays closed.", "guess"]]);
  expect(subjectsOf(root)[0].text).toBe("A request for money: yes.");
});
test("links are guesses until a person confirms them", async () => {
  let map = await build();
  const links = () => map.links.filter((l) => ["found in", "applies to"].includes(l.kind)).map((l) => [l.kind, l.to.split(".").at(-1), l.status]);
  expect(links()).toEqual([["found in", "OrderService", "guess"], ["applies to", "Order", "guess"]]);
  expect(readFileSync(join(root, BUSINESS_MAP), "utf8")).not.toContain("Invented");
  expect(drafts(root).at(-1)).toBe(BUSINESS_MAP);
  confirmFile(root, BUSINESS_MAP);
  await scanProject(root);
  map = loadMap(root);
  expect(links().map((l) => l[2])).toEqual(["confirmed", "confirmed"]);
  expect(rulesForFiles(map, [ORDER])[0].status).toBe("guess"); // the rule itself is still a draft
  confirmFile(root, ".software-factory/change-areas.md");
  await scanProject(root);
  expect(rulesForFiles(loadMap(root), [ORDER])).toMatchObject([{ status: "confirmed", area: "Order status" }]);
});
test("the map is sound, and a wrong link is found", async () => {
  const map = await build();
  expect(checkMap(map)).toEqual([]);
  map.links.push({ from: "word:claim", to: "area:order-status", kind: "uses", path: "x", line: 1, status: "guess" }, { from: "word:claim", to: "gone", kind: "found in", path: "x", line: 1, status: "guess" });
  expect(checkMap(map)).toHaveLength(2);
});
test("questions about words and code are answered", async () => {
  const map = await build();
  expect(about(map, findItems(map, "claim")[0]).join("\n")).toMatch(/A request for money[\s\S]*found in: class OrderService/);
  expect(about(map, findItems(map, "Order").find((i) => i.kind === "class")!).join("\n")).toContain("rule: A closed order stays closed.");
  expect(namedIn(map, "Pay claims faster").map((n) => n.item.name)).toEqual(["Claim"]);
  expect(namedIn(map, "Reclaimed goods")).toEqual([]);
  expect(whoUses(map, "Order").every((l) => l.kind !== "applies to")).toBe(true);
});
test("a link to code that is gone is reported, and unchanged input needs no new call", async () => {
  await build();
  const { map } = await scanProject(root);
  expect(planBusinessMap(root, map).upToDate).toBe(true);
  writeFileSync(join(root, SERVICE), "package com.x;\nclass Renamed {}");
  await scanProject(root);
  expect(loadMap(root).unclear.join("\n")).toMatch(/OrderService is not in the code any more/);
});
