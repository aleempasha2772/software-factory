// The statuses in the order in which the report shows them
const COLUMNS = ["OPEN", "PAID", "SHIPPED", "CANCELLED"];

export function countByStatus(orders) {
  const counts = Object.fromEntries(COLUMNS.map((status) => [status, 0]));
  for (const order of orders) {
    if (!(order.status in counts)) throw new Error(`Unknown status ${order.status}`);
    counts[order.status]++;
  }
  return counts;
}
