"use client";

import { useActionState, useState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addSpecialistTest, archiveSpecialistTest, updateSpecialistTest, type SpecialistTestState } from "@/lib/specialist-tests/actions";
import {
  TEST_CATEGORIES,
  TEST_CATEGORY_LABELS,
  TEST_PROVIDER_LABELS,
  TEST_PROVIDERS,
  TEST_STATUS_LABELS,
  TEST_STATUSES,
  TEST_SUGGESTIONS,
  type TestProvider,
  type TestStatus,
} from "@/lib/specialist-tests/constants";

const initial: SpecialistTestState = {};

/** Adds a specialist test to a record: provider, kind, name and the date it was ordered. */
export function AddSpecialistTestForm({ patientId, today }: { patientId: string; today: string }) {
  const [state, action, pending] = useActionState(addSpecialistTest, initial);
  const [provider, setProvider] = useState<TestProvider>("gutmap");
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="patientId" value={patientId} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="st-provider">Provider</Label>
          <Select id="st-provider" name="provider" value={provider} onChange={(e) => setProvider(e.target.value as TestProvider)}>
            {TEST_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {TEST_PROVIDER_LABELS[p]}
              </option>
            ))}
          </Select>
        </div>
        {provider === "other" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="st-provider-name">Provider name</Label>
            <Input id="st-provider-name" name="providerName" required maxLength={120} />
          </div>
        ) : (
          <input type="hidden" name="providerName" value="" />
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="st-category">Kind of test</Label>
          <Select id="st-category" name="category" defaultValue="gut">
            {TEST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {TEST_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="st-name">Test</Label>
          <Input id="st-name" name="testName" required maxLength={160} list="st-suggestions" placeholder="For example GutMap gut microbiome" />
          <datalist id="st-suggestions">
            {TEST_SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="st-ordered">Ordered on</Label>
          <Input id="st-ordered" name="orderedOn" type="date" required defaultValue={today} max={today} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="st-notes">Notes for the team, not shown to the patient (optional)</Label>
        <Textarea id="st-notes" name="notes" maxLength={1000} className="min-h-16" placeholder="For example the kit or courier reference" />
      </div>
      <FormMessage state={state} />
      <div>
        <Button type="submit" loading={pending}>
          Add test
        </Button>
      </div>
    </form>
  );
}

/** Moves a test on, links its report and keeps the team's notes. Only a doctor can choose Reviewed. */
export function UpdateSpecialistTestForm({
  testId,
  patientId,
  status,
  reportDocumentId,
  notes,
  reports,
  isDoctor,
}: {
  testId: string;
  patientId: string;
  status: TestStatus;
  reportDocumentId: string | null;
  notes: string | null;
  reports: { id: string; label: string }[];
  isDoctor: boolean;
}) {
  const [state, action, pending] = useActionState(updateSpecialistTest, initial);
  const statuses = TEST_STATUSES.filter((s) => s !== "reviewed" || isDoctor || status === "reviewed");
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="testId" value={testId} />
      <input type="hidden" name="patientId" value={patientId} />
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`st-status-${testId}`}>Where it is</Label>
          <Select id={`st-status-${testId}`} name="status" defaultValue={status}>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {TEST_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`st-report-${testId}`}>Report</Label>
          <Select id={`st-report-${testId}`} name="reportDocumentId" defaultValue={reportDocumentId ?? ""}>
            <option value="">{reports.length ? "Not linked yet" : "No specialist test report on the record yet"}</option>
            {reports.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`st-notes-${testId}`}>Notes for the team</Label>
        <Textarea id={`st-notes-${testId}`} name="notes" defaultValue={notes ?? ""} maxLength={1000} className="min-h-12" />
      </div>
      <FormMessage state={state} />
      <div>
        <Button type="submit" size="sm" variant="outline" loading={pending}>
          Save
        </Button>
      </div>
    </form>
  );
}

export function ArchiveSpecialistTestButton({ testId, patientId, name }: { testId: string; patientId: string; name: string }) {
  const [state, action, pending] = useActionState(archiveSpecialistTest, initial);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="testId" value={testId} />
      <input type="hidden" name="patientId" value={patientId} />
      <ConfirmButton
        size="sm"
        variant="destructive"
        loading={pending}
        confirmTitle={`Archive ${name}?`}
        confirmText="Use this for a test added by mistake. It leaves the record and the Specialist tests list; the activity log keeps it."
        confirmLabel="Archive"
      >
        Archive
      </ConfirmButton>
      <FormMessage state={state} />
    </form>
  );
}
