/**
 * Reads a TDL HL7 v2.3.1 results message (ORU^R01), as sent through their Azure file exchange. One
 * message is one order: MSH, PID, PV1, ORC, then one OBR per test with its OBX results; NTE lines
 * are comments on the OBX (or OBR) before them. Pure and import-free, so it can be tested on its own.
 * TDL's dummy files (2 December 2026) are the reference; anything this does not understand is kept
 * as text for a person to read, never dropped.
 */

export type Hl7Observation = {
  code: string;
  name: string;
  /** NM (number) or ST (text), as TDL sends it. */
  type: string;
  value: string;
  /** The value as a number, when it is one (">90" and "Negative" are not). */
  numeric: number | null;
  unit: string | null;
  range: string | null;
  low: number | null;
  high: number | null;
  /** HL7 abnormal flag (OBX-8), such as A, H or L; empty when none. */
  abnormal: string | null;
  /** F final, P preliminary, C corrected. */
  status: string | null;
  comments: string[];
};

export type Hl7Test = { code: string; name: string; status: string | null; observations: Hl7Observation[]; comments: string[] };

export type Hl7Result = {
  messageId: string;
  /** P production, T test. */
  processing: string | null;
  orderNumber: string;
  labNumber: string | null;
  patient: { surname: string; forename: string; dateOfBirth: string | null; sex: string | null };
  /** YYYY-MM-DD, from the sample collection time (OBR-7). */
  sampleDate: string | null;
  tests: Hl7Test[];
};

export class Hl7Error extends Error {}

const MAX_BYTES = 2_000_000;

/** HL7 escape sequences in a field, with the message's own delimiters. */
function unescape(text: string, escape: string): string {
  if (!text.includes(escape)) return text;
  const e = escape.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text
    .replace(new RegExp(`${e}F${e}`, "g"), "|")
    .replace(new RegExp(`${e}S${e}`, "g"), "^")
    .replace(new RegExp(`${e}T${e}`, "g"), "&")
    .replace(new RegExp(`${e}R${e}`, "g"), "~")
    .replace(new RegExp(`${e}E${e}`, "g"), escape)
    .replace(new RegExp(`${e}\\.br${e}`, "g"), "\n");
}

/** YYYYMMDD[hhmm...] to YYYY-MM-DD, or null when it is not a real date. */
export function hl7Date(value: string | undefined): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(value ?? "");
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

function numberOf(value: string): number | null {
  const t = value.trim();
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/** "115-155", "0 - 3.9" or "0.0-4.9" to its two ends; "20 and over" and the like give nothing. */
export function readRange(range: string | null): { low: number | null; high: number | null } {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\s*$/.exec(range ?? "");
  return m ? { low: Number(m[1]), high: Number(m[2]) } : { low: null, high: null };
}

export function parseHl7Result(input: string): Hl7Result {
  if (input.length > MAX_BYTES) throw new Hl7Error("The message is too large.");
  // A NUL cannot be stored (Postgres text and jsonb refuse it) and has no place in HL7.
  const lines = input
    .replace(/\u0000/g, "")
    .split(/\r\n|\r|\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  const msh = lines[0];
  if (!msh?.startsWith("MSH") || msh.length < 8) throw new Hl7Error("Not an HL7 message.");
  const sep = msh[3]!;
  const comp = msh[4]!;
  const escape = msh[6]!;
  const fields = (line: string) => line.split(sep);
  const parts = (field: string | undefined) => (field ?? "").split(comp).map((p) => unescape(p, escape).trim());

  // MSH fields are counted from the separator itself, so MSH-9 is index 8 here.
  const mshF = fields(msh);
  const type = parts(mshF[8]);
  if (type[0] !== "ORU" || type[1] !== "R01") throw new Hl7Error("Not a results message.");
  const messageId = (mshF[9] ?? "").trim();
  if (!messageId || messageId.length > 100) throw new Hl7Error("The message id is missing or too long.");

  let orderNumber = "";
  let labNumber: string | null = null;
  let sampleDate: string | null = null;
  let patient: Hl7Result["patient"] = { surname: "", forename: "", dateOfBirth: null, sex: null };
  const tests: Hl7Test[] = [];
  let lastObservation: Hl7Observation | null = null;

  for (const line of lines.slice(1)) {
    const f = fields(line);
    switch (f[0]) {
      case "PID": {
        const name = parts(f[5]);
        patient = { surname: name[0] ?? "", forename: name[1] ?? "", dateOfBirth: hl7Date(f[7]), sex: (f[8] ?? "").trim() || null };
        break;
      }
      case "ORC":
        orderNumber ||= parts(f[2])[0] ?? "";
        labNumber ??= parts(f[3])[0] || null;
        break;
      case "OBR": {
        const service = parts(f[4]);
        orderNumber ||= parts(f[2])[0] ?? "";
        labNumber ??= parts(f[3])[0] || null;
        sampleDate ??= hl7Date(f[7]);
        tests.push({ code: service[0] ?? "", name: service[1] || service[0] || "Test", status: (f[25] ?? "").trim() || null, observations: [], comments: [] });
        lastObservation = null;
        break;
      }
      case "OBX": {
        const test = tests[tests.length - 1];
        if (!test) throw new Hl7Error("A result came before its test.");
        const id = parts(f[3]);
        const value = unescape(f[5] ?? "", escape).trim();
        const range = unescape(f[7] ?? "", escape).trim() || null;
        const { low, high } = readRange(range);
        const valueType = (f[2] ?? "").trim();
        const observation: Hl7Observation = {
          code: id[0] ?? "",
          name: id[1] || id[0] || "Result",
          type: valueType,
          value,
          numeric: numberOf(value),
          unit: unescape(f[6] ?? "", escape).trim() || null,
          range,
          low,
          high,
          abnormal: (f[8] ?? "").trim() || null,
          status: (f[11] ?? "").trim() || null,
          comments: [],
        };
        test.observations.push(observation);
        lastObservation = observation;
        break;
      }
      case "NTE": {
        const text = unescape(f[3] ?? "", escape).trimEnd();
        const target = lastObservation ?? tests[tests.length - 1];
        if (target) target.comments.push(text);
        break;
      }
      default:
        break;
    }
  }

  if (!orderNumber || orderNumber.length > 40) throw new Hl7Error("The order number is missing or too long.");
  if (tests.length === 0) throw new Hl7Error("The message has no tests.");
  // Trailing blank comment lines carry nothing.
  for (const t of tests) {
    t.comments = trimBlank(t.comments);
    for (const o of t.observations) o.comments = trimBlank(o.comments);
  }
  return { messageId, processing: (mshF[10] ?? "").trim() || null, orderNumber, labNumber, patient, sampleDate, tests };
}

/**
 * Why a message should wait for a person even when its order matches: a test message (MSH-11 "T"),
 * or results that are not final (a test or result marked preliminary or corrected). Null when none.
 */
export function holdReason(result: Hl7Result): string | null {
  if (result.processing === "T") return "A test message from the lab";
  const notFinal = result.tests.some((t) => (t.status && t.status !== "F") || t.observations.some((o) => o.status && o.status !== "F"));
  return notFinal ? "Not final: preliminary or corrected results" : null;
}

function trimBlank(lines: string[]): string[] {
  const out = [...lines];
  while (out.length && !out[out.length - 1]!.trim()) out.pop();
  return out;
}

/** TDL's order number for one of our orders: Latin letters and digits only, 10 at most (their QR spec). */
export function tdlOrderNumber(barcode: string): string {
  return barcode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
}
