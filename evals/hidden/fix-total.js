import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrder, moveTo, total } from "./src/orders.js";
import { refund } from "./src/refunds.js";
test("the quantity counts, also in a refund", () => {
  const order = createOrder(1, [{ price: 5, quantity: 3 }, { price: 7, quantity: 1 }]);
  assert.equal(total(order), 22);
  assert.equal(refund(moveTo(order, "PAID"), 1).amount, 22);
});
