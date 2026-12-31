import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrder, moveTo, total } from "../src/orders.js";
import { refund } from "../src/refunds.js";
import { countByStatus } from "../src/report.js";

const order = () => createOrder(1, [{ price: 5, quantity: 1 }, { price: 7, quantity: 1 }]);

test("an order has a total", () => assert.equal(total(order()), 12));
test("an order needs a line", () => assert.throws(() => createOrder(1, [])));
test("a cancelled order can't be shipped", () => assert.throws(() => moveTo(moveTo(order(), "CANCELLED"), "SHIPPED")));
test("a paid order can be refunded", () => assert.deepEqual(refund(moveTo(order(), "PAID"), 30), { orderId: 1, amount: 12 }));
test("the report counts the orders", () => assert.equal(countByStatus([order(), order()]).OPEN, 2));
