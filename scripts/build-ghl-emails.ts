/**
 * Writes the emails GoHighLevel sends for the clinic's campaigns to ghl/emails/, in the same design as the
 * emails Clinic Hub sends. Paste each file into a GoHighLevel email template (Code editor). The
 * {{contact.first_name}} merge field is GoHighLevel's own. Run with: pnpm exec tsx scripts/build-ghl-emails.ts
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

import { button, escapeHtml, fineprint, linkFallback, paragraph, renderEmail } from "@/lib/email/layout";
import { emailTheme } from "@/lib/email/theme";

const SITE = "https://schoemanclinic.systemizedtoscale.com"; // where the logo is served
const CECILE_BOOKING = "https://api.leadconnectorhq.com/widget/bookings/ask-cecile";
const GUIDE_PAGE = "https://theschoemanclinic.com/womens-health-guide/";
const GUIDE_PDF = "https://files.leadconnectorhq.com/file/6b24142ef58d5b79e4fe898a/schoeman-longevity-guide-womens-health.pdf";
const { colour, font } = emailTheme;

function heading(text: string): string {
  return `<p style="margin:28px 0 8px;font-family:${font.display};font-size:22px;line-height:28px;font-weight:400;color:${colour.content}">${escapeHtml(text)}</p>`;
}
function list(items: string[]): string {
  return `<ul style="margin:0 0 16px;padding-left:20px;font-family:${font.sans};font-size:15px;line-height:24px;color:${colour.content}">${items.map((i) => `<li style="margin:0 0 6px">${i}</li>`).join("")}</ul>`;
}

const emails: Record<string, { subject: string; html: string }> = {
  "twelve-week-bridge-welcome": {
    subject: "Your place on The twelve-week bridge is confirmed",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Book your initial audit with Cécile to begin your twelve weeks.",
      eyebrow: "Your place is confirmed",
      title: { before: "Welcome to ", accent: "The twelve-week bridge" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("Thank you for joining The twelve-week bridge: twelve weeks of one-to-one coaching with Cécile Vallée at The Schoeman Clinic. Your payment has been received, and Stripe has sent your receipt separately."),
        heading("Your first step: book your initial audit"),
        paragraph("Your initial audit is a 45-minute video session with Cécile. She gets to know you, your goals and your routines, and afterwards sends you a written plan, including a personalised food guide."),
        button("Book your initial audit", CECILE_BOOKING),
        linkFallback(CECILE_BOOKING),
        heading("Before your audit"),
        paragraph("Please keep a three-day food diary: what you eat and drink, and when. It does not need to be perfect, just honest."),
        heading("Your twelve weeks"),
        list([
          "Your initial audit and written plan",
          "Further video sessions with Cécile across the twelve weeks",
          "Fortnightly WhatsApp check-ins in between",
        ]),
        paragraph("Warm regards,<br />Cécile Vallée and The Schoeman Clinic team"),
      ].join("\n"),
      reason: "You are receiving this email because you joined The twelve-week bridge on theschoemanclinic.com.",
    }),
  },
  "womens-health-list-welcome": {
    subject: "Your Women's Health & Longevity Guide",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Your free guide from Dr Gina Schoeman, and what to expect from the list.",
      eyebrow: "The women's health list",
      title: { before: "Welcome, and here is ", accent: "your guide" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("Thank you for joining the women's health list at The Schoeman Clinic. Here is your copy of The Women's Health &amp; Longevity Guide: 35 &amp; Beyond, written by Dr Gina Schoeman."),
        button("Download the guide", GUIDE_PDF),
        linkFallback(GUIDE_PDF),
        heading("What is inside"),
        paragraph("How hormones, metabolism, sleep, the gut, the heart, bone and the brain connect from your mid-thirties onwards, with one practical step at the end of each chapter and a healthspan checklist to plan your next 90 days."),
        heading("What to expect from us"),
        list([
          "A short, evidence-based note from our doctors each month",
          "Clear answers to the questions women ask us most: hormones, sleep, weight and energy",
          "First notice of talks, events and new services",
        ]),
        paragraph(`The guide is education, not a diagnosis. If something in it speaks to you, you can read more on <a href="${GUIDE_PAGE}" target="_blank" style="color:${colour.secondary};text-decoration:underline">our website</a> or speak to our patient office about whether our approach is right for you.`),
        paragraph("Warm regards,<br />Dr Gina Schoeman and The Schoeman Clinic team"),
        fineprint("You can leave the list at any time using the unsubscribe link at the foot of every email."),
      ].join("\n"),
      reason: "You are receiving this email because you joined the women's health list on theschoemanclinic.com.",
    }),
  },
};

const dir = path.join(process.cwd(), "ghl/emails");
for (const [name, { subject, html }] of Object.entries(emails)) {
  writeFileSync(path.join(dir, `${name}.html`), html);
  writeFileSync(path.join(dir, `${name}.subject.txt`), `${subject}\n`);
}
console.log(`Wrote ${Object.keys(emails).length} emails to ghl/emails/`);
