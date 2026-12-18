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
const CECILE_BOOKING = "https://api.leadconnectorhq.com/widget/bookings/book-with-cecile";
const SITE_WEB = "https://theschoemanclinic.com";
const GUIDE_PAGE = `${SITE_WEB}/womens-health-guide/`;
const GUIDE_PDF = "https://files.leadconnectorhq.com/file/6b24142ef58d5b79e4fe898a/schoeman-longevity-guide-womens-health.pdf";
const { colour, font } = emailTheme;
/**
 * GoHighLevel's trigger link for "Confirm my place on the list" (Marketing, Trigger links). Replace this
 * with the trigger link's merge field, for example {{trigger_link.AbC123}}, when pasting the template.
 */
const CONFIRM_LINK = "{{trigger_link.Vhy67IeepE1SPZiXKSAl}}";

function heading(text: string): string {
  return `<p style="margin:28px 0 8px;font-family:${font.display};font-size:22px;line-height:28px;font-weight:400;color:${colour.content}">${escapeHtml(text)}</p>`;
}
function list(items: string[]): string {
  return `<ul style="margin:0 0 16px;padding-left:20px;font-family:${font.sans};font-size:15px;line-height:24px;color:${colour.content}">${items.map((i) => `<li style="margin:0 0 6px">${i}</li>`).join("")}</ul>`;
}

function readMore(label: string, href: string): string {
  return `<p style="margin:8px 0 16px;font-family:${font.sans};font-size:15px;line-height:24px;color:${colour.content}"><a href="${href}" target="_blank" style="color:${colour.secondary};text-decoration:underline">${escapeHtml(label)}</a></p>`;
}
/** The quiet invitation at the foot of each education email: never the main point of the email. */
function discreetCall(): string {
  return fineprint(`If you would like to talk through your own health with us, our patient office can arrange a <a href="${SITE_WEB}/book/" target="_blank" style="color:${colour.secondary};text-decoration:underline">short discovery call</a>.`);
}
const signOff = paragraph("Warm regards,<br />Dr Gina Schoeman<br />Founder and Medical Director, The Schoeman Clinic");
const LIST_REASON = "You are receiving this email because you joined the women's health list on theschoemanclinic.com. You can unsubscribe at any time with the unsubscribe link in this email.";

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
  "not-seen-6-months-invitation": {
    subject: "It has been a while. We would love to see you",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Reply \"schedule\" and we will be in touch to find a time.",
      eyebrow: "The Schoeman Clinic",
      title: { before: "We would love to ", accent: "see you" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("It has been a little while since we last saw you at The Schoeman Clinic, and we wanted to say hello."),
        paragraph("Health changes over time, and so do our goals. A check-in is a chance to look at how you are feeling now, review what is working, and plan what comes next, at a pace that suits you."),
        paragraph("<strong>If you would like to come in, simply reply to this email with the word &ldquo;schedule&rdquo;</strong> and one of the team will reach out to find a time that works for you."),
        paragraph("With warm regards,<br />The team at The Schoeman Clinic"),
      ].join("\n"),
      reason: "You are receiving this because you are a patient of The Schoeman Clinic. You can unsubscribe at any time with the unsubscribe link in this email.",
    }),
  },
  "enquiry-follow-up-day-02": {
    subject: "How we work at The Schoeman Clinic",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "One doctor, the whole picture, and a plan made for you.",
      eyebrow: "The Schoeman Clinic",
      title: { before: "How we ", accent: "work" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("Thank you again for getting in touch. Many people come to us after a long search for answers, so we wanted to share how we work."),
        paragraph("Every patient sees one doctor who looks at the whole picture: hormones, metabolism, gut, brain and heart health together, rather than one part at a time. Your journey starts with blood tests and an initial consultation, followed by a plan made for you."),
        paragraph("<strong>If you would like to talk it through, simply reply to this email with the word &ldquo;schedule&rdquo;</strong> and one of the team will be in touch to arrange your free 15-minute discovery call."),
        paragraph("Warm regards,<br />The Schoeman Clinic team"),
      ].join("\n"),
      reason: "You are receiving this email because you contacted The Schoeman Clinic. You can unsubscribe at any time with the unsubscribe link in this email.",
    }),
  },
  "enquiry-follow-up-day-10": {
    subject: "Your questions, answered",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "A few things people often ask before they book.",
      eyebrow: "The Schoeman Clinic",
      title: { before: "Your questions, ", accent: "answered" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("A few things people often ask before booking with us."),
        paragraph("<strong>Do I need a GP referral?</strong> No."),
        paragraph("<strong>Can I be seen online?</strong> Yes. We offer online consultations, as well as appointments at Harley Street and in Wimbledon."),
        paragraph("<strong>What happens first?</strong> A short registration, your blood tests, and then your initial consultation with your doctor."),
        paragraph("<strong>What does it cost?</strong> Our fees are on our website, and our team is happy to talk you through them."),
        paragraph("<strong>If you would like to talk it through, simply reply to this email with the word &ldquo;schedule&rdquo;</strong> and one of the team will be in touch to arrange your free 15-minute discovery call."),
        paragraph("Warm regards,<br />The Schoeman Clinic team"),
      ].join("\n"),
      reason: "You are receiving this email because you contacted The Schoeman Clinic. You can unsubscribe at any time with the unsubscribe link in this email.",
    }),
  },
  "enquiry-follow-up-day-21": {
    subject: "We are here when you are ready",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Reply \"schedule\" whenever the time is right.",
      eyebrow: "The Schoeman Clinic",
      title: { before: "Here when ", accent: "you are ready" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("We will not keep filling your inbox. When the time is right, we would be glad to help."),
        paragraph("<strong>Simply reply to this email with the word &ldquo;schedule&rdquo;</strong> and one of the team will be in touch to arrange your free 15-minute discovery call. You can also call us on +44 (0)20 3006 3224."),
        paragraph("Warm regards,<br />The Schoeman Clinic team"),
      ].join("\n"),
      reason: "You are receiving this email because you contacted The Schoeman Clinic. You can unsubscribe at any time with the unsubscribe link in this email.",
    }),
  },
  "womens-health-list-confirm": {
    subject: "Please confirm: the women's health list",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "One click to confirm, and your welcome email will follow.",
      eyebrow: "The women's health list",
      title: { before: "Please confirm ", accent: "your place" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("Thank you for asking to join the women's health list at The Schoeman Clinic. Please confirm that this is your email address, and your welcome email, with the Women's Health &amp; Longevity Guide, will follow straight away."),
        button("Confirm my place", CONFIRM_LINK),
        fineprint("If you did not ask to join, you can ignore this email: you will not be added to the list or hear from us again."),
        paragraph("Warm regards,<br />The Schoeman Clinic team"),
      ].join("\n"),
      reason: "You are receiving this email because this address was entered on theschoemanclinic.com/womens-health-guide/.",
    }),
  },
  "womens-health-list-welcome": {
    subject: "Your Women's Health & Longevity Guide",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Your free guide from Dr Gina Schoeman, and what to expect from the list.",
      eyebrow: "The women's health list · 1 of 7",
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
          "Six short, evidence-based notes from our doctors over your first five weeks, then about one a month",
          "Clear answers to the questions women ask us most: hormones, sleep, weight and energy",
          "First notice of talks, events and new services",
        ]),
        paragraph(`The guide is education, not a diagnosis. If something in it speaks to you, you can read more on <a href="${GUIDE_PAGE}" target="_blank" style="color:${colour.secondary};text-decoration:underline">our website</a> or speak to our patient office about whether our approach is right for you.`),
        paragraph("Warm regards,<br />Dr Gina Schoeman and The Schoeman Clinic team"),
        fineprint("You can leave the list at any time with the unsubscribe link in every email."),
      ].join("\n"),
      reason: LIST_REASON,
    }),
  },

  "womens-health-list-day-03": {
    subject: "Why your hormones are only part of the story",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Hormones work within a network. Understanding the network changes the questions you ask.",
      eyebrow: "The women's health list · 2 of 7",
      title: { before: "Your hormones are only ", accent: "part of the story" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("When energy, sleep, mood or weight change in your late thirties or forties, hormones are a natural first thought, and often a correct one. Oestradiol, progesterone, testosterone and thyroid hormones all shift with time, and those shifts can be felt long before periods stop."),
        paragraph("But hormones do not act alone. They sit within a network that includes metabolism, immunity, digestion, the nervous system and your environment. Poor sleep raises the stress response; the stress response changes blood sugar; blood sugar affects energy and appetite. Low iron, an underactive thyroid or a sleep disorder can feel remarkably like perimenopause."),
        heading("Why this matters"),
        paragraph("Treating one number in isolation can miss the reason you feel the way you do. A whole-person assessment looks at how these systems interact, so that any treatment, including hormone therapy where it is appropriate, is chosen for you rather than for a symptom."),
        heading("One thing to try this week"),
        paragraph("Write down the three changes that bother you most, when each started, and anything that makes them better or worse. Patterns over a few weeks tell your doctor far more than a single bad day."),
        readMore("Read: One doctor, four disciplines, one picture of your health", `${SITE_WEB}/one-doctor-four-disciplines-one-picture-of-your-health/`),
        readMore("Our four-pillar methodology", `${SITE_WEB}/methodology/`),
        signOff,
        discreetCall(),
      ].join("\n"),
      reason: LIST_REASON,
    }),
  },
  "womens-health-list-day-07": {
    subject: "Eating well but still gaining weight?",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Midlife weight change is rarely about willpower. Here is what is often going on.",
      eyebrow: "The women's health list · 3 of 7",
      title: { before: "Eating well, but ", accent: "still gaining weight?" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("It is one of the most common things women tell us: nothing about my diet has changed, yet my body has. Weight often settles differently in midlife, more around the middle, and the scales alone rarely explain why."),
        heading("What is often going on"),
        paragraph("Muscle mass gradually declines unless it is actively maintained, and muscle is where much of our glucose is used. Sleep becomes lighter, which affects appetite hormones. And tissues can become less responsive to insulin, so the body produces more of it to keep blood sugar steady. In the early stages, a standard glucose test can still look normal."),
        paragraph("Hormonal change contributes, but weight is not a reliable measure of hormone status, and very restrictive dieting often makes things worse by costing muscle."),
        heading("What tends to help"),
        list([
          "Enough protein at each meal, and plenty of fibre-rich foods",
          "Strength training at least twice a week, alongside regular walking",
          "A strength or fitness goal next to any weight goal",
          "Asking your doctor about your cardiometabolic risk: HbA1c, lipids, blood pressure and waist measurement",
        ]),
        paragraph("In a large trial of adults at high risk of diabetes, a structured lifestyle programme reduced new cases by 58 per cent compared with placebo. Habits are powerful when they are specific and sustained."),
        readMore("Read: Insulin resistance and weight gain", `${SITE_WEB}/insulin-resistance/`),
        readMore("Read: What makes GLP-1 results last", `${SITE_WEB}/glp-1-medications-what-still-determines-whether-it-lasts/`),
        signOff,
        discreetCall(),
      ].join("\n"),
      reason: LIST_REASON,
    }),
  },
  "womens-health-list-day-12": {
    subject: "What brain fog and poor sleep may be telling you",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Concentration and sleep are closely linked, and both are worth taking seriously.",
      eyebrow: "The women's health list · 4 of 7",
      title: { before: "What brain fog and poor sleep ", accent: "may be telling you" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("Losing words mid-sentence, rereading the same paragraph, waking at three in the morning and not getting back to sleep. These experiences are common in midlife, and they are real."),
        heading("The connection"),
        paragraph("Fluctuating oestrogen affects temperature regulation and the brain's sleep and mood pathways, and disrupted sleep in turn makes concentration harder. But brain fog has other causes worth ruling out: low iron or B12, thyroid disease, medication effects, anxiety and low mood. Loud snoring, pauses in breathing or marked daytime sleepiness can point to sleep apnoea, which is under-recognised in women."),
        heading("A rhythm for recovery"),
        list([
          "Wake and sleep at regular times, including at weekends",
          "Get daylight in your eyes within an hour of waking",
          "Keep the bedroom cool, dark and quiet",
          "Give yourself a wind-down hour without screens or work",
        ]),
        paragraph("For two weeks, keep a simple sleep and energy diary. It is one of the most useful things you can bring to an appointment. Wearables can show patterns, but they cannot diagnose a sleep disorder."),
        paragraph("Sudden or worsening problems with memory, speech, vision or weakness need urgent medical attention."),
        readMore("Read: Oestrogen, mood, memory and brain health", `${SITE_WEB}/effects-of-estrogen-on-cognition-mood-and-degenerative-brain-diseases/`),
        readMore("Sleep disturbance assessment", `${SITE_WEB}/sleep-disturbance/`),
        signOff,
        discreetCall(),
      ].join("\n"),
      reason: LIST_REASON,
    }),
  },
  "womens-health-list-day-18": {
    subject: "The health markers every woman should understand",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "The right test is one that informs a decision. These are the foundations.",
      eyebrow: "The women's health list · 5 of 7",
      title: { before: "The health markers every woman ", accent: "should understand" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("There has never been more testing available, and never more confusion about what it means. Our starting principle is simple: the right test is one that informs a decision about your care."),
        heading("The foundations"),
        list([
          "<strong>Blood pressure</strong>, which you can check at home or at a pharmacy",
          "<strong>Full blood count and ferritin</strong>, for anaemia and iron stores",
          "<strong>Thyroid function</strong>, often relevant to fatigue, weight and mood",
          "<strong>HbA1c or glucose</strong>, for blood sugar regulation",
          "<strong>Lipids</strong>, as a starting point for heart risk",
          "<strong>Kidney and liver function</strong>",
        ]),
        heading("When more detail helps"),
        paragraph("Depending on your history, a doctor may add hormone tests, vitamin D or B12, ApoB or lipoprotein(a) to refine heart risk, or a bone density scan when fracture risk suggests it. For typical menopause symptoms after 45, diagnosis is usually based on symptoms rather than a hormone blood test."),
        heading("Normal is not always the whole story"),
        paragraph("A result inside the reference range does not exclude every problem, and a result just outside it does not always mean disease. Context, trends over time and how you feel all matter."),
        paragraph("Before any test, it is worth asking three questions: what will this tell us, how reliable is it, and how would the result change my care?"),
        readMore("Read: Normal blood tests but still exhausted?", `${SITE_WEB}/your-bloods-came-back-normal-why-do-you-still-feel-exhausted/`),
        readMore("Our diagnostics", `${SITE_WEB}/diagnostics/`),
        signOff,
        discreetCall(),
      ].join("\n"),
      reason: LIST_REASON,
    }),
  },
  "womens-health-list-day-25": {
    subject: "What does your future health look like?",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "Healthspan is the number of years lived with strength and independence. You can invest in it now.",
      eyebrow: "The women's health list · 6 of 7",
      title: { before: "What does your ", accent: "future health", after: " look like?" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("Lifespan is how long we live. Healthspan is how many of those years we live with strength, independence and a clear mind. The decisions that shape it are made long before we notice them."),
        paragraph("In one large study, women who kept four or five healthy habits in midlife lived around ten more years after 50 free of cancer, heart disease and type 2 diabetes than those who kept none. It is an observational finding, not a promise, but the direction is clear."),
        heading("Three investments that compound"),
        paragraph("<strong>Strength.</strong> Muscle supports mobility, glucose control and balance. Strength training at least twice a week matters more with every decade."),
        paragraph("<strong>Bone.</strong> Bone loss accelerates around menopause. Resistance and weight-bearing exercise, enough calcium and vitamin D, and an assessment of your fracture risk all help."),
        paragraph("<strong>Heart.</strong> Heart disease remains a leading cause of death in women. Know your blood pressure, your lipids and your family history, and discuss your individual risk."),
        heading("Picture yourself at 80"),
        paragraph("What do you want to be able to do: carry your shopping, travel, play on the floor with grandchildren? Work backwards from that, and choose one action this month that moves you towards it."),
        readMore("Read: Gut health and ageing, more than digestion", `${SITE_WEB}/the-gut-is-not-just-about-digestion-it-is-about-how-you-age/`),
        readMore("Healthy ageing and longevity care", `${SITE_WEB}/longevity/`),
        signOff,
        discreetCall(),
      ].join("\n"),
      reason: LIST_REASON,
    }),
  },
  "womens-health-list-day-35": {
    subject: "Is personalised medicine right for you?",
    html: renderEmail({
      siteUrl: SITE,
      preheader: "How we work, who it suits, and how to take the next step if you would like to.",
      eyebrow: "The women's health list · 7 of 7",
      title: { before: "Is personalised medicine ", accent: "right for you?" },
      body: [
        paragraph("Dear {{contact.first_name}},"),
        paragraph("Over the past few weeks we have looked at hormones, metabolism, sleep, blood tests and long-term health. The thread running through all of them is that women are individuals, and their care should be too."),
        heading("How we work"),
        paragraph("Our approach brings together four disciplines: conventional medicine, hormone therapy, functional medicine and longevity medicine. In practice, that means we listen first, select investigations that answer a real question, agree a personalised plan with you, and then review the results and refine it over time."),
        heading("Who it tends to suit"),
        list([
          "Women whose symptoms have been put down to age or stress without a clear explanation",
          "Women considering hormone therapy who want an individual assessment of benefits and risks",
          "Women who feel broadly well but want to understand and protect their future health",
        ]),
        heading("If you would like to talk"),
        paragraph("A discovery call is a short, no-obligation conversation with our patient office about what you are experiencing and whether our approach is right for you."),
        button("Arrange a discovery call", `${SITE_WEB}/book/`),
        linkFallback(`${SITE_WEB}/book/`),
        paragraph("Whether or not you take that step, we will keep sending occasional, evidence-based notes on women's health. Thank you for reading."),
        readMore("Patient stories", `${SITE_WEB}/testimonials/`),
        signOff,
      ].join("\n"),
      reason: LIST_REASON,
    }),
  },
};

const dir = path.join(process.cwd(), "ghl/emails");
for (const [name, { subject, html }] of Object.entries(emails)) {
  // ASCII only: GoHighLevel's code box (and a clipboard without a UTF-8 locale) turns "é" into "√©",
  // so every other character goes out as a numeric entity, which survives any paste.
  const ascii = html.replace(/[^\x00-\x7F]/gu, (c) => `&#${c.codePointAt(0)};`);
  writeFileSync(path.join(dir, `${name}.html`), ascii);
  writeFileSync(path.join(dir, `${name}.subject.txt`), `${subject}\n`);
}
console.log(`Wrote ${Object.keys(emails).length} emails to ghl/emails/`);
