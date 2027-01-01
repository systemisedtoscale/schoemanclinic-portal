import Link from "next/link";

import { EditReferrer } from "@/components/record/check-in-forms";
import { SectionHeader } from "@/components/ui/page-header";
import type { Referrals } from "@/lib/data/referrers";

/** Who referred the patient and whom they have referred (Dr Schoeman, 30 December 2026). Never shown to patients. */
export function ReferrerSection({ patientId, referrals, onForm, canEdit }: { patientId: string; referrals: Referrals | null; onForm: string | null; canEdit: boolean }) {
  return (
    <section aria-labelledby="referrals" className="mb-14 flex flex-col gap-4">
      <SectionHeader id="referrals" title="Who referred " accent="whom" />
      {referrals === null ? (
        <p className="type-small text-content-muted">The referrals could not be loaded. Refresh the page to try again.</p>
      ) : (
        <div className="grid gap-6 rounded-card border border-surface-border bg-surface-raised p-6 sm:grid-cols-2">
          <div className="flex flex-col items-start gap-3">
            <h3 className="type-eyebrow text-content-muted">Referred by</h3>
            <p className="type-body">
              {referrals.by ? <Link href={`/clinic/patients/${referrals.by.id}`}>{referrals.by.name}</Link> : (referrals.source ?? "Not recorded")}
            </p>
            {onForm ? <p className="type-small text-content-muted">On their registration form: {onForm}</p> : null}
            {canEdit ? <EditReferrer patientId={patientId} patient={referrals.by?.clinicRef ?? ""} source={referrals.source ?? ""} /> : null}
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="type-eyebrow text-content-muted">Has referred</h3>
            <p className="type-body">
              {referrals.referred.length === 0 ? "No patients yet" : referrals.referred.length === 1 ? "1 patient" : `${referrals.referred.length} patients`}
            </p>
            {referrals.referred.length ? (
              <ul className="flex flex-col gap-1">
                {referrals.referred.map((p) => (
                  <li key={p.id}>
                    <Link href={`/clinic/patients/${p.id}`}>{p.name}</Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
