import { CONSENT_VERSION, CONSENTS } from "@/lib/consents/constants";

/**
 * The research choice (Dr Schoeman, 31 December 2026). "anonymised" is the long-standing `research` consent,
 * unchanged. "named" also keeps the patient's name, so the clinic can contact them about findings that affect
 * them: it is a separate consent, `research_named`, that nobody has until they choose it. Nothing in Clinic Hub
 * uses named data yet.
 */
export const RESEARCH_CHOICES = ["none", "anonymised", "named"] as const;
export type ResearchChoice = (typeof RESEARCH_CHOICES)[number];

/** DRAFT, awaiting the clinic's legal reviewer: shown only when RESEARCH_NAMED_ENABLED=true (lib/env.ts). Change the version with the wording. */
export const RESEARCH_CHOICE_VERSION = "2027-01-01-research";

export const RESEARCH_INTRO = "Taking part in research is your choice. Saying no does not change your care, and you can change your mind at any time.";

export const RESEARCH_OPTIONS: Record<ResearchChoice, { title: string; description: string }> = {
  none: { title: "No research", description: "Your information is not used for research." },
  // The same promise as the consent patients have agreed to since 2026.
  anonymised: { title: CONSENTS.research.title, description: "Results with your name and details removed may be used to improve care at the clinic." },
  named: {
    title: "Anonymised and named research",
    description: "As above, and the clinic may also use your results with your name attached in its own research, so that it can contact you about findings that affect you.",
  },
};

/** The choices on offer, and the version of the wording they are read in. */
export const researchChoicesOffered = (namedOn: boolean): readonly ResearchChoice[] => (namedOn ? RESEARCH_CHOICES : ["none", "anonymised"]);
export const researchVersion = (namedOn: boolean): string => (namedOn ? RESEARCH_CHOICE_VERSION : CONSENT_VERSION);
