import { formatDate } from "@/lib/format";
import type { Letter } from "@/lib/data/letters";
import { sectionsFor } from "@/lib/letters/sections";
import { supplementDetail, supplementTitle } from "@/lib/supplements/links";

/** A letter as it reads. A signed one shows the names copied in when it was signed. */
export function LetterView({ letter, patientName }: { letter: Letter; patientName: string }) {
  const { content } = letter;
  const signed = letter.status === "signed";
  const referral = letter.kind === "referral";
  // Before signing, a referral names the consultant chosen so far; any other letter is to the patient.
  const recipient = signed ? letter.recipientName : referral ? (letter.recipientName ?? "Consultant not chosen yet") : patientName;
  const [about = patientName, ...aboutDetails] = letter.patientDetails?.split("\n") ?? [];
  return (
    <article className="flex max-w-[72ch] flex-col gap-5 rounded-card border border-surface-border bg-surface-raised p-8">
      <header className="type-body flex flex-col gap-3">
        <p>{formatDate(letter.letterDate)}</p>
        <p className="whitespace-pre-line">
          {recipient}
          {letter.recipientAddress ? `\n${letter.recipientAddress}` : ""}
        </p>
      </header>
      {content.greeting ? <p className="type-body">{content.greeting}</p> : null}
      {referral ? (
        <div className="flex flex-col">
          <p className="type-card-title">Re: {about}</p>
          {signed ? <p className="type-body whitespace-pre-line">{aboutDetails.join("\n")}</p> : <p className="type-small text-content-muted">Their date of birth and address are added when the letter is signed.</p>}
        </div>
      ) : null}
      {sectionsFor(letter.kind).filter((section) => content[section.key] || (section.key === "supplements" && letter.supplements.length > 0)).map((section) => (
        <section key={section.key} className="flex flex-col gap-1.5">
          {section.heading ? <h2 className="type-card-title">{section.heading}</h2> : null}
          {content[section.key] ? <p className="type-body whitespace-pre-wrap">{content[section.key]}</p> : null}
          {section.key === "supplements" && letter.supplements.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {letter.supplements.map((supplement) => (
                <li key={supplement.id} className="type-body">
                  <a href={supplement.link} target="_blank" rel="noopener noreferrer">
                    {supplementTitle(supplement)}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <span className="block">{supplementDetail(supplement)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      <footer className="type-body flex flex-col">
        <p className="mb-3">Regards,</p>
        <p>{signed ? letter.signerName : letter.authorName}</p>
        {content.qualifications ? <p>{content.qualifications}</p> : null}
        {signed && letter.signerJobTitle ? <p>{letter.signerJobTitle}</p> : null}
        {signed && letter.signerGmcNumber ? <p>GMC {letter.signerGmcNumber}</p> : null}
      </footer>
    </article>
  );
}
