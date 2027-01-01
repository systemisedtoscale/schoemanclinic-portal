"use client";

import { useActionState } from "react";
import { RefreshCw } from "lucide-react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addContact, archiveContact, sendToContact, syncContactsNow, updateContact, type ContactFormState } from "@/lib/contacts/actions";
import { CONTACT_KIND_LABELS, CONTACT_KINDS, type ContactKind } from "@/lib/contacts/constants";

const initial: ContactFormState = {};

type ContactValues = { id?: string; kind: ContactKind; name: string; speciality: string | null; organisation: string | null; email: string | null; phone: string | null; address: string | null; notes: string | null };

/** Adds a contact, or changes one when `contact` has an id. */
export function ContactForm({ contact, idPrefix }: { contact?: ContactValues; idPrefix: string }) {
  const [state, action, pending] = useActionState(contact?.id ? updateContact : addContact, initial);
  const field = (name: keyof ContactValues, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${idPrefix}-${name}`}>{label}</Label>
      <Input id={`${idPrefix}-${name}`} name={name} defaultValue={(contact?.[name] as string | null) ?? ""} {...props} />
    </div>
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      {contact?.id ? <input type="hidden" name="contactId" value={contact.id} /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-kind`}>Kind</Label>
          <Select id={`${idPrefix}-kind`} name="kind" defaultValue={contact?.kind ?? "pharmacy"}>
            {CONTACT_KINDS.map((k) => (
              <option key={k} value={k}>
                {CONTACT_KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </div>
        {field("name", "Name", { required: true, maxLength: 160, placeholder: "Dr Jane Smith, or Zen Pharmacy" })}
        {field("speciality", "Speciality (for a specialist or doctor)", { maxLength: 120, placeholder: "Cardiology" })}
        {field("organisation", "Hospital, clinic or organisation (optional)", { maxLength: 160 })}
        {field("email", "Email (needed to send them anything)", { type: "email", maxLength: 254 })}
        {field("phone", "Phone (optional)", { maxLength: 40 })}
        {field("address", "Address (optional)", { maxLength: 500 })}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-notes`}>Notes (optional)</Label>
        <Textarea id={`${idPrefix}-notes`} name="notes" defaultValue={contact?.notes ?? ""} maxLength={2000} className="min-h-16" />
      </div>
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant={contact?.id ? "outline" : "primary"} loading={pending}>
          {contact?.id ? "Save" : "Add contact"}
        </Button>
      </div>
    </form>
  );
}

export function ArchiveContactButton({ contactId, name }: { contactId: string; name: string }) {
  const [state, action, pending] = useActionState(archiveContact, initial);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="contactId" value={contactId} />
      <ConfirmButton size="sm" variant="destructive" loading={pending} confirmTitle={`Archive ${name}?`} confirmText="It leaves the address book and nothing more can be sent to it. What was sent before is kept." confirmLabel="Archive">
        Archive
      </ConfirmButton>
      <FormMessage state={state} />
    </form>
  );
}

export function SyncContactsButton() {
  const [state, action, pending] = useActionState(syncContactsNow, initial);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <Button type="submit" size="sm" variant="outline" loading={pending}>
        <RefreshCw aria-hidden />
        Copy from GoHighLevel now
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

/**
 * Sends a signed letter or a document from a patient's record to a contact in the address book. The
 * recipient is chosen from the list only, never typed, so it cannot go to the wrong person.
 */
export function SendToContactForm({
  patientId,
  contacts,
  letters,
  documents,
}: {
  patientId: string;
  contacts: { id: string; label: string }[];
  letters: { id: string; label: string }[];
  documents: { id: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(sendToContact, initial);
  if (contacts.length === 0) return <p className="type-small text-content-muted">No contacts with an email address yet. Add them under Contacts, or tag them in GoHighLevel.</p>;
  if (letters.length + documents.length === 0) return <p className="type-small text-content-muted">Nothing to send yet: a signed letter or a document appears here.</p>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="patientId" value={patientId} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="send-item">What to send</Label>
          <Select
            id="send-item"
            name="item"
            required
            defaultValue=""
            onChange={(e) => {
              const [kind, id] = e.target.value.split(":");
              const form = e.target.form;
              if (!form) return;
              (form.elements.namedItem("letterId") as HTMLInputElement).value = kind === "letter" ? (id ?? "") : "";
              (form.elements.namedItem("documentId") as HTMLInputElement).value = kind === "document" ? (id ?? "") : "";
            }}
          >
            <option value="" disabled>
              Choose a letter or document
            </option>
            {letters.length ? (
              <optgroup label="Signed letters">
                {letters.map((l) => (
                  <option key={l.id} value={`letter:${l.id}`}>
                    {l.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {documents.length ? (
              <optgroup label="Documents">
                {documents.map((d) => (
                  <option key={d.id} value={`document:${d.id}`}>
                    {d.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </Select>
          <input type="hidden" name="letterId" defaultValue="" />
          <input type="hidden" name="documentId" defaultValue="" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="send-to-contact">To</Label>
          <Select id="send-to-contact" name="contactId" required defaultValue="">
            <option value="" disabled>
              Choose a contact
            </option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <FormMessage state={state} />
      <div>
        <ConfirmButton loading={pending} confirmTitle="Send this to the contact?" confirmText="It is emailed with this patient's name and date of birth. Check the contact is the right one." confirmLabel="Send">
          Send
        </ConfirmButton>
      </div>
    </form>
  );
}
