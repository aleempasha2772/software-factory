import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrder } from "./src/orders.js";
const lines = (n) => Array.from({ length: n }, () => ({ price: 1, quantity: 1 }));
test("20 lines are allowed, 21 are not", () => {
  assert.equal(createOrder(1, lines(20)).lines.length, 20);
  assert.throws(() => createOrder(1, lines(21)));
  assert.throws(() => createOrder(1, []));
});
