import { CircleCheck, CircleX, Package, Send, Truck } from "lucide-react";

import { StatusPill } from "@/components/ui/status-pill";
import type { SupplyOrder } from "@/lib/data/supply-orders";
import { formatDate } from "@/lib/format";
import { SUPPLY_STATUS_LABELS } from "@/lib/supply-orders/constants";

const STATUS = {
  sent: { tone: "neutral", icon: Send },
  preparing: { tone: "warning", icon: Package },
  dispatched: { tone: "info", icon: Truck },
  delivered: { tone: "success", icon: CircleCheck },
  cancelled: { tone: "danger", icon: CircleX },
} as const;

/**
 * Orders grouped by where they went: each with the date, what was sent and its status. The same list
 * for the team and the patient; the team's version adds a form under each order to move it on.
 */
export function SupplyOrderList({ orders, renderControls }: { orders: SupplyOrder[]; renderControls?: (order: SupplyOrder) => React.ReactNode }) {
  const suppliers = [...new Set(orders.map((o) => o.supplier))];
  return (
    <div className="flex flex-col gap-5">
      {suppliers.map((supplier) => (
        <div key={supplier} className="flex flex-col gap-2">
          <h3 className="type-card-title">{supplier}</h3>
          <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
            {orders
              .filter((o) => o.supplier === supplier)
              .map((o) => (
                <li key={o.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {o.items}
                      <span className="type-small text-content-muted">
                        {" "}
                        · {o.kind === "supplement" ? "supplements" : "prescription"} · sent {formatDate(o.sentOn)}
                      </span>
                    </span>
                    <StatusPill tone={STATUS[o.status].tone} icon={STATUS[o.status].icon} label={SUPPLY_STATUS_LABELS[o.status]} />
                  </div>
                  {o.tracking || o.note ? (
                    <p className="type-small text-content-muted">
                      {o.tracking ? `Tracking: ${o.tracking}` : ""}
                      {o.tracking && o.note ? " · " : ""}
                      {o.note ?? ""}
                    </p>
                  ) : null}
                  {renderControls ? renderControls(o) : null}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
