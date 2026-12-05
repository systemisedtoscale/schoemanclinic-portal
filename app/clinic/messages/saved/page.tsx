import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SavedList } from "@/components/messages/saved-list";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { getSavedMessages, getStaffPeople } from "@/lib/data/messages";

export const metadata: Metadata = { title: "Saved messages · The Schoeman Clinic" };

/** The messages this person saved for later. Nobody else sees the list. */
export default async function SavedMessagesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [saved, staff] = await Promise.all([getSavedMessages(user.id), getStaffPeople()]);

  return (
    <>
      <PageHeader eyebrow="Messages" title="Saved" description="Messages you saved for later. Only you can see this list." />
      {saved.length === 0 ? (
        <EmptyState>Nothing saved yet. Choose Save for later from a message&apos;s menu.</EmptyState>
      ) : (
        <SavedList saved={saved} memberNames={staff.map((p) => p.name)} />
      )}
    </>
  );
}
