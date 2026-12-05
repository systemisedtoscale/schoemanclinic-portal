## What it does

A patient's record is where the team keeps everything about one patient. Every doctor, nurse, longevity coach, PA and admin can open any patient's record; the care team says who looks after the patient. Every opening and every change is written to a log nobody can edit.

On the record:

- **Notes.** Clinical notes, written here and final once signed. A signed note is locked: nobody edits or corrects it.
- **Allergies, diagnoses and medicines.** Doctors record diagnoses. Nurses and doctors record allergies. Doctors manage medicines and their supply.
- **Letters and documents.** The team shares letters and documents with the patient; each one records when it was shared and by whom.
- **Forms.** Every form a patient sends is kept, as asked and answered, and cannot be changed.
- **Safeguarding alerts.** Read by the whole clinic team; only doctors add or close them.
- **Guardians.** A PA or admin links a guardian to a patient, and chooses whether they can only view or can also act.
- **Care team.** PAs, admins and doctors keep it up to date from the **Patient list**.
- **Registration, blood tests, call recordings and questions** each have their own part of the record.
- **Over time.** Near the top: the markers that need a look, each with its line across the years. **All trends** lists every marker the patient has had; **Timeline** puts results, medicines, diagnoses, notes, letters and appointments on one dated line.
- **Spotted by Clinic Hub.** What the nightly check found on this patient, each marked Seen, Acting on it or Not relevant by a doctor, nurse or longevity coach. All flags across patients are on the **Flags** page.
- **Worth a closer look** (doctors). Claude reads the whole record and lists what may be worth a closer look, with sources. Doctors mark each point Useful or Not relevant.

## How it works

**Trends and flags.** Each marker is flagged by fixed rules, never AI: out of range now; changing steadily over three or more results (a quarter of the range, or 30% of its usual value, with most steps the same way) towards a limit that matters or further out of range, even inside the range (a value coming back into range, or falling towards a lower limit of zero, is not flagged); out of range more than once; or in the top or bottom tenth of the range. A drifting marker heading for the edge says roughly when it would leave the range at that rate.

**Worth a closer look.** A doctor chooses **Review this record**. Claude gets the same record as Ask the record (names, dates of birth and contact details taken out) plus every numeric result over the years, and returns up to eight points, each citing its sources. The review is saved for doctors who can open the record; a newer review replaces it on screen.

1. **Notes.** A note is a draft until its author chooses **Sign and lock**. The note records, for the CQC, that all available treatment options, customised options and NICE options, and side effects, were discussed, with the options offered. These are fixed once the note is signed.
2. **Draft notes from calls.** A recorded call arrives as a draft note in the clinician's name, to check and sign (see the recording guide).
3. **Letters.** Only doctors sign letters. A doctor's signature is stored privately and read only on the server.
4. **Sharing.** A document is visible to the patient only once it is shared. The share is recorded.
5. **Guardians.** A guardian sees the patient's portal. One who can only view sees no action buttons. A patient cannot remove a guardian: a PA or admin does it from the record.
6. **Safeguarding.** A doctor adds an alert with a type, a severity, a note and a review date. Doctors, nurses, longevity coaches, PAs and admins can read it. Patients and guardians never see it.

## How to try it

Use a fictional patient.

1. Open **Patient list** and choose a patient.
2. Add a note, save it as a draft, then choose **Sign and lock**. Try to edit the signed note: it cannot be changed.
3. Add an allergy and a medicine.
4. Upload a letter or document and share it. Sign in as the patient and open **Letters and documents**.
5. As a doctor, add a safeguarding alert. Sign in as a PA and check that it is nowhere to be seen.
6. As an admin, open **Activity** to see each of these steps in the log.

7. Enter three older results for one marker by hand (**Results → Enter results**), each lower than the last, all inside the range. Open the patient's **Over time**: the marker shows as drifting.
8. Open **Timeline** and filter by Results, then Medicines.

**What you should see:** a longevity coach and a doctor outside the care team can both open the record, and they read the safeguarding alerts too; only a doctor can add or close one.

## Not built yet

- A screen to merge duplicate records. The team decides and archives the extra one.
- A record of when a patient opened a document or a result. Today the log shows when it was shared or released, and who looked from the clinic side.

## To confirm

- Should a PA see that a safeguarding alert exists, without its content?
- Who is reminded when an alert's review date arrives?
