// Which status can follow which
export const NEXT = {
  OPEN: ["PAID", "CANCELLED"],
  PAID: ["SHIPPED", "CANCELLED"],
  SHIPPED: [],
  CANCELLED: [],
};

export function createOrder(id, lines) {
  if (!lines.length) throw new Error("An order needs a line");
  return { id, lines, status: "OPEN" };
}

export function total(order) {
  return order.lines.reduce((sum, line) => sum + line.price, 0);
}

export function moveTo(order, status) {
  if (!NEXT[order.status].includes(status)) throw new Error(`An order can't go from ${order.status} to ${status}`);
  return { ...order, status };
}
