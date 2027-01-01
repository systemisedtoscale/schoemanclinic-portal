/**
 * Writes a TDL HL7 v2.3.1 order (ORM^O01), after the sample TDL sent on 31 December 2026 and their
 * specification v2.0: MSH, PID, PV1 with our account in PV1-3-1, ORC, then one OBR for the panel.
 * Pure and import-free, so it can be tested on its own. TDL asks for plain Latin letters, so accents
 * are taken off; a character with no plain spelling stops the order, and is never dropped.
 */

export type TdlOrder = {
  /** TDL's form of our order number, at most 10 letters and digits (tdlOrderNumber). */
  orderNumber: string;
  clinicRef: string;
  surname: string;
  forename: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
  sex: string | null;
  panelCode: string;
  panelName: string;
  clinicalNotes: string | null;
  orderedBy: string;
};

export type OrderProblem = "name" | "details" | "notes";

export class OrderError extends Error {
  constructor(readonly problem: OrderProblem) {
    super(`The order cannot be written: ${problem}.`);
  }
}

/** Our account at TDL (Dr Schoeman, 14 December 2026). */
export const TDL_SOURCE = "SCHOEMAN";

// The same meaning in plain characters. Anything else outside ASCII is refused.
const PLAIN: Record<string, string> = {
  ß: "ss", æ: "ae", Æ: "AE", ø: "o", Ø: "O", ł: "l", Ł: "L", đ: "d", Đ: "D", ð: "d", Ð: "D", þ: "th", Þ: "Th", œ: "oe", Œ: "OE", ı: "i",
  "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "•": "-", "\u00a0": " ",
  "→": "->", "−": "-", "α": "alpha", "β": "beta", "γ": "gamma",
  "µ": "u", "μ": "u", "≥": ">=", "≤": "<=", "±": "+/-", "×": "x", "°": " deg ", "£": "GBP ", "½": " 1/2", "¼": " 1/4", "¾": " 3/4",
};

/** Plain Latin text on one line, or an OrderError. */
export function plainLatin(text: string, problem: OrderProblem): string {
  const plain = [...text]
    .map((c) => PLAIN[c] ?? c)
    .join("")
    .normalize("NFD")
    // A stroke through a sign reverses it ("not equal"), so it is refused, never taken off.
    .replace(/(?![\u0334-\u0338])\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!/^[\x20-\x7e]*$/.test(plain)) throw new OrderError(problem);
  return plain;
}

function personName(text: string): string {
  const name = plainLatin(text, "name");
  if (!/^[A-Za-z][A-Za-z' .-]*$/.test(name)) throw new OrderError("name");
  return name.toUpperCase();
}

/** HL7's own escapes, so nothing typed can end a field or start a new segment. */
function field(text: string): string {
  return text.replace(/[\\|^&~]/g, (c) => ({ "\\": "\\E\\", "|": "\\F\\", "^": "\\S\\", "&": "\\T\\", "~": "\\R\\" })[c]!);
}

/** YYYYMMDDhhmmss in London. */
function stamp(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}${part("month")}${part("day")}${part("hour")}${part("minute")}${part("second")}`;
}

/** The patient's name as the message shows it. */
function tdlName(order: Pick<TdlOrder, "surname" | "forename">): { surname: string; forename: string } {
  return { surname: personName(order.surname), forename: personName(order.forename) };
}

export function writeTdlOrder(order: TdlOrder, { live, at = new Date() }: { live: boolean; at?: Date }): string {
  const { surname, forename } = tdlName(order);
  if (!/^[A-Z0-9]{1,10}$/.test(order.orderNumber) || !/^\d{4}-\d{2}-\d{2}$/.test(order.dateOfBirth) || !/^[A-Za-z0-9-]{1,20}$/.test(order.panelCode)) {
    throw new OrderError("details");
  }
  const now = stamp(at);
  const code = order.panelCode.toUpperCase();
  const notes = field(plainLatin(order.clinicalNotes ?? "", "notes"));
  const sex = order.sex === "F" || order.sex === "M" ? order.sex : "U";
  const segments = [
    ["MSH", "^~\\&", "CLINIC HUB", TDL_SOURCE, "WinPath HL7", "", now, "", "ORM^O01", order.orderNumber, live ? "P" : "T", "2.3.1"],
    ["PID", "", "", field(plainLatin(order.clinicRef, "details")), "", `${surname}^${forename}`, "", order.dateOfBirth.replaceAll("-", ""), sex],
    ["PV1", "1", "O", TDL_SOURCE, "", "", "", `^${field(plainLatin(order.orderedBy, "details"))}`],
    ["ORC", "NW", order.orderNumber, "", "", "", "", "", "", now],
    // OBR-7, when the sample was taken, is not known yet: it is written on the form.
    ["OBR", "1", order.orderNumber, "", `${code}^${field(plainLatin(order.panelName, "details"))}^^${code}`, "", "", "", "", "", "", "", "", notes, now],
  ];
  return segments.map((s) => `${s.join("|")}\r`).join("");
}
