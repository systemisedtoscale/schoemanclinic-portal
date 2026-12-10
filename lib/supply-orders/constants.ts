export const SUPPLY_STATUSES = ["sent", "preparing", "dispatched", "delivered", "cancelled"] as const;
export type SupplyStatus = (typeof SUPPLY_STATUSES)[number];

export const SUPPLY_STATUS_LABELS: Record<SupplyStatus, string> = {
  sent: "Sent",
  preparing: "Being prepared",
  dispatched: "Dispatched",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
