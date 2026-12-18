## How to use this page

This is the one list of what we need from you, in order of priority. Everything else in the knowledge base is information: how Clinic Hub works, the guides and the wording of each message. Work from this page, and answer in the knowledge base or by one reply to the project team. We update the list as items are done.

**Why the order.** The first group stops us finishing the first usable version this month. The second group is needed before we go live in January. The third can wait until after go-live.

## This week

| # | What we need | Why | How |
| --- | --- | --- | --- |
| 1 | Read the **[Messages](/knowledge-base/messages)** page and tell us any wording to change. Answer its questions: the WhatsApp box on the registration form, who may release results, the three-day reminder wording | The reminders are built and wait for your agreement before they are switched on | Write on the page or reply once to the project team |
| 2 | **TDL.** **Answered** (12 to 16 December): the SCHOEMAN account only; orders sent to TDL electronically, with a QR code sent to the patient by email or WhatsApp as a backup; the wording for patients is agreed; preliminary or corrected results wait for a doctor (built). **Waiting on TDL**: Mark Barretto to confirm TDL accepts electronic orders, and to set up the Azure access for results | The electronic order and the patient's QR code are built once TDL confirms; results then arrive in Clinic Hub by themselves | Nothing from you; George follows up with TDL |
| 3 | Check the **cancellation fees** on Booking settings, tell us the fee for the **60-minute follow-up**, and agree the **card consent wording** on the [Messages](/knowledge-base/messages) page. We use Stripe as the card provider | Saved cards and the late-cancellation fee are built and wait for your agreement before they are switched on | Reply |
| 4 | Which appointment types **need bloods before the visit**, and which should be **bookable online** (none are yet, so the public booking page says online booking is not open) | The blood reminders follow the first list; the booking page offers the second | Reply with the lists, or an admin sets them under Booking settings |
| 5 | **Full addresses for Harley Street and Wimbledon**, as patients should see them in reminders | They are added as locations and the reminders give the address | Reply, or an admin adds them under Booking settings |
| 6 | **Prescriptions by email.** Each pharmacy's email address, each doctor's signature image and GMC number, and **written confirmation from the pharmacies that they accept a prescription signed with a signature image**. UK rules ask for an advanced electronic signature on electronic prescriptions, so please ask them. Please also have each pharmacy confirm its address, and that it is content to receive prescriptions by email | It is built and stays switched off until then | Add the addresses under Prescriptions; each doctor adds their signature on their profile; forward the pharmacies' replies |

## Before we go live

| # | What we need | Why | How |
| --- | --- | --- | --- |
| 7 | **SignatureRx.** The connection with PCCA and SignatureRx, and each doctor's integration code (CloudRx is item 9) | A doctor cannot send a prescription from Clinic Hub until the codes are in | Base email B on the [Roadmap](/knowledge-base/roadmap#base-emails) |
| 8 | **AssemblyAI.** **Done** (8 December): the clinic's account is connected, its agreement is in place and call recording was tested end to end | Call recording is on | Nothing more needed |
| 9 | **CloudRx (Molecule).** **Done on your side** (12 December): the four prescribing doctors' names, emails and GMC numbers went to CloudRx on 14 December. Still to do: **please change the CloudRx portal password** shared by email on 3 December, and share logins only through the password manager. Please check each doctor's GMC number is on their Clinic Hub profile (Team and settings) | A doctor can send prescriptions to CloudRx from Clinic Hub once CloudRx adds each prescriber | Change the password |
| 10 | **Anthropic developer account.** **Done** (11 December): the account is in the clinic's name and the key is in place. Claude never receives a patient's name, address, date of birth, email or phone (decided 11 December) | Letter drafts and the assistant are switched on once George sets the two switches | Nothing more needed |
| 11 | **The clinic's AI and research choices.** Agree the privacy notice wording for sending records to Anthropic when the team asks the assistant, and for anonymised research; agree the new consent wording "Environmental data from my area"; and approve a paid weather data service (Open-Meteo) for environmental data. Then decide on the overnight work: Claude reviewing records with something new each night and reading the week's signed notes for a digest sends records and notes to Anthropic in bulk, so the data protection impact assessment should cover it before we turn on `AI_OVERNIGHT_ENABLED`. Also agree the flag rules (out of range now, drifting over three or more results, out of range more than once, close to the edge of the range) and whether some markers need different rules | The assistant, research outcomes, environmental data, overnight reviews and the weekly digest are built and switched off until then. Flags and research figures already run every night | Reply, or on a call |
| 12 | **Stripe webhook check.** **Done** (11 December): the webhook and a restricted key were set up on the call | Payments and refunds are recorded in Clinic Hub | Nothing more needed |
| 13 | **GoHighLevel telephone registration.** **Done** (8 December): the regulatory bundle is registered | The phone system, texts after a missed call and Conversations | Nothing more needed |
| 14 | **Wearables.** **Oura and WHOOP: done** (11 December). **Garmin:** the developer account is set up (12 December) and George creates the app; afterwards **please change the Garmin password**, as it was shared by email. **Helio (Zepp)** and **Hume:** George has asked both for developer access and is waiting for their replies | Each wearable is connected once its keys are in | Change the Garmin password once George confirms the app is set up |
| 15 | **GutMap, Regenerus and Nordic.** **Answered** (17 December): they are tracked in Clinic Hub under **Labs, Specialist tests** (built 18 December): from ordering to the report, with a list of tests waiting for results and those waiting for a doctor. Ordering straight from their catalogues comes later, once each provider shares an API | | Nothing more needed for now |
| 16 | **Supplements for your letters.** The supplements spreadsheet, your discount codes and the Healf storefront link | So each letter can end with a summary of supplements and where to buy them | Send the three items |
| 17 | **Moving from Semble.** Decided (18 December): existing patients come across with the Semble migration, which also brings them onto the new consent. Please share **a full Semble patient export or an API key, through the password manager** (never by email), and tell us who in the clinic checks the data once it is across | Nothing moves until we have the export | Through the password manager |
| 18 | **Your domain.** The website and portal move to the clinic's domain on **Tuesday 15 December**, with Giedrius and the GoDaddy account | Going live on your own address | Giedrius and George on Tuesday |
| 22 | **NHS medicines information.** Eligibility, product and organisation details are **approved** (12 December). Next, George submits the assurance for NHS Web Content; once that is approved, NHS England sends the connection agreement for **you to accept** | The medicine information box shows NHS guidance; until then it uses the test service | George tells you when the agreement arrives |
| 23 | **The clinical notes prototype.** **Done** (11 December): the note form and the patient record now follow your prototype (sections side by side, shortcuts, linked appointment, admin tasks, follow-up and bloods brief, tabs and a quick brief) | | Nothing more needed |
| 24 | **Natural Dispensary and Amrita.** How supplement orders are placed with each (an online account, email or an ordering system) and whether they send updates on dispatch | Decides how supplement orders and their status show in the patient portal | Reply |
| 25 | **Office manager, general admin and PA access.** What each should see and do: for example money and invoices, the admin overview, patient records, results, prescriptions | Clinic Hub has admin and PA logins today; an office manager login is added once its access is agreed. The admin overview is open to admins and PAs | Reply, or on a call |
| 26 | **Each clinician's working hours** in Booking settings: days, times and location | The diary shows free time from these hours, and online booking offers times within them. None are set yet, so the diary shows no free time | An admin adds them under Booking settings, or reply with the hours |
| 27 | **Tidy GoHighLevel tasks.** Close GoHighLevel's six "(Example)" tasks and old test tasks | They show as overdue on the admin overview | In GoHighLevel, or tell us to leave them |
| 28 | **MetricFlow's AI receptionist.** Clinic Hub keeps admin details (next appointment, where orders went, what is unpaid; never clinical detail) on each patient's GoHighLevel contact for it. MetricFlow needs a **data processing agreement** with the clinic and a place in the **DPIA**, like GoHighLevel | Appointment types and pharmacy names can hint at the reason for care | Systemised To Scale sends the agreement |

| 29 | **Onboarding forms.** **Done** (18 December): the December registration and consent form, with a drawn signature, and one medical history questionnaire with the women's or men's part by sex at birth | New patients complete them in the portal | Nothing more needed |
| 30 | **Wording to check on your forms.** **(a)** The form says "We never share your details with anyone", which contradicts the consent statement about the services the clinic uses (GoHighLevel, Stripe, the labs): please reword it. **(b)** The payment card text promises a card taken at every booking and charges beyond the late-cancellation fee; Clinic Hub only charges the late-cancellation fee by hand. **(c)** The privacy notice should name WhatsApp, GoHighLevel and the women's health email list | So the forms match what Clinic Hub does | Reply with the new wording |
| 31 | **Patients brought across from Semble with no news choice.** The six-month invitation skips anyone who chose "care only"; patients imported without a registration form have no choice recorded. Should they be invited, or only once they have completed the new form? | Decides who the "not seen for six months" invitation reaches | Reply, ideally with your data protection lead |
| 32 | **The twelve-week bridge page.** Please confirm the wording about inflammation and cellular health | The page is live by direct link only | Reply |

## After go-live

| # | What | Note |
| --- | --- | --- |
| 19 | Packages and clinical pathways | Planned, once notes, orders and follow-ups are in use |
| 20 | Giving Claude access to the website on GitHub | A short call after go-live |
| 21 | A call with the clinic team | To go through the portal together |

## What is done on our side

- Specialist tests under Labs: gut, DNA, microbiome, DUTCH, mycotoxin and environmental tests tracked from ordering to the report (18 December).
- The admin pipeline in Clinic Hub, replacing the admin spreadsheet: enquiries, booked, bloods pending, seen and follow-up due, with the six-month invitation sent through GoHighLevel (18 December).
- The December registration and consent form with a drawn signature, and the medical history questionnaire (18 December).
- Call recording with AssemblyAI is connected on the clinic's account and tested end to end: a recorded call becomes a draft note on the patient's record (8 December).
- The GoHighLevel telephone registration is done (8 December).

- The dashboard boxes open their list when clicked, and its fourth box shows the follow-up still to do today.
- Letters: a doctor writes a consultation letter, edits and signs it; it opens as a PDF with their signature, and a doctor or PA can share it with the patient.
- Reminders before appointments, sign-off and release as two steps, registration of children by a guardian, saved cards with the late cancellation fee, and prescriptions by email. Reminders, cards and prescriptions by email stay switched off until your answers above.
- WhatsApp alongside every patient email, ready for when the messaging system is connected.
- Electronic signatures in the portal, letters to the GP, a timeline of what was sent, results still awaited, and patients' messages filed into notes.
- Follow-up after each appointment: the day's patients with five steps each (letter, tasks, prescription, referral, special investigations), replacing the separate tracker.
- Letter drafts: Claude drafts a consultation letter from the doctor's note for the doctor to check and sign. Switched off until the Anthropic account above is set up.
- A Letters page across all patients, and team messages that read more like a chat app.
- Send to CloudRx: a doctor sends an approved repeat to CloudRx, which posts the medicine to the patient. It switches on when CloudRx's keys arrive (item 9).
- Locations: Harley Street, Wimbledon and Virtual (which replaces "Online"), each with its address under Booking settings.
- Patient messages bring across GoHighLevel's whole history by themselves and keep it as long as GoHighLevel does; an Unread view, with contacts who are not patients counted too.
- Clinic intelligence: a Library of the clinic's protocols and example letters, an assistant that answers from a patient's record, across patients or from the library with its sources, suggested follow-up from the note, research outcomes from consenting patients, and environmental data by area. Switched off until items 10 and 11.
- Every sign-in starts on the Dashboard with the sidebar folded; Follow-up "Everything still to do"; a count on Questions; and switching a team member's account off when they leave.
- This page, the Messages page and the user flow chart.
- The answers you gave on 2 December, now in the flow chart and the messages.
