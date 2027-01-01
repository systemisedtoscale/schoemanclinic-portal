import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { SupplementArchiveButton, SupplementForm } from "@/components/supplements/supplement-forms";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { getSupplement, listSupplements } from "@/lib/data/supplements";
import { supplementTitle } from "@/lib/supplements/links";

export const metadata: Metadata = { title: "Supplements · Clinic Hub" };

/** Changing one supplement on the list. Doctors and admins. */
export default async function SupplementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "admin")) redirect("/clinic/supplements");
  const [item, all] = await Promise.all([getSupplement(id), listSupplements()]);
  if (!item) notFound();
  const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => v !== null))].sort((a, b) => a.localeCompare(b, "en-GB"));

  return (
    <>
      <Link href="/clinic/supplements" className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Supplement list
      </Link>
      <PageHeader eyebrow={item.archived ? "Supplements · taken off the list" : "Supplements"} title={supplementTitle(item)} description="Changes show in letters written from now on. A signed letter keeps the details it was signed with.">
        <SupplementArchiveButton id={item.id} name={supplementTitle(item)} archived={item.archived} />
      </PageHeader>
      <Card>
        <CardContent className="pt-6">
          <SupplementForm item={item} purposes={unique(all.map((s) => s.purpose))} suppliers={unique(all.map((s) => s.supplier))} />
        </CardContent>
      </Card>
    </>
  );
}
