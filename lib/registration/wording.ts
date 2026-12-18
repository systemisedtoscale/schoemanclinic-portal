/**
 * The wording of the clinic's Registration and Consent Form, December 2026 (Dr Schoeman, 17 December 2026), as the
 * patient reads it. Change REGISTRATION_VERSION in constants.ts whenever any of it changes.
 */

/** Section 5: fees and payment. */
export const FEES = [
  'Please check the cost of your consultation in advance, as fees vary depending on the type of appointment. Our current fees are on our website, and we are happy to send them to you.',
  'New patients pay in full before their appointment. For all other appointments, payment is due three days before the appointment.',
  'You are responsible for all fees and expenses for the services you receive. Insurance companies do not usually cover hormone, longevity or full systems medicine care.',
  'Laboratory tests, medicines from our partner pharmacies and supplements are charged separately from consultation fees, and may be billed directly by the laboratory, pharmacy or supplier. We will always tell you the cost before anything is ordered.',
] as const;

/** Section 5: your payment card. */
export const PAYMENT_CARD = [
  "Keeping your card on file. When you book, we ask you to register a payment card. A registered card is a condition of booking with us. It is saved securely by our payment provider, which meets the card industry's security standard (PCI DSS). The clinic never sees or keeps your full card number. We can only see the card type, the last four digits and the expiry date, so that we can confirm which card is registered.",
  'When we charge your card. We ask you to pay for each appointment before it takes place. By registering your card, you agree that we may charge it for any appointment you have attended that has not yet been paid for, for a late cancellation or missed appointment as set out in our cancellation policy, and for other fees agreed with you in advance, such as a repeat prescription. We will never charge your card for anything else without asking you first, and we will always email you a receipt when a charge is taken.',
  'Changing your card. Your card must stay on file while you have appointments booked. You can replace it with another card at any time. If you remove your card without registering a new one, we will not be able to hold your bookings, and any future appointments will be cancelled. Removing your card does not affect any fees already due.',
  'How long we keep your details. Your card stays saved with our payment provider while you are a patient of the clinic, and is removed when you stop being a patient. We keep records of payments for six years, as UK tax law requires. Our Privacy Notice explains this in more detail.',
  'If a fee remains unpaid after we have reminded you, we may pause further appointments and repeat prescriptions until the account is settled.',
] as const;

/** Section 5: cancelling or rescheduling. */
export const CANCELLATIONS = [
  "We ask for at least 48 hours' notice to cancel or reschedule an appointment. Weekends and UK bank holidays aren't counted in those 48 hours, and all times are UK time (GMT/BST).",
  'Our team is available Monday to Friday, 9am to 5pm UK time. Messages that reach us outside these hours are treated as received when the clinic next opens. For example, a message sent at 8pm on a Wednesday is treated as received at 9am on Thursday, and for a Monday 10am appointment we would need to receive your message by 10am on the previous Thursday.',
  "If we receive less than 48 hours' notice, or you're unable to attend, a late cancellation fee equal to your full consultation fee applies. If you have already paid for the appointment, that payment is kept. If you have not, the fee is taken from the card you registered when booking. This is the only charge for a late cancellation or missed appointment.",
  "If you cancel with at least 48 hours' notice, any payment you have made for that appointment is refunded.",
  'If you arrive late, or join an online appointment late, your appointment will still finish at its scheduled time so the next patient is not kept waiting, and the full fee applies.',
  'This notice lets us offer your time to patients on our waiting list, and gives them the chance to prepare properly. If something unexpected or serious happens, please talk to us. We will always consider your circumstances with care.',
  'To cancel or reschedule, email info@theschoemanclinic.com or call +44 (0)20 3006 3224, Monday to Friday, 9am to 5pm UK time.',
] as const;

/** Section 5: your ongoing care. */
export const ONGOING_CARE = [
  'After a consultation we usually reply to up to two brief follow-up emails. If the matter is more complex, we will arrange a short paid video appointment so your doctor can give it proper time.',
  'Please let us know of any special needs or requests when booking.',
  'To keep your treatment safe and effective, we ask you to see your doctor at least once a year, and to have the monitoring, scans or blood tests they recommend.',
  'Your doctor will prescribe enough treatment to last until your next follow-up appointment. If you miss your follow-up and need a repeat prescription, there is a charge of £30. This is usually issued for two months as a one-off bridge until you can be seen, and our team will be in touch to book your follow-up. Prescriptions continue only while your monitoring and reviews are up to date.',
  'For online consultations, please join from somewhere quiet and private, and tell your doctor where you are at the start of the appointment, as this can affect what can be prescribed and how medicines are delivered.',
  'You remain responsible for keeping up to date with age- and sex-appropriate screening, unless the clinic refers you for it.',
  'The clinic has a zero-tolerance policy towards rudeness or abuse of any kind directed at our staff, and may decline or end its services if this happens.',
] as const;

/** Section 6: the statements the patient confirms. */
export const CONSENT_STATEMENTS = [
  'I confirm the information I have given is accurate and complete to the best of my knowledge. I will tell the clinic about any changes to my health, medications or contact details.',
  'I have read and agree to the Privacy Notice and the Terms of Treatment and Fees linked above, including the fees, payment and cancellation policy in Section 5.',
  "I consent to The Schoeman Clinic recording and using my personal and health information to provide my care, and sharing it where needed with my GP, consultants, therapists, laboratories, pharmacies and other professionals involved in my care, and with the clinic's secure payment provider to process payments. I understand the clinic may also share information with debt collection, credit reference or fraud prevention agencies, and will not disclose it to any other parties.",
  "I consent to assessment and treatment by the clinic's doctors, which may include blood and other laboratory tests, prescriptions, injections, supplements, and diet and lifestyle recommendations. Each treatment will be explained to me and I may ask questions or decline at any time.",
  'I understand that The Schoeman Clinic provides hormone, longevity and full systems medicine, including bio-identical (body-identical) hormone therapy. This may include advanced biomarker, hormonal and functional tests and treatments that are not routinely offered in standard care. The evidence for some of these is still developing, results vary from person to person, and no particular outcome can be guaranteed. This care is in addition to, and not a replacement for, my GP and any other specialists I see.',
  "I understand that my clinician may sometimes recommend a medicine 'off-label', meaning a licensed medicine used in a way that is different from its UK licence. I may also be prescribed unlicensed medicines, including compounded (specially made) medicines such as some bio-identical hormone preparations. My clinician will discuss the reasons, expected benefits, risks and any alternatives with me before anything is prescribed. I understand the leaflet that comes with the medicine may not reflect how I have been advised to use it, and that I can decline.",
  'I understand that my treatment may include intramuscular (IM) injections, given into a muscle by a trained clinician. Possible side effects include temporary pain, redness, swelling or bruising at the injection site, and feeling faint. Rarely, infection, nerve or tissue injury, or an allergic reaction (including anaphylaxis) can occur. Before each injection I will tell the clinician about any allergies, blood-thinning medicines, bleeding disorders, pregnancy or changes to my health.',
  'I understand that any medicine, injection or supplement prescribed or supplied to me by the clinic is for my personal use only. I will not share, sell or pass it on to anyone else. I will use it only as directed, store it safely and out of reach of children, and return unused medicines and used sharps for safe disposal.',
  'I understand the clinic does not provide emergency care. In an emergency I will call 999 or go to A&E. I will stay registered with a GP for urgent and routine care outside the clinic.',
  'I understand I have the right to access and amend my information, and that I can change my consent at any time by asking the clinic for a new consent form.',
] as const;

/** Staying in touch: how the clinic contacts patients about their care, and the choice about news. */
export const STAYING_IN_TOUCH = [
  'We will always contact you about your care, including appointments, blood test instructions, results and consultation letters. We do this by email, WhatsApp, text message, telephone and voicemail, as these are needed for us to care for you effectively. We never share your details with anyone.',
  'We would also like you to hear from the doctors directly, about what they are researching, new innovations, and what is changing in longevity and full systems medicine. You can change your choice at any time.',
] as const;
