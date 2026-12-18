import "server-only";

import { pendingClient } from "@/lib/supabase/pending";
import { OPEN_STATUSES, type TestCategory, type TestProvider, type TestStatus } from "@/lib/specialist-tests/constants";

export type SpecialistTest = {
  id: string;
  patientId: string;
  provider: TestProvider;
  providerName: string | null;
  category: TestCategory;
  testName: string;
  status: TestStatus;
  orderedOn: string;
  kitSentAt: string | null;
  sampleSentAt: string | null;
  resultsAt: string | null;
  reviewedAt: string | null;
  reportDocumentId: string | null;
  notes: string | null;
};

export type OpenSpecialistTest = SpecialistTest & { patientName: string; clinicRef: string | null };

const COLUMNS =
  "id, patient_id, provider, provider_name, category, test_name, status, ordered_on, kit_sent_at, sample_sent_at, results_at, reviewed_at, report_document_id, notes";

type Row = {
  id: string;
  patient_id: string;
  provider: string;
  provider_name: string | null;
  category: string;
  test_name: string;
  status: string;
  ordered_on: string;
  kit_sent_at: string | null;
  sample_sent_at: string | null;
  results_at: string | null;
  reviewed_at: string | null;
  report_document_id: string | null;
  notes: string | null;
};

function toTest(r: Row): SpecialistTest {
  return {
    id: r.id,
    patientId: r.patient_id,
    provider: r.provider as TestProvider,
    providerName: r.provider_name,
    category: r.category as TestCategory,
    testName: r.test_name,
    status: r.status as TestStatus,
    orderedOn: r.ordered_on,
    kitSentAt: r.kit_sent_at,
    sampleSentAt: r.sample_sent_at,
    resultsAt: r.results_at,
    reviewedAt: r.reviewed_at,
    reportDocumentId: r.report_document_id,
    notes: r.notes,
  };
}

/** A patient's specialist tests, newest first. Row-level security limits them to staff who can open the record. */
export async function listSpecialistTests(patientId: string): Promise<SpecialistTest[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("specialist_tests")
    .select(COLUMNS)
    .eq("patient_id", patientId)
    .is("archived_at", null)
    .order("ordered_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load the specialist tests.");
  return (data as Row[]).map(toTest);
}

/** Every test not yet reviewed or cancelled, oldest order first, for the Specialist tests page. */
export async function listOpenSpecialistTests(): Promise<OpenSpecialistTest[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("specialist_tests")
    .select(`${COLUMNS}, patient:patient_profiles(first_name, last_name, clinic_ref)`)
    .in("status", [...OPEN_STATUSES])
    .is("archived_at", null)
    .order("ordered_on", { ascending: true })
    .limit(500);
  if (error) throw new Error("Could not load the specialist tests.");
  type Joined = Row & { patient: { first_name: string; last_name: string; clinic_ref: string | null } | null };
  return (data as unknown as Joined[]).map((r) => ({
    ...toTest(r),
    patientName: r.patient ? `${r.patient.first_name} ${r.patient.last_name}` : "Patient",
    clinicRef: r.patient?.clinic_ref ?? null,
  }));
}
