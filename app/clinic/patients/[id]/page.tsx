import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CalendarPlus, ChartLine, FlaskConical, Lock, Mail, Microscope, Pill, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { z } from "zod";

import { AssignCourseForm, UnassignButton } from "@/components/education/forms";
import { AppointmentsTable } from "@/components/booking/appointments-table";
import { CancelAppointmentButton } from "@/components/booking/book-slot";
import { DraftForm, NewNoteForm } from "@/components/notes/note-forms";
import { prefillFromQuestionnaire } from "@/lib/notes/prefill";
import { CheckRecordingButton, Recorder } from "@/components/recordings/recorder";
import { RELATIONSHIP_LABELS } from "@/lib/patients/care-team-labels";
import { PatientContactForm } from "@/components/patients/contact-form";
import { RemoveGuardianButton } from "@/components/patients/guardian-forms";
import { FormList } from "@/components/forms/form-list";
import { CheckInsSection } from "@/components/record/check-ins";
import { ReferralPrompts } from "@/components/record/referral-prompts";
import { ResearchChoiceCard } from "@/components/record/research-choice";
import { ReferrerSection } from "@/components/record/referrer";
import { RecordQuickActions } from "@/components/record/quick-actions";
import { QuickBrief, type Brief } from "@/components/record/quick-brief";
import { RecordTabs } from "@/components/record/record-tabs";
import { CancelPaymentButton, RequestPaymentForm } from "@/components/billing/forms";
import { SendToContactForm } from "@/components/contacts/forms";
import { listCharges } from "@/lib/data/charges";
import { listContactSends, sendableContacts } from "@/lib/data/contacts";
import { LettersSection, isLetterFolder } from "@/components/record/letters-section";
import { listLetters } from "@/lib/data/letters";
import { isNamedResearchOn, isStripeConfigured } from "@/lib/env";
import { listStripeProducts } from "@/lib/stripe/products";
import { SpecialistTestsSection } from "@/components/specialist-tests/section";
import { listSpecialistTests } from "@/lib/data/specialist-tests";
import { AWAITING_STATUSES } from "@/lib/specialist-tests/constants";
import { ClinicalSummarySection, ConsentsSection, DocumentsSection, QuestionsSection, SafeguardingSection, SpecialistReportsSection } from "@/components/record/record-sections";
import { OrdersTable } from "@/components/orders/parts";
import { RecordOrderForm, UpdateOrderForm } from "@/components/supply-orders/forms";
import { SupplyOrderList } from "@/components/supply-orders/order-list";
import { listSupplyOrders, listSuppliers } from "@/lib/data/supply-orders";
import { ReadingsTable } from "@/components/wearables/readings-table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { AlertBar } from "@/components/ui/alert-bar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { RegistrationPanel, RegistrationSummary } from "@/components/registration/registration-panel";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { hasAnyOption, OPTION_CHECKS, type TreatmentOptions } from "@/lib/notes/options";
import { getNoteAppointments, getUpcomingAppointments } from "@/lib/data/appointments";
import { listPatientOrders } from "@/lib/data/orders";
import { GUTMAP_ORDER_URL } from "@/lib/orders/constants";
import { getPatientReports } from "@/lib/data/results";
import { getPatientAssignments, getReadings, listCourses } from "@/lib/data/education";
import { listCheckIns } from "@/lib/data/check-ins";
import { getReferrals } from "@/lib/data/referrers";
import { getConsents, getResearchChoice } from "@/lib/data/consents";
import { listReferralPrompts } from "@/lib/data/referral-prompts";
import { listDocuments } from "@/lib/data/documents";
import { getPatientContact } from "@/lib/data/patient-contact";
import { getPatientTimeline } from "@/lib/data/timeline";
import { listSignatures } from "@/lib/data/signatures";
import { AskBox } from "@/components/ai/ask-box";
import { RecordFlagsPanel } from "@/components/flags/record-flags-panel";
import { RecordReview } from "@/components/trends/record-review";
import { getPatientFlags } from "@/lib/data/flags";
import { TrendRow } from "@/components/trends/trend-parts";
import { getLatestReview } from "@/lib/data/record-review";
import { flaggedTrends, getPatientTrends } from "@/lib/data/trends";
import { isAssistantOn } from "@/lib/ai/claude";
import { highLevels } from "@/lib/environment/levels";
import { pendingClient } from "@/lib/supabase/pending";
import { getCatalogue } from "@/lib/data/prescriptions";
import { listForms, submitterLabels } from "@/lib/data/forms";
import { getClinicalSummary, getGuardians, getMyStaffId, getPatientRecord, getRecordings, getSafeguardingAlerts } from "@/lib/data/patient-record";
import { getRegistration } from "@/lib/data/registration";
import { listQuestions } from "@/lib/data/questions";
import { todayInLondon } from "@/lib/calendar/time";
import { isTranscriptionConfigured } from "@/lib/env";
import { RELATIONSHIP_LABELS as GUARDIAN_LABELS } from "@/lib/invitations/constants";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

type SignedNoteRow = NonNullable<Awaited<ReturnType<typeof getPatientRecord>>>["notes"][number];

export const metadata: Metadata = { title: "Patient · The Schoeman Clinic" };

function dateTime(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  }).format(new Date(value));
}

/** The treatment-option confirmations on a signed note: each one said in words, ticked or not. */
function NoteOptions({ options }: { options: TreatmentOptions }) {
  if (!hasAnyOption(options)) return <p className="type-small mt-4 text-content-muted">No treatment options were recorded on this note.</p>;
  return (
    <div className="mt-4 border-t border-surface-border pt-4">
      <h4 className="type-eyebrow mb-2 text-content-muted">Treatment options</h4>
      <ul className="type-small flex flex-col gap-1">
        {OPTION_CHECKS.map(([key, , label]) => (
          <li key={key}>
            {options[key] ? "Yes" : "No"}: {label}
          </li>
        ))}
      </ul>
      {options.optionsOffered ? <p className="type-small mt-2 whitespace-pre-wrap">Options offered: {options.optionsOffered}</p> : null}
    </div>
  );
}

/** A signed note, final and read only. */
function SignedNote({ note }: { note: SignedNoteRow }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{note.title}</CardTitle>
          <Badge variant="neutral">
            <Lock className="size-3" aria-hidden /> Signed, final
          </Badge>
          {note.source === "recording" ? <Badge variant="neutral">From a recording</Badge> : null}
        </div>
        <div className="type-small text-content-muted">
          {note.authorName} · signed {note.signedAt ? dateTime(note.signedAt) : ""}
        </div>
      </CardHeader>
      <CardContent>
        <p className="type-body whitespace-pre-wrap">{note.body}</p>
        <NoteOptions options={note.options} />
      </CardContent>
    </Card>
  );
}

// Asking about the record can take up to a minute.
export const maxDuration = 120;

/** A patient's record for the clinic: who looks after them, and their clinical notes. */
export default async function PatientRecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ booked?: string; add?: string; tab?: string; letters?: string }>;
}) {
  const { id } = await params;
  const { booked, add, tab, letters: lettersFolder } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");

  const record = await getPatientRecord(id);
  if (!record) notFound();

  // Opening a patient's record is written to the activity log. If it cannot be written the record
  // is not shown: the clinic needs the log to be complete for CQC.
  const supabase = await createClient();
  const logged = await supabase.rpc("log_record_view", { _patient: record.id, _entity: "patient_profiles" });
  if (logged.error) throw new Error("Could not write to the activity log.");

  const canWrite = user.roles.some((role) => role === "doctor" || role === "nurse" || role === "health_coach");
  const isDoctor = user.roles.includes("doctor");
  const canManageDocuments = user.roles.some((role) => role === "doctor" || role === "nurse" || role === "pa");
  const lettersRead = await listLetters(record.id).then(
    (rows) => ({ rows, failed: false }),
    () => ({ rows: [], failed: true }),
  );
  const consultationLetters = lettersRead.rows;
  const lettersFailed = lettersRead.failed;
  const today = todayInLondon();
  const myStaffId = canWrite ? await getMyStaffId(user.id) : null;
  const canOrder = user.roles.some((role) => role === "doctor" || role === "pa");
  const canAddResults = user.roles.some((role) => role === "doctor" || role === "pa" || role === "nurse");
  const canManageTests = user.roles.some((role) => role === "doctor" || role === "nurse" || role === "pa" || role === "admin");
  const specialistTests = await listSpecialistTests(record.id);
  const awaitedTests = specialistTests.filter((t) => AWAITING_STATUSES.includes(t.status));
  const [reports, orders, assignments, library, readings, appointments, summary, documents, questions, safeguarding, consents, medicineList, forms, registration] = await Promise.all([
    getPatientReports(record.id),
    canOrder ? listPatientOrders(record.id) : Promise.resolve([]),
    getPatientAssignments(record.id),
    listCourses(),
    getReadings(record.id, 30),
    getUpcomingAppointments(record.id),
    getClinicalSummary(record.id),
    listDocuments(record.id, { sharedOnly: false }),
    listQuestions({ patientId: record.id, open: true }),
    getSafeguardingAlerts(record.id),
    getConsents(record.id),
    isDoctor ? getCatalogue() : Promise.resolve([]),
    listForms(id),
    getRegistration(id),
  ]);
  const formSubmitters = await submitterLabels(record.id, forms);
  const identityChecker = registration?.identityCheckedBy
    ? ((await supabase.rpc("get_staff_directory")).data ?? []).find((person) => person.profile_id === registration.identityCheckedBy)?.full_name ?? null
    : null;
  const canCheckIdentity = user.roles.some((role) => role === "pa" || role === "admin");
  const assignable = library.filter((course) => course.published && !assignments.some((a) => a.courseId === course.id));
  const recordings = await getRecordings(record.id);
  const canRecord = canWrite && Boolean(myStaffId) && isTranscriptionConfigured();
  const RECORDING_STATUS = { uploading: "Upload did not finish; record again", transcribing: "Being transcribed", transcribed: "Transcript in notes", failed: "Transcription failed" } as const;
  const managesGuardians = user.roles.some((role) => role === "pa" || role === "admin");
  const editsContact = user.roles.includes("pa");
  const contact = editsContact ? await getPatientContact(record.id) : null;
  const guardians = managesGuardians ? await getGuardians(record.id) : [];
  // Doctors, PAs and admins track orders sent (admins too, as the admin overview links here).
  const canTrack = canOrder || user.roles.includes("admin");
  const [supplyOrders, suppliers] = await Promise.all([canTrack ? listSupplyOrders(record.id) : Promise.resolve([]), canTrack ? listSuppliers() : Promise.resolve([])]);
  const [timeline, signatures, environmentRows, trends, review, recordFlags] = await Promise.all([
    getPatientTimeline(record.id),
    listSignatures(record.id),
    pendingClient().then((client) => client.rpc("patient_environment", { _patient: record.id, _days: 14 })),
    // A failed results read should not take down the whole record.
    getPatientTrends(record.id).catch(() => []),
    isDoctor ? getLatestReview(record.id, myStaffId) : Promise.resolve(null),
    getPatientFlags(record.id),
  ]);
  // Neither should take down the whole record if it cannot be read.
  const [checkIns, referrals] = await Promise.all([listCheckIns(record.id).catch(() => null), getReferrals(record.id).catch(() => null)]);
  const [referralPrompts, research] = await Promise.all([isDoctor ? listReferralPrompts(record.id).catch(() => []) : Promise.resolve([]), getResearchChoice(record.id).catch(() => undefined)]);
  const flagged = flaggedTrends(trends);
  const environment = environmentRows.data ?? [];
  // Paid blood tests with no results yet: shown at the top so nobody misses them.
  const awaited = orders.filter((o) => o.status === "paid" || o.status === "sample_taken");
  const drafts = record.notes.filter((note) => note.status === "draft");
  // A first note starts from what the patient said in the questionnaire; the doctor checks and signs.
  const questionnaireForm = forms.find((f) => (f.kind as string) === "questionnaire");
  const firstNotePrefill = record.notes.length === 0 && questionnaireForm ? prefillFromQuestionnaire(questionnaireForm.answers) : {};
  const firstNoteDate = questionnaireForm ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }).format(new Date(questionnaireForm.submittedAt)) : "";
  // For the note form: appointments to link a note to (today's chosen for a new note), and shortcuts.
  const noteAppointments = canWrite && myStaffId ? await getNoteAppointments(record.id) : [];
  const todaysAppointment = noteAppointments.find((a) => todayInLondon(new Date(a.startsAt)) === today)?.id ?? null;
  const noteShortcuts = { orderLabs: canOrder, book: true, prescribe: isDoctor };
  const noteChoices = noteAppointments.map(({ id, label }) => ({ id, label }));

  // Sending a letter or document to a contact (doctors and PAs), and payment requests (doctors, PAs, admins).
  const canSend = user.roles.some((role) => role === "doctor" || role === "pa");
  const canBill = user.roles.some((role) => role === "doctor" || role === "pa" || role === "admin");
  const [sendContacts, sendLetters, contactSends, charges, products, billAppointments] = await Promise.all([
    canSend ? sendableContacts() : Promise.resolve([]),
    canSend ? listLetters(record.id).catch(() => []) : Promise.resolve([]),
    canSend ? listContactSends(record.id) : Promise.resolve([]),
    canBill ? listCharges(record.id) : Promise.resolve([]),
    canBill && isStripeConfigured() ? listStripeProducts().catch(() => null) : Promise.resolve(null),
    canBill ? (noteAppointments.length ? Promise.resolve(noteAppointments) : getNoteAppointments(record.id)) : Promise.resolve([]),
  ]);
  const sendableDocuments = documents.filter((d) => d.kind !== "lab_report").map((d) => ({ id: d.id, label: `${d.title} (${formatDate(d.createdAt)})` }));
  const signedLetters = sendLetters.filter((l) => l.status === "signed").map((l) => ({ id: l.id, label: `${l.title}${l.kind === "referral" && l.recipientName ? `, to ${l.recipientName}` : ""} (${formatDate(l.letterDate)})` }));
  const CHARGE_WORDS = { draft: "Not sent", sent: "Waiting for payment", paid: "Paid", cancelled: "Cancelled", expired: "Link expired" } as const;
  const signed = record.notes.filter((note) => note.status === "signed");

  // The header and the quick brief, from what is already loaded.
  const SEX_WORDS: Record<string, string> = { F: "female", M: "male", f: "female", m: "male" };
  const sexWord = record.sex ? (SEX_WORDS[record.sex] ?? record.sex) : null;
  const age = ageOn(record.dateOfBirth, today);
  const primary = record.careTeam.find((m) => m.relationship === "primary_doctor")?.name ?? null;
  const lastNote = signed[0] ?? null;
  const sinceNote = lastNote?.signedAt ?? null;
  const newReports = reports.filter((r) => !sinceNote || r.receivedAt > sinceNote);
  const outOfRange = newReports.reduce((n, r) => n + r.outOfRangeCount, 0);
  const withoutLink = appointments.find((a) => a.missingLink);
  const nextAppointment = appointments.find((a) => a.startsAt > new Date().toISOString() && a.status !== "cancelled");
  const activeMeds = summary.medications.filter((m) => m.status === "active");
  const startedSince = sinceNote ? activeMeds.filter((m) => m.startDate > sinceNote.slice(0, 10)) : [];
  const newFlags = recordFlags.filter((f) => f.status === "new").length;
  const brief: Brief = {
    lastNote: lastNote
      ? { title: lastNote.title, signedAt: lastNote.signedAt ?? lastNote.updatedAt, author: lastNote.authorName, lines: excerptOf(lastNote.body) }
      : null,
    changes: [
      newReports.length ? `${newReports.length} new lab ${newReports.length === 1 ? "report" : "reports"}${outOfRange ? `, ${outOfRange} ${outOfRange === 1 ? "result" : "results"} out of range` : ""}.` : null,
      startedSince.length ? { text: `${startedSince.length} ${startedSince.length === 1 ? "medicine" : "medicines"} started since:`, items: startedSince.map((m) => m.name), more: { href: "#medications", label: "Medicines and supplements" } } : null,
      awaited.length ? `${awaited.length} paid blood ${awaited.length === 1 ? "test" : "tests"} waiting for results.` : null,
      awaitedTests.length ? { text: `${awaitedTests.length} specialist ${awaitedTests.length === 1 ? "test" : "tests"} waiting for results:`, items: awaitedTests.map((t) => t.testName) } : null,
      questions.length ? `${questions.length} open ${questions.length === 1 ? "question" : "questions"} from the patient.` : null,
      newFlags ? `${newFlags} new ${newFlags === 1 ? "thing" : "things"} spotted by Clinic Hub.` : null,
      drafts.length ? `${drafts.length} draft ${drafts.length === 1 ? "note" : "notes"} not yet signed.` : null,
      nextAppointment ? `Next appointment: ${formatDate(nextAppointment.startsAt)}, ${nextAppointment.type}.` : "No appointment booked.",
    ].filter((c) => c !== null).map((c) => (typeof c === "string" ? { text: c } : c)),
  };

  return (
    <>
      <Link href="/clinic/patients" className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        All patients
      </Link>
      <PageHeader
        eyebrow={record.clinicRef}
        title={`${record.name} `}
        accent="record"
        description={[
          `${age} years${sexWord ? `, ${sexWord}` : ""}. Born ${formatDate(record.dateOfBirth)}.`,
          primary ? `Doctor: ${primary}.` : null,
          `Patient since ${formatDate(record.since)}.`,
          `Care team: ${record.careTeam.length ? record.careTeam.map((m) => `${m.name} (${RELATIONSHIP_LABELS[m.relationship]})`).join(", ") : "nobody yet"}.`,
          summary.allergies.length ? `Allergies: ${summary.allergies.map((a) => a.substance).join(", ")}.` : "No allergies recorded.",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href={`/clinic/patients/${record.id}/book`}>
              <CalendarPlus aria-hidden />
              Book
            </Link>
          </Button>
          {isDoctor ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/clinic/patients/${record.id}?add=medicine`}>
                <Pill aria-hidden />
                Add medicine
              </Link>
            </Button>
          ) : null}
          {canAddResults ? (
            <Button asChild size="sm" variant="outline">
              <Link href="/clinic/results/new">
                <FlaskConical aria-hidden />
                Add results
              </Link>
            </Button>
          ) : null}
          {canManageTests ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/clinic/patients/${record.id}?tab=results#specialist-tests`}>
                <Microscope aria-hidden />
                Specialist tests
              </Link>
            </Button>
          ) : null}
          <Button asChild size="sm" variant="outline">
            <Link href={`/clinic/patients/${record.id}/dashboard`}>
              <ChartLine aria-hidden />
              Health report
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/clinic/patient-messages/${record.id}`}>
              <Mail aria-hidden />
              Conversation
            </Link>
          </Button>
        </div>
      </PageHeader>

      {awaited.length > 0 ? (
        <AlertBar
          tone="warning"
          icon={FlaskConical}
          lead={awaited.length === 1 ? "One blood test is waiting for results." : `${awaited.length} blood tests are waiting for results.`}
          action={<a href="#bloods" className="type-small">See blood tests</a>}
          className="mb-6"
        >
          Paid: {awaited.map((o) => o.panelName).join(", ")}.
        </AlertBar>
      ) : null}

      {withoutLink ? (
        <AlertBar
          tone="warning"
          icon={Video}
          lead={`The video appointment on ${formatDate(withoutLink.startsAt)} has no joining link yet.`}
          action={<Link href={`/clinic/diary/${withoutLink.id}`} className="type-small">Open the booking</Link>}
          className="mb-6"
        >
          The clinician&apos;s Google Calendar may not be connected.
        </AlertBar>
      ) : null}

      {booked ? (
        <div className="mb-6">
          <Alert variant="success">
            <AlertDescription>
              {booked === "told" ? "Appointment booked, and the patient has been sent a confirmation." : "Appointment booked. The patient could not be messaged, so please let them know."}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <RecordQuickActions
        patientId={record.id}
        today={today}
        listNames={medicineList.map((m) => m.name)}
        canNote={canWrite && Boolean(myStaffId)}
        canRecord={canRecord}
        canAllergy={canWrite}
        canPrescribe={isDoctor}
        canDiagnose={isDoctor}
        openFirst={add === "medicine" && isDoctor ? "medicine" : null}
        current={summary.medications.filter((m) => m.status === "active").map((m) => m.name)}
        allergies={summary.allergies.map((a) => a.substance)}
      />

      <SafeguardingSection patientId={record.id} alerts={safeguarding} today={today} canEdit={isDoctor} />

      <RecordTabs
        initial={tab ?? "overview"}
        tabs={[
          {
            key: "overview",
            label: "Overview",
            content: (
              <>
                <QuickBrief brief={brief} />
                <LettersSection patientId={record.id} folder={isLetterFolder(lettersFolder) ? lettersFolder : "consultation"} letters={consultationLetters} lettersFailed={lettersFailed} documents={documents} canManage={canManageDocuments} />
      <section aria-labelledby="over-time" className="mb-14 flex flex-col gap-5">
        <SectionHeader id="over-time" title="Over " accent="time">
          <span className="flex items-center gap-4">
            <Link href={`/clinic/patients/${record.id}/dashboard`} className="type-button-label text-content no-underline">
              Summary dashboard
            </Link>
            <Link href={`/clinic/patients/${record.id}/trends`} className="type-button-label text-content no-underline">
              All trends ({trends.length})
            </Link>
            <Link href={`/clinic/patients/${record.id}/trends#compare`} className="type-button-label text-content no-underline">
              Compare markers
            </Link>
            <Link href={`/clinic/patients/${record.id}/timeline`} className="type-button-label text-content no-underline">
              Timeline
            </Link>
          </span>
        </SectionHeader>
        <RecordFlagsPanel flags={recordFlags} canMark={canWrite} />
        {trends.length === 0 ? (
          <EmptyState>No results yet. Each marker&apos;s line across the years will appear here.</EmptyState>
        ) : flagged.length === 0 ? (
          <p className="type-small text-content-muted">
            {trends.length} {trends.length === 1 ? "marker" : "markers"} on record. None is out of range, drifting or close to the edge of its range.
          </p>
        ) : (
          <>
            <p className="type-small text-content-muted">
              {flagged.length} of {trends.length} {flagged.length === 1 ? "marker needs" : "markers need"} a look: out of range now or more than once, changing steadily over the years (even inside the range), or close to the edge.
            </p>
            <ul className="flex flex-col divide-y divide-surface-border">
              {flagged.slice(0, 5).map((t) => (
                <TrendRow key={t.markerId} trend={t} href={`/clinic/patients/${record.id}/trends/${t.markerId}`} />
              ))}
            </ul>
            {flagged.length > 5 ? (
              <p className="type-small">
                <Link href={`/clinic/patients/${record.id}/trends`}>See all {flagged.length} that need a look</Link>
              </p>
            ) : null}
          </>
        )}
        {isDoctor ? (
          <div className="mt-2 flex flex-col gap-3 border-t border-surface-border pt-4">
            <h3 className="type-card-title">Worth a closer look</h3>
            <RecordReview patientId={record.id} review={review} assistantOn={isAssistantOn()} compact />
          </div>
        ) : null}
      </section>
      <ClinicalSummarySection
        patientId={record.id}
        allergies={summary.allergies}
        diagnoses={summary.diagnoses}
        medications={summary.medications}
        canAddAllergy={canWrite}
        canDiagnose={isDoctor}
        canPrescribe={isDoctor}
        listNames={medicineList.map((m) => m.name)}
        today={today}
      />
      <ReferrerSection
        patientId={record.id}
        referrals={referrals}
        onForm={registration?.referredBy ?? registration?.heardAbout ?? null}
        canEdit={user.roles.some((role) => role === "doctor" || role === "pa" || role === "admin")}
      />
      {isAssistantOn() && canWrite ? (
        <section aria-labelledby="ask" className="mb-14 flex flex-col gap-5">
          <SectionHeader id="ask" title="Ask the " accent="record" />
          <AskBox mode="record" patientId={record.id} placeholder="How have their results changed since the last appointment, and what did we agree?" />
        </section>
      ) : null}

              </>
            ),
          },
          {
            key: "notes",
            label: "Notes",
            content: (
              <>
      <section aria-labelledby="notes" className="mb-12 flex flex-col gap-6">
        <SectionHeader id="notes" title="Clinical " accent="notes" />
        <RecordFlagsPanel flags={recordFlags} canMark={canWrite} />

        {canRecord ? (
          <Card id="record-call" tabIndex={-1} className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Record a call</CardTitle>
            </CardHeader>
            <CardContent>
              <Recorder patientId={record.id} />
            </CardContent>
          </Card>
        ) : null}

        {recordings.some((r) => r.status !== "transcribed") ? (
          <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
            {recordings
              .filter((r) => r.status !== "transcribed")
              .map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
                  <span>
                    Call recorded {dateTime(r.createdAt)}
                    <span className="type-small text-content-muted"> · {RECORDING_STATUS[r.status]}</span>
                  </span>
                  {r.recordedBy === myStaffId && r.status !== "uploading" ? (
                    <CheckRecordingButton recordingId={r.id} patientId={record.id} failed={r.status === "failed"} />
                  ) : null}
                </li>
              ))}
          </ul>
        ) : null}

        {canWrite && myStaffId ? (
          <Card id="write-note" className="scroll-mt-6">
            <CardHeader>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <CardTitle>New consultation note</CardTitle>
                <span className="type-small text-content-muted">
                  Writing for {record.name}
                  {record.sex ? ` · ${({ F: "female", M: "male", f: "female", m: "male" } as Record<string, string>)[record.sex] ?? record.sex}` : ""}
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <NewNoteForm patientId={record.id} sex={record.sex} appointments={noteChoices} defaultAppointmentId={todaysAppointment} shortcuts={noteShortcuts} today={today} prefill={firstNotePrefill} prefillNote={Object.keys(firstNotePrefill).length ? `Filled in from the medical history questionnaire the patient sent on ${firstNoteDate}. It is what they said, not a finding: check it with them and correct it before you sign.` : undefined} />
            </CardContent>
          </Card>
        ) : null}

        <ResearchChoiceCard patientId={record.id} research={research} canRecord={canWrite} namedOn={isNamedResearchOn()} />

        <CheckInsSection patientId={record.id} checkIns={checkIns} canWrite={canWrite} />

        <ReferralPrompts patientId={record.id} prompts={referralPrompts} />

        {drafts.map((note) => (
          <Card key={note.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{note.title}</CardTitle>
                <Badge variant="outline">Draft</Badge>
                {note.source === "recording" ? <Badge variant="neutral">From a recording</Badge> : null}
              </div>
              <div className="type-small text-content-muted">
                {note.authorName} · last saved {dateTime(note.updatedAt)}
              </div>
            </CardHeader>
            <CardContent>
              {note.authorId === myStaffId ? (
                <DraftForm
                  canFill={canWrite}
                  sex={record.sex}
                  patientId={record.id}
                  noteId={note.id}
                  title={note.title}
                  body={note.body}
                  options={note.options}
                  sections={note.sections}
                  appointments={noteChoices}
                  appointmentId={note.appointmentId}
                  shortcuts={noteShortcuts}
                  today={today}
                />
              ) : (
                <p className="type-body whitespace-pre-wrap">{note.body}</p>
              )}
            </CardContent>
          </Card>
        ))}

        {signed.length === 0 && drafts.length === 0 ? <EmptyState>No notes yet.</EmptyState> : null}

        {signed.slice(0, 3).map((note) => (
          <SignedNote key={note.id} note={note} />
        ))}
        {signed.length > 3 ? (
          <details className="rounded-card border border-surface-border bg-surface-raised">
            <summary className="type-body cursor-pointer px-4 py-3">Earlier notes ({signed.length - 3})</summary>
            <div className="flex flex-col gap-6 border-t border-surface-border p-4">
              {signed.slice(3).map((note) => (
                <SignedNote key={note.id} note={note} />
              ))}
            </div>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="letters" className="mb-12">
        <SectionHeader id="letters" title="Consultation " accent="letters">
          <Link href={`/clinic/patients/${record.id}/letters`} className="type-button-label text-content no-underline">
            Open letters
          </Link>
        </SectionHeader>
      </section>

              </>
            ),
          },
          {
            key: "results",
            label: "Results",
            content: (
              <>
      <section aria-labelledby="lab-results" className="mb-14 flex flex-col gap-5">
        <SectionHeader id="lab-results" title="Lab " accent="results">
          {isDoctor && reports.some((r) => r.signed || r.releasedAt) ? (
            <a href={`/clinic/patients/${record.id}/results-pdf`} className="type-button-label text-content no-underline">
              Export all as PDF
            </a>
          ) : null}
        </SectionHeader>
        {reports.length === 0 ? (
          <EmptyState>No lab results yet.</EmptyState>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border">
            {reports.map((report) => (
              <li key={report.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/clinic/results/${report.id}`} className="text-content underline underline-offset-2">
                  {report.sampleDate ? formatDate(report.sampleDate) : "No sample date"} · {report.labName ?? "Lab results"}
                </Link>
                <span className="type-small text-content-muted">
                  {report.resultCount} {report.resultCount === 1 ? "result" : "results"}
                  {report.outOfRangeCount > 0 ? ` · ${report.outOfRangeCount} out of range` : ""}
                  {" · "}
                  {report.releasedAt ? `Released ${formatDate(report.releasedAt)}` : report.signed ? "Signed off, not released" : "Awaiting review"}
                  {isDoctor && (report.signed || report.releasedAt) ? (
                    <>
                      {" · "}
                      <a href={`/clinic/patients/${record.id}/results-pdf?report=${report.id}`} aria-label={`Export results from ${report.sampleDate ? formatDate(report.sampleDate) : "this report"} as PDF`}>
                        PDF
                      </a>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SpecialistTestsSection patientId={record.id} tests={specialistTests} documents={documents} canManage={canManageTests} isDoctor={isDoctor} today={today} />
      <SpecialistReportsSection patientId={record.id} documents={documents} canManage={canManageDocuments} />
      {canOrder ? (
        <section aria-labelledby="bloods" className="mb-14 flex flex-col gap-5">
          <SectionHeader id="bloods" title="Blood " accent="tests">
            <span className="flex items-center gap-4">
              <a href={GUTMAP_ORDER_URL} target="_blank" rel="noopener noreferrer" className="type-button-label text-content no-underline">
                Order GutMap<span className="sr-only"> (opens their site in a new tab)</span>
              </a>
              <Link href={`/clinic/patients/${record.id}/order`} className="type-button-label text-content no-underline">
                Order bloods
              </Link>
            </span>
          </SectionHeader>
          {orders.length === 0 ? <EmptyState>No blood tests ordered.</EmptyState> : <OrdersTable rows={orders} showPatient={false} />}
        </section>
      ) : null}

              </>
            ),
          },
          {
            key: "wearables",
            label: "Wearables",
            content: (
              <>
        <section aria-labelledby="wearables" className="mb-14 flex flex-col gap-5">
          <SectionHeader id="wearables" title="Wearable " accent="readings" />
          {readings.length === 0 ? <EmptyState>The patient has not added any readings.</EmptyState> : <ReadingsTable readings={readings} />}
          {/* Reserved for continuous glucose monitors (Dr Schoeman, 29 December 2026): no device is connected yet. */}
          <div className="rounded-card border border-surface-border bg-surface-raised p-5">
            <p className="type-eyebrow text-content-muted">Continuous glucose monitor</p>
            <p className="type-body mt-2">Not connected yet. The clinic has chosen Lingo first, then FreeStyle Libre. Once their maker, Abbott, gives access, glucose readings will appear here beside the patient&rsquo;s other results.</p>
          </div>
        </section>
      {environment.length > 0 ? (
        <section aria-labelledby="environment" className="mb-14 flex flex-col gap-5">
          <SectionHeader id="environment" title="Where they " accent="live" />
          <p className="type-small text-content-muted">Daily figures for postcode area {environment[0]!.outcode}, from Open-Meteo (Copernicus). The patient agreed to this.</p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead>PM2.5</TableHead>
                <TableHead>NO₂</TableHead>
                <TableHead>Ozone</TableHead>
                <TableHead>Grass pollen</TableHead>
                <TableHead>Birch pollen</TableHead>
                <TableHead>UV</TableHead>
                <TableHead>Max / min °C</TableHead>
                <TableHead>High today</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {environment.map((e) => (
                <TableRow key={e.day}>
                  <TableCell>{formatDate(e.day)}</TableCell>
                  <TableCell className="tabular-nums">{e.pm2_5 ?? "–"}</TableCell>
                  <TableCell className="tabular-nums">{e.no2 ?? "–"}</TableCell>
                  <TableCell className="tabular-nums">{e.ozone ?? "–"}</TableCell>
                  <TableCell className="tabular-nums">{e.grass_pollen ?? "–"}</TableCell>
                  <TableCell className="tabular-nums">{e.birch_pollen ?? "–"}</TableCell>
                  <TableCell className="tabular-nums">{e.uv_max ?? "–"}</TableCell>
                  <TableCell className="tabular-nums">
                    {e.temp_max ?? "–"} / {e.temp_min ?? "–"}
                  </TableCell>
                  <TableCell className="type-small">{highLevels(e).words.join(", ") || "–"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="type-small text-content-muted">Air in micrograms per cubic metre, pollen in grains per cubic metre. High: PM2.5 36+, PM10 51+, ozone 101+ (UK Daily Air Quality Index), grass pollen 50+, birch pollen 80+ (Met Office).</p>
        </section>
      ) : null}

              </>
            ),
          },
          {
            key: "plan",
            label: "Plan",
            content: (
              <>
      <section aria-labelledby="education" className="mb-14 flex flex-col gap-5">
        <SectionHeader id="education" title="Education " accent="courses" />
        {assignments.length === 0 ? (
          <EmptyState>No courses on their portal yet.</EmptyState>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
            {assignments.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span>
                  {a.title}
                  {a.published ? null : <span className="type-small text-content-muted"> · draft, not visible yet</span>}
                  {a.published && a.total > 0 ? (
                    <span className="type-small text-content-muted tabular-nums">
                      {" "}
                      · {a.completed} of {a.total} {a.total === 1 ? "lesson" : "lessons"} complete
                    </span>
                  ) : null}
                </span>
                <UnassignButton patientId={record.id} assignmentId={a.id} title={a.title} />
              </li>
            ))}
          </ul>
        )}
        <AssignCourseForm patientId={record.id} courses={assignable.map((c) => ({ id: c.id, title: c.title }))} />
      </section>

              </>
            ),
          },
          {
            key: "prescriptions",
            label: "Prescriptions",
            content: (
              <>
                <p className="type-small mb-6 text-content-muted">Medicines and supplements on the record are on the <a href="#medications">Overview tab</a>.</p>
      {canTrack ? (
        <section aria-labelledby="orders-sent" className="mb-14 flex flex-col gap-5">
          <SectionHeader id="orders-sent" title="Prescriptions and supplements " accent="sent" />
          <p className="type-small text-content-muted">Where each order went and how it is getting on. The patient sees this on their prescriptions page. Orders emailed to a pharmacy or sent to CloudRx are added by themselves.</p>
          {supplyOrders.length === 0 ? (
            <EmptyState>No orders recorded yet.</EmptyState>
          ) : (
            <SupplyOrderList
              orders={supplyOrders}
              renderControls={(o) => (
                <details>
                  <summary className="type-small cursor-pointer text-content-muted">
                    Update<span className="sr-only"> {o.items}</span>
                  </summary>
                  <div className="pt-3">
                    <UpdateOrderForm patientId={record.id} order={o} />
                  </div>
                </details>
              )}
            />
          )}
          <details className="rounded-card border border-surface-border bg-surface-raised">
            <summary className="type-body cursor-pointer px-4 py-3">Add an order sent</summary>
            <div className="border-t border-surface-border p-4">
              <RecordOrderForm patientId={record.id} suppliers={suppliers} today={today} />
            </div>
          </details>
        </section>
      ) : null}

              </>
            ),
          },
          {
            key: "questionnaires",
            label: "Questionnaires",
            content: (
              <>
      <section aria-labelledby="forms" className="mb-14 flex flex-col gap-5">
        <SectionHeader id="forms" title="Submitted " accent="forms" />
        {forms.length === 0 ? (
          <EmptyState>No forms yet. Registration, the medical history questionnaire, repeat requests, questions and feedback appear here as they are sent.</EmptyState>
        ) : (
          <FormList forms={forms} submitterName={(form) => formSubmitters.get(form.submittedBy) ?? null} />
        )}
      </section>

      <RegistrationSummary registration={registration} />
      <RegistrationPanel patientId={record.id} registration={registration} required={record.registrationRequired} canCheckIdentity={canCheckIdentity} checkedBy={identityChecker} />
              </>
            ),
          },
          {
            key: "messages",
            label: "Messages",
            content: (
              <>
                <p className="type-small">
                  <Link href={`/clinic/patient-messages/${record.id}`}>Open their WhatsApp and email conversation</Link>
                </p>
      <QuestionsSection questions={questions} />
              </>
            ),
          },
          {
            key: "appointments",
            label: "Appointments",
            content: (
              <>
      <section aria-labelledby="appointments" className="mb-14 flex flex-col gap-5">
        <SectionHeader id="appointments" title="Appointments">
          <Link href={`/clinic/patients/${record.id}/book`} className="type-button-label text-content no-underline">
            Book an appointment
          </Link>
        </SectionHeader>
        {appointments.length === 0 ? (
          <EmptyState>No upcoming appointments.</EmptyState>
        ) : (
          <AppointmentsTable
            rows={appointments}
            showMissingLinks
            action={(row) =>
              row.status === "booked" || row.status === "confirmed" ? (
                <CancelAppointmentButton appointmentId={row.id} patientId={record.id} label={`${row.type} on ${formatDate(row.startsAt)}`} />
              ) : null
            }
          />
        )}
      </section>

              </>
            ),
          },
          ...(canBill
            ? [
                {
                  key: "billing",
                  label: "Billing",
                  content: (
                    <section aria-labelledby="billing" className="mb-14 flex flex-col gap-5">
                      <SectionHeader id="billing" title="Payment " accent="requests" />
                      <p className="type-small text-content-muted">
                        Products and prices are managed under Products and prices, in the clinic&apos;s Stripe account. The patient gets a Stripe payment link by email and WhatsApp, with the amount only; it stays open until it is paid or cancelled, and is marked paid here when Stripe confirms it.
                      </p>
                      {products === null ? (
                        <p className="type-small text-content-muted">
                          {isStripeConfigured() ? "The product list could not be read from Stripe. Check the key can read products and prices." : "Stripe is not connected."}
                        </p>
                      ) : products.length === 0 ? (
                        <p className="type-small text-content-muted">No products yet: add them under Products and prices, and they appear here.</p>
                      ) : (
                        <RequestPaymentForm patientId={record.id} products={products} appointments={billAppointments.map(({ id, label }) => ({ id, label }))} />
                      )}
                      {charges.length === 0 ? (
                        <EmptyState>No payment requests yet.</EmptyState>
                      ) : (
                        <ul className="flex flex-col divide-y divide-surface-border border-y border-surface-border">
                          {charges.map((c) => (
                            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                              <span>
                                {c.description} <span className="tabular-nums">{formatMoney(c.amountPence)}</span>
                                <span className="type-small text-content-muted">
                                  {" "}
                                  · {CHARGE_WORDS[c.status]} · asked {formatDate(c.createdAt)}
                                  {c.paidAt ? ` · paid ${formatDate(c.paidAt)}` : ""}
                                </span>
                              </span>
                              <span className="flex items-center gap-3">
                                {c.url ? (
                                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="type-small">
                                    Payment link<span className="sr-only"> (opens Stripe in a new tab)</span>
                                  </a>
                                ) : null}
                                {c.status === "sent" || c.status === "expired" || c.status === "draft" ? <CancelPaymentButton chargeId={c.id} patientId={record.id} label={`${c.description}, ${formatMoney(c.amountPence)}`} /> : null}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  ),
                },
              ]
            : []),
          {
            key: "details",
            label: "Details",
            content: (
              <>
      {editsContact && contact ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Contact and address</CardTitle>
          </CardHeader>
          <CardContent>
            <PatientContactForm patientId={record.id} contact={contact} />
          </CardContent>
        </Card>
      ) : null}

      {managesGuardians ? (
        <section aria-labelledby="guardians" className="mb-14 flex flex-col gap-5">
          <SectionHeader id="guardians" title="Guardians" />
          {guardians.length === 0 ? (
            <EmptyState>No guardian can see this patient&apos;s account.</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
              {guardians.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <span>
                    {g.name}
                    <span className="type-small text-content-muted">
                      {" "}
                      · {GUARDIAN_LABELS[g.relationship as keyof typeof GUARDIAN_LABELS] ?? g.relationship} · {g.canAct ? "can act" : "can view"}
                      {g.email ? ` · ${g.email}` : ""}
                    </span>
                  </span>
                  <RemoveGuardianButton patientId={record.id} linkId={g.id} name={g.name} />
                </li>
              ))}
            </ul>
          )}
          <p className="type-small text-content-muted">Patients cannot remove a guardian themselves. New guardians are invited from Team and settings.</p>
        </section>
      ) : null}


      <DocumentsSection patientId={record.id} documents={documents} canManage={canManageDocuments} signatures={signatures} />
      {canSend ? (
        <section aria-labelledby="send-contact" className="mb-14 flex flex-col gap-5">
          <SectionHeader id="send-contact" title="Send to a " accent="contact" />
          <p className="type-small text-content-muted">
            A signed letter or a document, emailed to a pharmacy, specialist, doctor, GP practice or lab from <Link href="/clinic/contacts">Contacts</Link>. Lab results go out as the results PDF once released.
          </p>
          <SendToContactForm patientId={record.id} contacts={sendContacts} letters={signedLetters} documents={sendableDocuments} />
          {contactSends.length ? (
            <ul className="flex flex-col divide-y divide-surface-border border-y border-surface-border">
              {contactSends.map((s) => (
                <li key={s.id} className="type-small flex flex-wrap justify-between gap-2 py-2">
                  <span>
                    {s.what} to {s.to}
                  </span>
                  <span className="text-content-muted">
                    {formatDate(s.when)} by {s.by} · {s.sent === true ? "sent" : s.sent === false ? <span className="text-status-danger">not sent</span> : "sending"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      <ConsentsSection consents={consents} />
              </>
            ),
          },
          {
            key: "activity",
            label: "Activity",
            content: (
              <>
      <section aria-labelledby="timeline" className="mb-14 flex flex-col gap-5">
        <SectionHeader id="timeline" title="Sent and " accent="opened" />
        {timeline.length === 0 ? (
          <EmptyState>Nothing sent yet.</EmptyState>
        ) : (
          <details className="rounded-card border border-surface-border bg-surface-raised">
            <summary className="type-body cursor-pointer px-4 py-3">
              {timeline.length === 1 ? "One entry" : `${timeline.length} entries`}. Latest, {formatDate(timeline[0]!.at)}: {timeline[0]!.label}
            </summary>
            <ol className="divide-y divide-surface-border border-t border-surface-border">
              {timeline.map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[11rem_14rem_minmax(0,1fr)]">
                  <time dateTime={entry.at} className="type-small text-content-muted tabular-nums">
                    {formatDate(entry.at)}, {formatTime(entry.at)}
                  </time>
                  <span className="type-small text-content">{entry.label}</span>
                  <span className="type-small truncate text-content-muted" title={entry.detail ?? undefined}>{entry.detail ?? ""}</span>
                </li>
              ))}
            </ol>
          </details>
        )}
      </section>

                <p className="type-small">
                  <Link href={`/clinic/patients/${record.id}/timeline`}>The full timeline</Link>
                </p>
              </>
            ),
          },
        ]}
      />
    </>
  );
}

/** Whole years from a date of birth to a day (both YYYY-MM-DD). */
function ageOn(dateOfBirth: string, day: string): number {
  const [by, bm, bd] = dateOfBirth.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = day.split("-").map(Number);
  return ty! - by! - (tm! < bm! || (tm === bm && td! < bd!) ? 1 : 0);
}

/** The start of a note for the brief, line by line: its assessment and plan when it has them, else its first lines. */
function excerptOf(body: string): string[] {
  const pick = ["Assessment", "Plan"].map((h) => body.match(new RegExp(`(?:^|\\n)${h}\\n([\\s\\S]*?)(?:\\n\\n|$)`))?.[1]?.trim()).filter(Boolean);
  const text = pick.length ? pick.join("\n") : body;
  const lines: string[] = [];
  let left = 480;
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    if (lines.length === 10 || left < 20) return [...lines, "…"];
    if (line.length > left) return [...lines, `${line.slice(0, left).replace(/\s+\S*$/, "")}…`];
    lines.push(line);
    left -= line.length;
  }
  return lines;
}
