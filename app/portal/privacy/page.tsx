import type { Metadata } from "next";
import { CircleCheck, CircleMinus, CircleX } from "lucide-react";

import { ConsentChoice } from "@/components/consents/consent-form";
import { ResearchChoiceForm } from "@/components/consents/research-options";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusPill } from "@/components/ui/status-pill";
import { CONSENT_TYPES, CONSENTS, PRIVACY_CONTACT, PRIVACY_POLICY_URL } from "@/lib/consents/constants";
import { isEnvironmentOn } from "@/lib/environment/sync";
import { RESEARCH_CHOICES, RESEARCH_INTRO, RESEARCH_OPTIONS } from "@/lib/consents/research";
import { getConsents, getResearchChoice } from "@/lib/data/consents";
import { getPortalPatientId } from "@/lib/data/education";
import { isNamedResearchOn } from "@/lib/env";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Privacy and consent · The Schoeman Clinic" };

/** The patient's consent choices, each change kept with the wording's version. */
export default async function PrivacyPage() {
  const patient = await getPortalPatientId();
  if (!patient) return <EmptyState>Your record is not ready yet.</EmptyState>;
  const namedOn = isNamedResearchOn();
  const [consents, research] = await Promise.all([
    getConsents(patient.id),
    getResearchChoice(patient.id).catch((error: unknown) => {
      // With the three choices on show, a wrong "Not recorded" would mislead. Without them, the card below still works.
      if (namedOn) throw error;
      return null;
    }),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="Privacy and consent"
        title="Privacy and "
        accent="consent"
        description="How the clinic uses your information, and the choices you have made."
      />
      <p className="type-body mb-8 max-w-prose">
        Read the clinic&apos;s{" "}
        <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">
          privacy policy
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        . For a copy of your information, or any question about privacy, email{" "}
        <a href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a>.
      </p>
      <div className="flex flex-col gap-6">
        {CONSENT_TYPES.filter((type) => type !== "environment" || isEnvironmentOn()).map((type) => {
          const current = consents[type];
          // The three choices replace the single consent once their wording is approved and switched on.
          if (type === "research" && namedOn) {
            return (
              <Card key={type}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CardTitle>Research</CardTitle>
                    <StatusPill
                      tone={research && research.choice !== "none" ? "success" : "neutral"}
                      icon={!research ? CircleMinus : research.choice === "none" ? CircleX : CircleCheck}
                      label={research ? RESEARCH_OPTIONS[research.choice].title : "Not recorded"}
                    />
                  </div>
                  <CardDescription>{RESEARCH_INTRO}</CardDescription>
                </CardHeader>
                <CardContent>
                  {research ? (
                    <p className="type-small mb-4 text-content-muted">
                      Last changed {formatDate(research.changedAt)}
                      {research.inPerson ? ", recorded by the clinic when you told them in person" : ""}.
                    </p>
                  ) : null}
                  {patient.canAct ? <ResearchChoiceForm key={research?.changedAt ?? "new"} patientId={patient.id} offered={RESEARCH_CHOICES} current={research?.choice ?? null} /> : null}
                </CardContent>
              </Card>
            );
          }
          return (
            <Card key={type}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CardTitle>{CONSENTS[type].title}</CardTitle>
                  {current ? (
                    current.granted ? (
                      <StatusPill tone="success" icon={CircleCheck} label="Given" />
                    ) : (
                      <StatusPill tone="neutral" icon={CircleX} label="Withdrawn" />
                    )
                  ) : (
                    <StatusPill tone="neutral" icon={CircleMinus} label="Not recorded" />
                  )}
                </div>
                <CardDescription>{CONSENTS[type].description}</CardDescription>
              </CardHeader>
              <CardContent>
                {current ? (
                  <p className="type-small text-content-muted">
                    Last changed {formatDate(current.changedAt)}
                    {type === "research" && research?.inPerson ? ", recorded by the clinic when you told them in person" : ""}.
                  </p>
                ) : null}
                {type === "research" && research?.choice === "named" ? <p className="type-small">You also agreed to named research. Withdrawing this consent ends both.</p> : null}
                {patient.canAct ? <ConsentChoice patientId={patient.id} type={type} granted={current ? current.granted : null} /> : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
