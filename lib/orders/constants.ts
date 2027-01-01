import type { Database } from "@/lib/database.types";

export type OrderRoute = Database["public"]["Enums"]["order_route"];
export type OrderStatus = Database["public"]["Enums"]["order_status"];

export const ORDER_ROUTES: readonly OrderRoute[] = ["tdl_site", "tdl_kit"];

export const ROUTE_LABELS: Record<OrderRoute, string> = {
  tdl_site: "At a TDL collection point",
  tdl_kit: "TDL home kit",
};

export const ROUTE_HELP: Record<OrderRoute, string> = {
  tdl_site: "The sample is taken by a phlebotomist at a TDL site. Bring the barcode below.",
  tdl_kit: "A kit is sent to you. The sample is taken at home, or by a visiting nurse.",
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  sent_to_patient: "Awaiting payment",
  paid: "Paid",
  sample_taken: "Sample taken",
  results_in: "Results in",
  reviewed: "Reviewed",
  cancelled: "Cancelled",
};

/** The orders still moving, as opposed to finished or cancelled ones. */
export const OPEN_STATUSES: readonly OrderStatus[] = ["sent_to_patient", "paid", "sample_taken"];

export const SEX_LABELS = { F: "Female patients only", M: "Male patients only" } as const;

/** Why an order did not reach TDL, and what to do. */
export const TDL_PROBLEMS = {
  name: "TDL takes plain letters only: check the patient's name.",
  details: "The panel's code, or the patient's details, cannot be sent. Check them.",
  notes: "The clinical notes have a symbol TDL cannot read. Tell TDL what they say, and send the printed form.",
  upload: "TDL did not confirm it arrived. It is tried again each day, up to five times, or send it again now.",
} as const;

/** Where the team orders GutMap tests, on the provider's own page for the clinic (Dr Schoeman, 3 December 2026). */
export const GUTMAP_ORDER_URL = "https://healthlabdx.com/theschoemanclinic";
