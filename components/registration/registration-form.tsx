"use client";

import { useActionState, useTransition } from "react";

import { ResearchOptions } from "@/components/consents/research-options";
import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { SignaturePad } from "@/components/ui/signature-pad";
import { Textarea } from "@/components/ui/textarea";
import type { MyRegistration } from "@/lib/data/registration";
import { RESEARCH_CHOICES, RESEARCH_INTRO } from "@/lib/consents/research";
import { formatDate } from "@/lib/format";
import { submitRegistration, type RegistrationFormState } from "@/lib/registration/actions";
import { DEFAULT_COUNTRY, GENDERS, GP_SHARING, HEARD_ABOUT, PRIVACY_NOTICE_URL, TERMS_URL, TITLES } from "@/lib/registration/constants";
import { CANCELLATIONS, CONSENT_STATEMENTS, FEES, ONGOING_CARE, PAYMENT_CARD, STAYING_IN_TOUCH } from "@/lib/registration/wording";

const initial: RegistrationFormState = {};
const checkbox = "mt-1 size-4 shrink-0 accent-secondary";
const radio = "size-4 shrink-0 accent-secondary";

/** A required group of radio buttons, with its question as the legend. */
function Choice({ name, legend, options, defaultValue }: { name: string; legend: string; options: readonly { value: string; label: string }[]; defaultValue?: string | null }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="type-small mb-1 text-content-muted">
        {legend}
        <span aria-hidden> *</span>
        <span className="sr-only"> (required)</span>
      </legend>
      {options.map((o) => (
        <label key={o.value} className="type-body flex items-center gap-2">
          <input type="radio" name={name} value={o.value} required defaultChecked={defaultValue === o.value} className={radio} />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

/** Part of the fees, payment and cancellations section: a heading and the clinic's points. */
function Points({ title, points }: { title: string; points: readonly string[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="type-card-title text-content">{title}</h3>
      <ul className="type-small flex list-disc flex-col gap-2 pl-5 text-content">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The clinic's registration form, for a new patient to complete once. It is sent from the form's own values, not
 * as a form action, so that nothing typed (and not the chosen file) is lost if something needs correcting.
 */
export function RegistrationForm({ me, askResearch }: { me: MyRegistration; askResearch: boolean }) {
  const [state, dispatch, pending] = useActionState(submitRegistration, initial);
  const [, startTransition] = useTransition();
  // A guardian completes the same form about the patient, so the questions name them.
  const own = me.isOwn;
  const your = own ? "your" : "their";

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => dispatch(formData));
      }}
      className="flex flex-col gap-10"
      noValidate
    >
      {own ? null : <input type="hidden" name="patientId" value={me.patientId} />}
      <section aria-labelledby="personal" className="flex flex-col gap-4">
        <SectionHeader id="personal" title="Personal " accent="details" />
        <dl className="type-body grid gap-x-6 gap-y-2 sm:grid-cols-2">
          <div>
            <dt className="type-small text-content-muted">Name</dt>
            <dd>
              {me.firstName} {me.lastName}
            </dd>
          </div>
          <div>
            <dt className="type-small text-content-muted">Date of birth</dt>
            <dd>{formatDate(me.dateOfBirth)}</dd>
          </div>
          {me.email ? (
            <div>
              <dt className="type-small text-content-muted">Email</dt>
              <dd>{me.email}</dd>
            </div>
          ) : null}
        </dl>
        <p className="type-small text-content-muted">These come from the clinic&apos;s record. If anything is wrong, please tell the clinic after you finish.</p>
        <p className="type-small text-content-muted">Everything you share is confidential and held securely in line with UK GDPR. Questions marked * need an answer.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field required id="title" label="Title">
            <Select id="title" name="title" defaultValue="" required>
              <option value="">Choose a title</option>
              {TITLES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="preferredName" label="Preferred name" hint={own ? "What you would like us to call you." : "What they would like us to call them."}>
            <Input id="preferredName" name="preferredName" maxLength={80} autoComplete="nickname" />
          </Field>
          <Field required id="phone" label={own ? "Mobile number" : "Mobile number for messages about them"} hint="Including the country code, for example +44.">
            <Input id="phone" name="phone" type="tel" required defaultValue={me.phone ?? ""} maxLength={20} autoComplete="tel" />
          </Field>
          <Field required id="occupation" label="Occupation" hint={own ? undefined : "For a child, write School, Student or what fits."}>
            <Input id="occupation" name="occupation" required maxLength={120} autoComplete="organization-title" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field required id="addressLine1" label="Address">
            <Input id="addressLine1" name="addressLine1" required defaultValue={me.addressLine1 ?? ""} maxLength={200} autoComplete="address-line1" />
          </Field>
          <Field id="addressLine2" label="Address, second line">
            <Input id="addressLine2" name="addressLine2" defaultValue={me.addressLine2 ?? ""} maxLength={200} autoComplete="address-line2" />
          </Field>
          <Field required id="town" label="Town or city">
            <Input id="town" name="town" required defaultValue={me.city ?? ""} maxLength={120} autoComplete="address-level2" />
          </Field>
          <Field required id="postcode" label="Postcode">
            <Input id="postcode" name="postcode" required defaultValue={me.postcode ?? ""} maxLength={20} autoComplete="postal-code" />
          </Field>
          <Field id="country" label="Country">
            <Input id="country" name="country" defaultValue={me.country ?? DEFAULT_COUNTRY} maxLength={80} autoComplete="country-name" />
          </Field>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Choice
              name="sex"
              legend="Sex at birth"
              defaultValue={me.sex}
              options={[
                { value: "F", label: "Female" },
                { value: "M", label: "Male" },
              ]}
            />
            <p className="type-small text-content-muted">We ask this because it affects blood test reference ranges and some clinical decisions.</p>
          </div>
          <Field id="gender" label="Gender">
            <Select id="gender" name="gender" defaultValue={GENDERS.find((g) => g === me.gender) ?? ""}>
              <option value="">Choose, if you wish</option>
              {GENDERS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </section>

      <section aria-labelledby="contacts" className="flex flex-col gap-4">
        <SectionHeader id="contacts" title="Next of kin and " accent="GP" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field required id="nextOfKinName" label="Next of kin, name">
            <Input id="nextOfKinName" name="nextOfKinName" required maxLength={120} />
          </Field>
          <Field required id="nextOfKinRelationship" label={`Next of kin, relationship to ${own ? "you" : "them"}`}>
            <Input id="nextOfKinRelationship" name="nextOfKinRelationship" required maxLength={80} />
          </Field>
          <Field required id="nextOfKinPhone" label="Next of kin, telephone">
            <Input id="nextOfKinPhone" name="nextOfKinPhone" type="tel" required maxLength={20} />
          </Field>
          <Field required id="gpName" label="GP name">
            <Input id="gpName" name="gpName" required maxLength={120} />
          </Field>
        </div>
        <Field required id="gpPractice" label="GP practice name and address">
          <Textarea id="gpPractice" name="gpPractice" required maxLength={400} rows={3} />
        </Field>
        <Choice name="gpSharing" legend={`May we share letters and results with ${own ? "your" : "their"} GP?`} options={GP_SHARING} />
        <Field id="otherSpecialists" label={`Do${own ? " you" : " they"} see any other specialists or practitioners?`} hint="Name, speciality, and whether we may contact them.">
          <Textarea id="otherSpecialists" name="otherSpecialists" maxLength={1000} rows={3} />
        </Field>
      </section>

      <section aria-labelledby="goals" className="flex flex-col gap-4">
        <SectionHeader id="goals" title="Reason for " accent={`${your} visit`} />
        <Field required id="mainReason" label={`What is the main reason for ${your} visit?`}>
          <Textarea id="mainReason" name="mainReason" required maxLength={2000} rows={4} />
        </Field>
        <Field required id="concernDuration" label={own ? "How long have you had this concern?" : "How long have they had this concern?"}>
          <Input id="concernDuration" name="concernDuration" required maxLength={500} />
        </Field>
        <Field required id="healthGoals" label={`What are ${your} top three health goals for the next 12 months?`}>
          <Textarea id="healthGoals" name="healthGoals" required maxLength={2000} rows={4} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field required id="heardAbout" label="How did you hear about us?">
            <Select id="heardAbout" name="heardAbout" defaultValue="" required>
              <option value="">Choose one</option>
              {HEARD_ABOUT.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="referredBy" label="If you were referred, who referred you?">
            <Input id="referredBy" name="referredBy" maxLength={200} />
          </Field>
        </div>
      </section>

      <section aria-labelledby="identity" className="flex flex-col gap-4">
        <SectionHeader id="identity" title="Identity " accent="verification" />
        <Field
          required
          id="identity-file"
          label="Photo ID (passport or driving licence)"
          hint={`To comply with GDPR and our regulatory obligations, please upload a copy of ${own ? "your" : "the patient's"} photo ID so we can verify identity and protect the record. A PDF, JPEG or PNG up to 10 MB. Only the clinic team can open it.`}
        >
          <Input id="identity-file" name="identity" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required />
        </Field>
      </section>

      <section aria-labelledby="fees" className="flex flex-col gap-6">
        <SectionHeader id="fees" title="Fees, payment and " accent="cancellations" />
        <p className="type-body">Please read this section carefully. It forms part of the Terms of Treatment and Fees you agree to below.</p>
        <Points title="Fees and payment" points={FEES} />
        <Points title="Your payment card" points={PAYMENT_CARD} />
        <Points title="Cancelling or rescheduling" points={CANCELLATIONS} />
        <Points title="Your ongoing care" points={ONGOING_CARE} />
      </section>

      <section aria-labelledby="consent" className="flex flex-col gap-4">
        <SectionHeader id="consent" title="Your " accent="consent" />
        <p className="type-body">
          Please read the{" "}
          <a href={PRIVACY_NOTICE_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            Privacy Notice
          </a>{" "}
          and the{" "}
          <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            Terms of Treatment and Fees
          </a>{" "}
          before you complete this section. Both open in a new tab. By ticking the first box, you confirm each of these statements.
        </p>
        <ul className="type-small flex list-disc flex-col gap-2 pl-5 text-content">
          {CONSENT_STATEMENTS.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <label className="type-body flex items-start gap-2">
          <input type="checkbox" name="agreed" required className={checkbox} />
          <span>
            I confirm and agree. I have read and agree to all of the statements above, the fees, payment and cancellation policy, and the Privacy Notice and Terms of Treatment and Fees.
            <span aria-hidden> *</span>
            <span className="sr-only"> (required)</span>
          </span>
        </label>
        <label className="type-body flex items-start gap-2">
          <input type="checkbox" name="cardAgreed" required className={checkbox} />
          <span>
            I agree to register a payment card as a condition of booking, to it being kept securely by the clinic&apos;s payment provider, and to it being charged as set out in the fees, payment and cancellation policy.
            <span aria-hidden> *</span>
            <span className="sr-only"> (required)</span>
          </span>
        </label>
      </section>

      {askResearch ? (
        <section aria-labelledby="research" className="flex flex-col gap-4">
          <SectionHeader id="research" title="Taking part in " accent="research" />
          <p className="type-body">{RESEARCH_INTRO}</p>
          <ResearchOptions offered={RESEARCH_CHOICES} />
        </section>
      ) : null}

      <section aria-labelledby="touch" className="flex flex-col gap-4">
        <SectionHeader id="touch" title="Staying in " accent="touch" />
        {STAYING_IN_TOUCH.map((t) => (
          <p key={t} className="type-small text-content">
            {t}
          </p>
        ))}
        <Choice
          name="news"
          legend="How would you like to hear from us?"
          options={[
            { value: "yes", label: "Yes, please keep me in touch with the doctors' research, new innovations and news, as well as messages about my care." },
            { value: "no", label: "I would prefer not to receive news and insights from the doctors. Please contact me only about my care." },
          ]}
        />
      </section>

      <section aria-labelledby="sign" className="flex flex-col gap-4">
        <SectionHeader id="sign" title="Your " accent="signature" />
        <p id="sign-hint" className="type-small text-content-muted">
          {own
            ? "Type your full name, then sign in the box with your finger, a stylus or your mouse, or use Sign with my typed name."
            : "Type your full name, then sign in the box with your finger, a stylus or your mouse, or use Sign with my typed name. You are signing as their parent, guardian or carer; we record your name and relationship to them."}
        </p>
        <Field required id="signedName" label={own ? "Full name (as your signature)" : "Your full name (as your signature)"}>
          <Input id="signedName" name="signedName" required maxLength={200} autoComplete="name" />
        </Field>
        <SignaturePad name="signature" label="Signature" describedBy="sign-hint" typedNameFrom="signedName" />
        <p className="type-small text-content-muted">Today&apos;s date is recorded with your signature.</p>
      </section>

      <div className="flex flex-col gap-3">
        <FormMessage state={state} />
        <div>
          <Button type="submit" loading={pending}>
            Submit registration
          </Button>
        </div>
      </div>
    </form>
  );
}
