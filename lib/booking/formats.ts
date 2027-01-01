/**
 * How an appointment is held, and what a follow-up is for (20270105120000_appointment_formats.sql).
 * Plain values and wording, shared by the server and the screens.
 */
export type AppointmentFormat = "in_person" | "video" | "phone";

export const FORMATS: readonly AppointmentFormat[] = ["in_person", "video", "phone"];

export const FORMAT_LABEL: Record<AppointmentFormat, string> = {
  in_person: "In person",
  video: "Video call",
  phone: "Telephone",
};

/** The kinds a follow-up can be for. A type lists the ones it offers. */
export const SUBTYPES = ["functional_medicine", "hormones", "combined"] as const;
export type AppointmentSubtype = (typeof SUBTYPES)[number];

export const SUBTYPE_LABEL: Record<AppointmentSubtype, string> = {
  functional_medicine: "Functional medicine",
  hormones: "Hormones",
  combined: "Functional medicine and hormones",
};

export function isFormat(value: unknown): value is AppointmentFormat {
  return typeof value === "string" && (FORMATS as readonly string[]).includes(value);
}

export function isSubtype(value: unknown): value is AppointmentSubtype {
  return typeof value === "string" && (SUBTYPES as readonly string[]).includes(value);
}

/** A booking made with a format follows it; an older one follows the place it was held at, or its type. */
export function isVideoAppointment(a: { format: AppointmentFormat | null; placeKind: string | null | undefined; typeKind: string | null | undefined }): boolean {
  return a.format ? a.format === "video" : a.placeKind === "video" || a.typeKind === "video";
}

/** Where it is held: in person is at a clinic; video and telephone are remote, at the virtual place. */
export function placeKindFor(format: AppointmentFormat): "clinic" | "video" {
  return format === "in_person" ? "clinic" : "video";
}

/** "Video call or telephone", for lists. */
export function formatsLine(formats: readonly AppointmentFormat[]): string {
  const labels = formats.map((f) => FORMAT_LABEL[f].toLowerCase());
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} or ${labels[labels.length - 1]}`;
}

/** The way a booking reads in a message: "in person", "by video call", "by telephone". */
export function formatPhrase(format: AppointmentFormat): string {
  return format === "in_person" ? "in person" : format === "video" ? "by video call" : "by telephone";
}
