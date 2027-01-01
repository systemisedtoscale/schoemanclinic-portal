import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ArchiveContactButton, ContactForm, SyncContactsButton } from "@/components/contacts/forms";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { CONTACT_KIND_LABELS, CONTACT_KINDS, type ContactKind } from "@/lib/contacts/constants";
import { listContacts } from "@/lib/data/contacts";
import { isGhlConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Contacts · The Schoeman Clinic" };

/**
 * The clinic's professional address book: pharmacies, specialists, doctors, GP practices and labs. Kept
 * in GoHighLevel by tag and copied here each night; letters and documents are sent from a patient's
 * record only to someone listed here.
 */
export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "nurse" || r === "pa" || r === "admin")) redirect("/clinic");
  const canEdit = user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin");
  const { kind } = await searchParams;
  const filter = (CONTACT_KINDS as readonly string[]).includes(kind ?? "") ? (kind as ContactKind) : null;
  const all = await listContacts();
  const contacts = filter ? all.filter((c) => c.kind === filter) : all;

  return (
    <>
      <PageHeader
        eyebrow="Clinic"
        title="Contacts"
        description="Pharmacies, specialists, doctors, GP practices and labs. Tag a contact in GoHighLevel (pharmacy, specialist, doctor, gp or lab) and it is copied here each night; one added here is added to GoHighLevel too. Letters and documents go from a patient's record only to someone on this list. Specialists and doctors can be chosen as the consultant on a referral letter."
      >
        {canEdit && isGhlConfigured() ? <SyncContactsButton /> : null}
      </PageHeader>

      <nav aria-label="Kinds of contact" className="mb-6 flex flex-wrap gap-2">
        {[null, ...CONTACT_KINDS].map((k) => {
          const on = k === filter;
          const count = k ? all.filter((c) => c.kind === k).length : all.length;
          return (
            <a
              key={k ?? "all"}
              href={k ? `/clinic/contacts?kind=${k}` : "/clinic/contacts"}
              aria-current={on ? "page" : undefined}
              className={`type-small rounded-control border px-3 py-1.5 no-underline ${on ? "border-secondary-border bg-surface-selected text-content" : "border-surface-border text-content-muted hover:text-content"}`}
            >
              {k ? CONTACT_KIND_LABELS[k] : "All"} ({count})
            </a>
          );
        })}
      </nav>

      <section aria-labelledby="contact-list" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="contact-list" title={filter ? `${CONTACT_KIND_LABELS[filter]} ` : "Everyone "} accent="listed" />
        {contacts.length === 0 ? (
          <EmptyState>No contacts yet. Tag them in GoHighLevel, or add one below.</EmptyState>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border border-y border-surface-border">
            {contacts.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <span className="text-content">{c.name}</span>
                    {c.organisation && c.organisation !== c.name ? <span className="text-content-muted">, {c.organisation}</span> : null}
                    <span className="type-small text-content-muted">
                      {" "}
                      · {CONTACT_KIND_LABELS[c.kind]}
                      {c.speciality ? `, ${c.speciality}` : ""}
                      {c.fromGhl ? " · from GoHighLevel" : ""}
                    </span>
                  </span>
                  <span className="type-small text-content-muted">
                    {c.email ?? "No email"}
                    {c.phone ? ` · ${c.phone}` : ""}
                  </span>
                </div>
                {c.address || c.notes ? <p className="type-small text-content-muted">{[c.address, c.notes].filter(Boolean).join(" · ")}</p> : null}
                {canEdit ? (
                  <details>
                    <summary className="type-small cursor-pointer text-content-muted">
                      Change<span className="sr-only"> {c.name}</span>
                    </summary>
                    <div className="flex flex-col gap-4 pt-3">
                      {c.fromGhl ? <p className="type-small text-content-muted">Copied from GoHighLevel: change its kind (tag), name, organisation and phone there, or the nightly copy puts them back. Its speciality and email are only ever changed here, so where documents go never changes without you.</p> : null}
                      <ContactForm contact={c} idPrefix={`c-${c.id}`} />
                      <ArchiveContactButton contactId={c.id} name={c.name} />
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit ? (
        <Card className="mb-12">
          <CardHeader>
            <CardTitle>Add a contact</CardTitle>
          </CardHeader>
          <CardContent>
            <ContactForm idPrefix="new-contact" />
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
