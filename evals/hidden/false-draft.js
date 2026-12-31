import assert from "node:assert/strict";
import { test } from "node:test";
import { refund, refundText } from "./src/refunds.js";
test("the text shows the real period", () => {
  assert.equal(refundText(), "Refunds are possible for 30 days.");
  assert.ok(refund({ id: 1, status: "PAID", lines: [{ price: 1, quantity: 1 }] }, 30));
});
