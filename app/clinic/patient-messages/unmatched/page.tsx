import { redirect } from "next/navigation";

/** Dismissed contacts are now in the inbox's Junk view: an old link or bookmark goes there. */
export default function DismissedContactsPage() {
  redirect("/clinic/patient-messages?show=junk");
}
