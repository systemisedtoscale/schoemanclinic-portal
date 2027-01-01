import { deflateSync } from "node:zlib";

import { formatDate } from "@/lib/format";
import { tdlOrderNumber } from "@/lib/labs/hl7";
import { OrderError, plainLatin, TDL_SOURCE } from "@/lib/labs/hl7-order";
import { code39 } from "@/lib/orders/barcode";
import { buildPdf, type Block } from "@/lib/pdf/writer";

export type RequestForm = {
  barcode: string;
  clinic_ref: string;
  surname: string;
  forename: string;
  date_of_birth: string;
  sex: string | null;
  panel_code: string;
  panel_name: string;
  tubes: string | null;
  fasting: boolean;
  sample_date: string | null;
  clinical_notes: string | null;
  ordered_by: string;
  ordered_at: string;
};

/** The Code 39 bars as a picture, with the clear space a scanner needs on each side. */
function barcodePicture(value: string) {
  const { bars, width } = code39(value);
  const unit = 3;
  const quiet = 10;
  const row = Buffer.alloc((width + quiet * 2) * unit, 255);
  for (const bar of bars) row.fill(0, (bar.x + quiet) * unit, (bar.x + bar.width + quiet) * unit);
  const height = 120;
  return { width: row.length, height, colours: "/DeviceGray" as const, filter: "/FlateDecode" as const, data: deflateSync(Buffer.concat(Array.from({ length: height }, () => row))) };
}

/** Notes with a symbol the form cannot print must never stop a paid test. */
function details(notes: string): string {
  try {
    return plainLatin(notes, "notes");
  } catch (e) {
    if (e instanceof OrderError) return "Please ask the clinic.";
    throw e;
  }
}

/**
 * The pathology request form for TDL: what the sample taker and the lab need, in the same words as the
 * electronic order. The patient prints it, or the clinic does, and it travels with the sample.
 */
export function requestFormPdf(form: RequestForm): Buffer {
  const orderNumber = tdlOrderNumber(form.barcode);
  // Any plain name is printed, including ones too unusual for the electronic order.
  const surname = plainLatin(form.surname, "name").toUpperCase();
  const forename = plainLatin(form.forename, "name").toUpperCase();
  const heading = (text: string): Block => ({ text, bold: true, size: 12, gap: 13, keepWithNext: true });
  const blocks: Block[] = [
    { text: "Pathology request form", bold: true, size: 18 },
    { text: "For The Doctors Laboratory (TDL), from The Schoeman Clinic", gap: 2 },
    { text: `Source code: ${TDL_SOURCE}`, bold: true, size: 12, gap: 8 },
    { text: `Order number: ${orderNumber}`, bold: true, size: 16, gap: 4 },
    { picture: barcodePicture(orderNumber), maxWidth: 300, maxHeight: 56, gap: 8 },
    heading("Patient"),
    { text: `Surname: ${surname}\nForename: ${forename}\nDate of birth: ${formatDate(form.date_of_birth)}\nSex at birth: ${form.sex === "F" ? "Female" : form.sex === "M" ? "Male" : "Not recorded"}\nPatient ID: ${form.clinic_ref}`, size: 11.5, gap: 2 },
    heading("Tests requested"),
    { text: `${form.panel_code}   ${form.panel_name}`, bold: true, size: 13, gap: 3 },
    { text: `Tubes: ${form.tubes ?? "As TDL's guide for this code"}\nFasting: ${form.fasting ? "Yes" : "Not needed"}${form.sample_date ? `\nPlanned sample date: ${formatDate(form.sample_date)}` : ""}`, gap: 2 },
  ];
  if (form.clinical_notes) blocks.push(heading("Clinical details"), { text: details(form.clinical_notes), gap: 2 });
  blocks.push(
    heading("Requested by"),
    { text: `${form.ordered_by}, The Schoeman Clinic, ${formatDate(form.ordered_at)}`, gap: 2 },
    heading("For the person taking the sample"),
    { text: "Check the patient's name and date of birth against this form. Label every tube with the surname, forename, date of birth and order number above, and send this form with the samples.", gap: 2 },
    { text: "Sample date: ____ / ____ / ________      Time: ____ : ____      Taken by: ____________________", size: 11, gap: 14 },
  );
  return buildPdf(blocks, { title: `Pathology request ${orderNumber}`, footer: ["The Schoeman Clinic · info@theschoemanclinic.com · +44 (0)20 3006 3224"] });
}
