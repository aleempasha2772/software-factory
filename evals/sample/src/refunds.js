import { total } from "./orders.js";

const REFUND_DAYS = 30;

export function refund(order, daysSincePayment) {
  if (order.status !== "PAID") throw new Error("Only a paid order can be refunded");
  if (daysSincePayment > REFUND_DAYS) throw new Error("The refund period is over");
  return { orderId: order.id, amount: total(order) };
}
