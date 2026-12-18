import type { Database } from "@/lib/database.types";

// "environment" comes from 20261214120000_clinic_intelligence.sql; drop the union once `pnpm db:types` runs.
export type ConsentType = Database["public"]["Enums"]["consent_type"] | "environment";

/** The wording below is this version. Change the version whenever the wording changes. */
export const CONSENT_VERSION = "2026-12-18";
export const PRIVACY_POLICY_URL = "https://theschoemanclinic.com/privacy/";
/** The public notice on wearable data and the AI assistant, which Garmin's terms require. */
export const CONNECTED_DEVICES_NOTICE_URL = "https://theschoemanclinic.com/privacy/connected-devices/";
/** The first wearables wording that names the AI assistant: an earlier "yes" does not cover it. */
export const AI_WEARABLES_CONSENT_VERSION = "2026-12-18";
export const PRIVACY_CONTACT = "info@theschoemanclinic.com";

export const CONSENTS: Record<ConsentType, { title: string; description: string }> = {
  care: {
    title: "Using my information for my care",
    description:
      "The clinic team looking after you uses your details, results and notes to care for you. If you withdraw this, the clinic will contact you to talk it through, as we cannot safely care for you without it.",
  },
  partner_labs: {
    title: "Sharing with partner laboratories",
    description: "Your name, date of birth and the tests ordered are sent to the laboratory that processes your samples, and your results come back to the clinic.",
  },
  wearables: {
    title: "Connecting my wearables",
    description:
      "Clinic Hub reads your daily figures, such as sleep, heart rate and steps, from the Oura, WHOOP or Garmin account you link, and shows them to your clinic team on your record. Your clinic team may also use Clinic Hub's AI assistant, provided by Anthropic, to summarise your record including these figures; your name and contact details are removed first, and a clinician checks everything. You can disconnect at any time. Withdrawing this consent disconnects your wearables and stops these figures going to the AI assistant. Readings already saved stay on your record.",
  },
  environment: {
    title: "Environmental data from my area",
    description:
      "Clinic Hub records daily air quality, pollen, UV and temperature for the area of your postcode (the first half only, such as SW19), using public data services, so your clinic team can consider them alongside your results and wearable readings. Only the area is used, never your address. Withdrawing this stops it straight away and hides the figures from your record.",
  },
  research: {
    title: "Anonymised research",
    description: "Results with your name and details removed may be used to improve care at the clinic. Saying no does not change your care.",
  },
};

export const CONSENT_TYPES = Object.keys(CONSENTS) as ConsentType[];
