/**
 * The registration form every new patient completes (the clinic's own Semble form, recreated). Change the version
 * whenever the wording of the form or of the consent changes: it is stored with each registration.
 */
export const REGISTRATION_VERSION = "2026-12";

/** The clinic's own pages, linked from the consent. To be confirmed by the clinic as the final addresses. */
export const PRIVACY_NOTICE_URL = "https://theschoemanclinic.com/patient-terms-privacy/";
export const TERMS_URL = "https://theschoemanclinic.com/terms-of-treatment-and-fees/";

/** The choices for Title, from the clinic's December 2026 form. */
export const TITLES = ["Mr", "Mrs", "Ms", "Miss", "Mx", "Dr", "Prof", "Other"] as const;

/** The choices for Gender, from the clinic's December 2026 form. Optional. */
export const GENDERS = ["Woman", "Man", "Non-binary", "Prefer to self-describe", "Prefer not to say"] as const;

/** May the clinic share letters and results with the GP. */
export const GP_SHARING = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "ask", label: "Ask me each time" },
] as const;

/** How did you hear about us: required (Dr Schoeman, 16 December 2026). */
export const HEARD_ABOUT = [
  "Google search",
  "Google ad",
  "Social media",
  "Doctor or health professional referral",
  "Friend or family",
  "Press or podcast",
  "Other",
] as const;

export const DEFAULT_COUNTRY = "United Kingdom";
