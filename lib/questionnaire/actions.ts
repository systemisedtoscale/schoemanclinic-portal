"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { getMyQuestionnaire } from "@/lib/data/questionnaire";
import { QUESTIONNAIRE_VERSION, questionsFor } from "@/lib/questionnaire/questions";
import { pendingClient } from "@/lib/supabase/pending";

export type QuestionnaireFormState = { error?: string };

const MAX_ANSWER = 4000;

/** The database's messages are written for people; anything else becomes a plain failure. */
function friendly(message: string | undefined): string {
  const known = [
    "Confirm the declaration and type your full name.",
    "Answer every question marked as needed.",
    "Complete the registration form first.",
    "This form is already complete.",
    "Only a patient, or a guardian who can act for them, can complete this form.",
  ];
  return known.find((k) => message?.includes(k)) ?? "We could not save that. Please try again.";
}

/**
 * The medical history questionnaire, once per patient after registration. Every answer is checked against the
 * clinic's questions: a choice must be one the question offers, and only the women's or men's part that matches
 * the sex at birth on the record is taken. The answers are kept as the questions were asked.
 */
export async function submitQuestionnaire(_state: QuestionnaireFormState, formData: FormData): Promise<QuestionnaireFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.hasPatientView) redirect("/portal");
  const named = z.uuid().safeParse(formData.get("patientId"));
  const me = await getMyQuestionnaire(named.success ? named.data : undefined);
  if (!me || !me.needed || !me.mayComplete) redirect("/portal");

  // The sex at birth on the record decides the women's or men's part; registration asks it of everyone.
  const sex = me.sex ?? (formData.get("sex") === "F" ? "F" : formData.get("sex") === "M" ? "M" : null);
  if (!sex) return { error: "Choose your sex at birth." };

  const answers: { question: string; answer: string }[] = [];
  for (const section of questionsFor(sex)) {
    for (const q of section.questions) {
      let answer = "";
      if (q.type === "multi") {
        const picked = formData.getAll(q.id).filter((v): v is string => typeof v === "string");
        if (picked.some((p) => !q.options.includes(p))) return { error: "Choose from the options given." };
        answer = q.options.filter((o) => picked.includes(o)).join("; ");
      } else {
        const raw = formData.get(q.id);
        answer = typeof raw === "string" ? raw.trim() : "";
        if (q.type === "single" && answer && !q.options.includes(answer)) return { error: "Choose from the options given." };
        if (q.type === "date" && answer && !/^\d{4}-\d{2}-\d{2}$/.test(answer)) return { error: `Enter a date for: ${q.label}` };
      }
      if (answer.length > MAX_ANSWER) return { error: `Use ${MAX_ANSWER} characters or fewer for: ${q.label}` };
      if (!answer) {
        if (q.required) return { error: `Please answer: ${q.label}` };
        continue;
      }
      answers.push({ question: `${section.title}: ${q.label}`, answer });
    }
  }

  const declaredName = typeof formData.get("declaredName") === "string" ? String(formData.get("declaredName")).trim() : "";
  if (formData.get("declared") !== "on" || !declaredName || declaredName.length > 200) return { error: "Confirm the declaration and type your full name." };
  answers.push({ question: "Declaration: I confirm the information I have given is accurate and complete to the best of my knowledge", answer: "Confirmed" });
  answers.push({ question: "Declaration: full name", answer: declaredName });

  const supabase = await pendingClient();
  const { error } = await supabase.rpc("submit_questionnaire", {
    _d: { patient_id: named.success ? me.patientId : "", sex, answers, declared: true, declared_name: declaredName, version: QUESTIONNAIRE_VERSION },
  });
  if (error) return { error: friendly(error.message) };

  revalidatePath("/portal", "layout");
  redirect("/portal");
}
