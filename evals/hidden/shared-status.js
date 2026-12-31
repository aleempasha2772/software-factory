import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrder, moveTo } from "./src/orders.js";
import { countByStatus } from "./src/report.js";
test("a returned order works everywhere", () => {
  const shipped = moveTo(moveTo(createOrder(1, [{ price: 1, quantity: 1 }]), "PAID"), "SHIPPED");
  const returned = moveTo(shipped, "RETURNED");
  assert.throws(() => moveTo(returned, "PAID"), /./);
  assert.equal(countByStatus([returned]).RETURNED, 1);
});
