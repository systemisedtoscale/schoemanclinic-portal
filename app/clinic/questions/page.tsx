import { redirect } from "next/navigation";

/** Portal questions now live in the patient inbox, filtered to questions. Each question keeps its own page. */
export default async function ClinicQuestionsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show } = await searchParams;
  redirect(show === "all" ? "/clinic/patient-messages?show=questions&closed=1" : "/clinic/patient-messages?show=questions");
}
