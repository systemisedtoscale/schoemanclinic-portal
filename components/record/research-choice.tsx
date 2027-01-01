import { CircleCheck, CircleMinus, CircleX } from "lucide-react";

import { RecordResearchChoice } from "@/components/consents/research-options";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { RESEARCH_OPTIONS, researchChoicesOffered } from "@/lib/consents/research";
import type { ResearchState } from "@/lib/data/consents";
import { formatDate } from "@/lib/format";

/** Whether the patient takes part in research, beside their notes. Undefined: it could not be read. */
export function ResearchChoiceCard({ patientId, research, canRecord, namedOn }: { patientId: string; research: ResearchState | null | undefined; canRecord: boolean; namedOn: boolean }) {
  return (
    <Card id="research-choice" className="scroll-mt-6">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>Research</CardTitle>
          {canRecord ? <RecordResearchChoice patientId={patientId} offered={researchChoicesOffered(namedOn)} /> : null}
        </div>
      </CardHeader>
      <CardContent>
        {research === undefined ? (
          <p className="type-small text-content-muted">The research choice could not be loaded. Refresh the page to try again.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <StatusPill
              tone={research && research.choice !== "none" ? "success" : "neutral"}
              icon={!research ? CircleMinus : research.choice === "none" ? CircleX : CircleCheck}
              label={research ? RESEARCH_OPTIONS[research.choice].title : "Not recorded"}
            />
            <span className="type-small text-content-muted">
              {!research
                ? "The patient has not made a choice, so nothing of theirs is used for research."
                : research.inPerson
                  ? `Told to ${research.recordedBy ?? "a clinician"} in person, ${formatDate(research.changedAt)}.`
                  : `Chosen in the patient's portal, ${formatDate(research.changedAt)}.`}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
