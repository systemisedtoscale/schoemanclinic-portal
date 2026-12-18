import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { QuestionnaireForm } from "@/components/questionnaire/questionnaire-form";
import { PageHeader } from "@/components/ui/page-header";
import { getMyQuestionnaire } from "@/lib/data/questionnaire";

export const metadata: Metadata = { title: "Medical history questionnaire · The Schoeman Clinic" };

/** The medical history questionnaire, once, after registration. A guardian names the patient in the address. */
export default async function QuestionnairePage({ searchParams }: { searchParams: Promise<{ patient?: string }> }) {
  const { patient } = await searchParams;
  const named = z.uuid().safeParse(patient);
  const me = await getMyQuestionnaire(named.success ? named.data : undefined);
  if (!me || !me.needed || !me.mayComplete) redirect("/portal");

  return (
    <>
      <PageHeader
        eyebrow={me.isOwn ? "Before your first appointment" : "Before their first appointment"}
        title={me.isOwn ? "Medical history " : `Medical history for ${me.firstName}: `}
        accent="questionnaire"
        description={
          me.isOwn
            ? "Thank you for registering. This questionnaire gives your doctor a full picture of your health before your first consultation. It takes about 20 minutes, and everything you share is confidential and held securely in line with UK GDPR."
            : `Thank you for registering ${me.firstName}. This questionnaire gives the doctor a full picture of their health before the first consultation. It takes about 20 minutes, and everything you share is confidential and held securely in line with UK GDPR.`
        }
      />
      <QuestionnaireForm key={me.patientId} me={me} />
    </>
  );
}
