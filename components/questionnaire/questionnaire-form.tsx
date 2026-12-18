"use client";

import { useActionState, useState, useTransition } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import type { MyQuestionnaire } from "@/lib/data/questionnaire";
import { submitQuestionnaire, type QuestionnaireFormState } from "@/lib/questionnaire/actions";
import { questionsFor, type Question } from "@/lib/questionnaire/questions";

const initial: QuestionnaireFormState = {};
const box = "mt-1 size-4 shrink-0 accent-secondary";

function Required() {
  return (
    <>
      <span aria-hidden> *</span>
      <span className="sr-only"> (required)</span>
    </>
  );
}

function Ask({ q }: { q: Question }) {
  if (q.type === "text" || q.type === "date") {
    return (
      <Field id={q.id} label={q.label} hint={q.hint} required={q.required}>
        <Input id={q.id} name={q.id} type={q.type} required={q.required} maxLength={q.type === "text" ? 500 : undefined} />
      </Field>
    );
  }
  if (q.type === "textarea") {
    return (
      <Field id={q.id} label={q.label} hint={q.hint} required={q.required}>
        <Textarea id={q.id} name={q.id} required={q.required} maxLength={4000} rows={3} />
      </Field>
    );
  }
  if (q.type === "single") {
    const inline = q.options.length > 4 && q.options.every((o) => o.length <= 3);
    return (
      <fieldset className="flex flex-col gap-2">
        <legend className="type-small mb-1 text-content-muted">
          {q.label}
          {q.required ? <Required /> : null}
        </legend>
        <div className={inline ? "flex flex-wrap gap-x-5 gap-y-2" : "flex flex-col gap-2"}>
          {q.options.map((o) => (
            <label key={o} className="type-body flex items-center gap-2">
              <input type="radio" name={q.id} value={o} required={q.required} className="size-4 shrink-0 accent-secondary" />
              {o}
            </label>
          ))}
        </div>
        {q.hint ? <p className="type-small text-content-muted">{q.hint}</p> : null}
      </fieldset>
    );
  }
  if (q.type !== "multi") return null;
  const groups = q.groups ?? [{ title: "", options: q.options }];
  const loose = q.groups ? q.options.filter((o) => !q.groups?.some((g) => g.options.includes(o))) : [];
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="type-small mb-1 text-content-muted">
        {q.label}
        {q.required ? <Required /> : null}
      </legend>
      {loose.map((o) => (
        <label key={o} className="type-body flex items-start gap-2">
          <input type="checkbox" name={q.id} value={o} className={box} />
          {o}
        </label>
      ))}
      {groups.map((g) => (
        <div key={g.title || "all"} className="flex flex-col gap-2">
          {g.title ? <p className="type-eyebrow text-content-muted">{g.title}</p> : null}
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {g.options.map((o) => (
              <label key={o} className="type-body flex items-start gap-2">
                <input type="checkbox" name={q.id} value={o} className={box} />
                {o}
              </label>
            ))}
          </div>
        </div>
      ))}
      {q.hint ? <p className="type-small text-content-muted">{q.hint}</p> : null}
    </fieldset>
  );
}

/**
 * The medical history questionnaire. Women are asked the women's part and men the men's part, by the sex at birth
 * on the record; when the record has none, it is asked first.
 */
export function QuestionnaireForm({ me }: { me: MyQuestionnaire }) {
  const [state, dispatch, pending] = useActionState(submitQuestionnaire, initial);
  const [, startTransition] = useTransition();
  const [sex, setSex] = useState<"F" | "M" | null>(me.sex);
  const own = me.isOwn;

  return (
    <form
      // Sent from the form's own values, not as a form action, so twenty minutes of answers are not lost if one needs correcting.
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => dispatch(formData));
      }}
      className="flex max-w-3xl flex-col gap-12"
    >
      <input type="hidden" name="patientId" value={me.patientId} />
      <p className="type-small text-content-muted">
        Questions marked * need an answer; please skip anything that doesn&apos;t apply. If {own ? "you have" : "they have"} recent test results, please email them to the clinic.
      </p>

      {me.sex ? null : (
        <fieldset className="flex flex-col gap-2">
          <legend className="type-small mb-1 text-content-muted">
            Sex at birth
            <Required />
          </legend>
          {(
            [
              ["F", "Female"],
              ["M", "Male"],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className="type-body flex items-center gap-2">
              <input type="radio" name="sex" value={v} required checked={sex === v} onChange={() => setSex(v)} className="size-4 shrink-0 accent-secondary" />
              {l}
            </label>
          ))}
        </fieldset>
      )}

      {sex
        ? questionsFor(sex).map((section) => (
            <section key={section.id} aria-labelledby={`q-${section.id}`} className="flex flex-col gap-6">
              <SectionHeader id={`q-${section.id}`} title={section.title} />
              {section.intro ? <p className="type-small text-content-muted">{section.intro}</p> : null}
              {section.questions.map((q) => (
                <Ask key={q.id} q={q} />
              ))}
            </section>
          ))
        : null}

      <section aria-labelledby="q-declaration" className="flex flex-col gap-4">
        <SectionHeader id="q-declaration" title="Declaration" />
        <label className="type-body flex items-start gap-2">
          <input type="checkbox" name="declared" required className={box} />
          <span>
            {own
              ? "I confirm the information I have given is accurate and complete to the best of my knowledge. I will tell the clinic if anything changes, especially my medications, allergies or pregnancy."
              : "I confirm the information I have given about them is accurate and complete to the best of my knowledge. I will tell the clinic if anything changes, especially their medications, allergies or pregnancy."}
            <Required />
          </span>
        </label>
        <Field required id="declaredName" label={own ? "Full name" : "Your full name"} hint={own ? undefined : "As their parent, guardian or carer."}>
          <Input id="declaredName" name="declaredName" required maxLength={200} autoComplete="name" />
        </Field>
        <p className="type-small text-content-muted">Today&apos;s date is recorded with your answers.</p>
      </section>

      <div className="flex flex-col gap-3">
        <FormMessage state={state} />
        <div>
          <Button type="submit" loading={pending} disabled={!sex}>
            Send to the clinic
          </Button>
        </div>
        {sex ? null : <p className="type-small text-content-muted">Choose sex at birth above to see the rest of the questions.</p>}
      </div>
    </form>
  );
}
