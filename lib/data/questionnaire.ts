import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

export type MyQuestionnaire = {
  patientId: string;
  /** Registration is complete and the questionnaire is not yet. */
  needed: boolean;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  sex: "F" | "M" | null;
  mayComplete: boolean;
  isOwn: boolean;
};

/** The questionnaire for the signed-in patient, or for someone they look after. Null when there is none they may see. */
export async function getMyQuestionnaire(patientId?: string): Promise<MyQuestionnaire | null> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.rpc("my_questionnaire", { _patient: patientId });
  if (error) throw new Error("Could not load the questionnaire.");
  const row = data[0];
  if (!row) return null;
  return {
    patientId: row.patient_id,
    needed: row.needed,
    firstName: row.first_name,
    lastName: row.last_name,
    dateOfBirth: row.date_of_birth,
    sex: row.sex === "F" || row.sex === "M" ? row.sex : null,
    mayComplete: row.may_complete,
    isOwn: row.is_own,
  };
}
