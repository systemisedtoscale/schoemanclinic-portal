/**
 * The clinic's Medical History Questionnaire, December 2026 (Dr Schoeman, 16 and 17 December 2026), as data. The
 * form is drawn from it and the answers are checked against it. Change QUESTIONNAIRE_VERSION whenever a question
 * changes. A question with `sex` is asked only of patients whose sex at birth it names: the women's or men's part.
 */
export const QUESTIONNAIRE_VERSION = "2027-01";

export type Question = {
  id: string;
  label: string;
  hint?: string;
  required?: boolean;
  sex?: "F" | "M";
} & (
  | { type: "text" | "textarea" | "date" }
  | { type: "single"; options: readonly string[] }
  | { type: "multi"; options: readonly string[]; groups?: readonly { title: string; options: readonly string[] }[] }
);

export type Section = { id: string; title: string; intro?: string; questions: readonly Question[] };

const YES_NO = ["Yes", "No"] as const;
const YES_NO_UNSURE = ["Yes", "No", "Not sure"] as const;
const ONE_TO_TEN = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] as const;

const DIAGNOSES = [
  { title: "Heart and circulation", options: ["High blood pressure", "Heart disease", "Heart rhythm problem", "Stroke or TIA", "Blood clot (DVT or PE)", "High cholesterol"] },
  {
    title: "Metabolic and hormonal",
    options: ["Type 1 diabetes", "Type 2 diabetes", "Prediabetes or insulin resistance", "Underactive thyroid", "Overactive thyroid", "Hashimoto's or Graves' disease", "PCOS", "Adrenal disorder"],
  },
  { title: "Digestive", options: ["IBS", "Crohn's disease", "Ulcerative colitis", "Coeliac disease", "SIBO", "Reflux or GORD", "Gallbladder disease", "Fatty liver or other liver disease"] },
  { title: "Immune and inflammatory", options: ["Rheumatoid arthritis", "Lupus", "Psoriasis", "Eczema", "Asthma", "Hay fever", "Other autoimmune condition"] },
  { title: "Brain and mood", options: ["Depression", "Anxiety", "ADHD", "Migraine", "Epilepsy", "Eating disorder (current or past)"] },
  {
    title: "Other",
    options: ["Cancer (current or past)", "Kidney disease", "Osteoporosis or osteopenia", "Chronic fatigue syndrome or ME", "Fibromyalgia", "Long COVID", "Anaemia", "Sleep apnoea"],
  },
] as const;

const SYMPTOMS = [
  {
    title: "Energy and general",
    options: ["Fatigue", "Afternoon energy dip", "Feeling cold", "Feeling hot or sweating", "Low-grade fever", "Swollen glands", "Frequent colds or infections", "Slow recovery from illness"],
  },
  {
    title: "Digestion",
    options: [
      "Bloating",
      "Wind",
      "Constipation",
      "Diarrhoea",
      "Alternating constipation and diarrhoea",
      "Heartburn or reflux",
      "Nausea",
      "Abdominal pain",
      "Food sensitivities",
      "Undigested food in stool",
      "Blood or mucus in stool",
    ],
  },
  { title: "Mood and mind", options: ["Low mood", "Anxiety", "Irritability", "Mood swings", "Brain fog", "Poor concentration", "Poor memory", "Low motivation"] },
  {
    title: "Head, eyes, ears, nose and throat",
    options: ["Headaches", "Dizziness", "Tinnitus", "Blurred vision", "Dry eyes", "Sinus congestion", "Post-nasal drip", "Mouth ulcers", "Bleeding gums"],
  },
  { title: "Heart and lungs", options: ["Palpitations", "Chest pain", "Breathlessness", "Persistent cough", "Wheezing", "Swollen ankles"] },
  { title: "Muscles and joints", options: ["Joint pain", "Joint stiffness", "Muscle aches", "Muscle cramps", "Muscle weakness", "Back pain"] },
  { title: "Skin, hair and nails", options: ["Acne", "Eczema or dry skin", "Rashes", "Itching", "Easy bruising", "Hair thinning or loss", "Brittle nails"] },
  {
    title: "Hormonal and metabolic",
    options: ["Sugar or salt cravings", "Shaky or irritable if meals are missed", "Excessive thirst", "Weight gain around the middle", "Difficulty losing weight", "Low libido"],
  },
  { title: "Urinary", options: ["Frequent urination", "Urgency", "Waking at night to urinate", "Recurrent urine infections"] },
  { title: "Nervous system", options: ["Numbness or tingling", "Tremor", "Restless legs", "Poor balance"] },
] as const;

const flat = (groups: readonly { options: readonly string[] }[]) => groups.flatMap((g) => g.options);

export const SECTIONS: readonly Section[] = [
  {
    id: "concerns",
    title: "Your concerns and goals",
    questions: [
      { id: "mainConcerns", type: "textarea", required: true, label: "What are your main health concerns? Please list them in order of importance." },
      { id: "goals", type: "textarea", required: true, label: "What are your goals for your health? What would you most like to change or achieve?" },
      { id: "trigger", type: "textarea", label: "Did anything seem to trigger your concerns, such as an illness, stressful event, pregnancy, travel or a new medication?" },
      { id: "betterWorse", type: "textarea", label: "What makes them better or worse?" },
      { id: "alreadyTried", type: "textarea", required: true, label: "What have you already tried (treatments, diets, supplements, practitioners)?" },
      { id: "lastWell", type: "text", label: "When did you last feel really well?", hint: "A month and year, or a stage of life, is enough." },
      { id: "otherConcerns", type: "textarea", label: "Do you have any other health concerns you'd like us to know about?" },
      { id: "lastBloodTest", type: "date", label: "Date of last blood test" },
    ],
  },
  {
    id: "history",
    title: "Medical history",
    questions: [
      {
        id: "diagnoses",
        type: "multi",
        required: true,
        label: "Have you been diagnosed with any of the following? Please tick all that apply.",
        options: ["None of these", ...flat(DIAGNOSES)],
        groups: DIAGNOSES,
      },
      { id: "diagnosesDetail", type: "textarea", label: "For anything you have ticked, please add when it was diagnosed and how it is now" },
      { id: "otherDiagnoses", type: "textarea", label: "Any other diagnosed conditions not listed above?" },
      { id: "surgery", type: "textarea", label: "Surgical history: have you had any operations or procedures?", hint: "What each one was, and the year. Please include cosmetic surgery, and write none if you have had none." },
      { id: "anaesthetic", type: "textarea", label: "Have you ever had a problem with an anaesthetic?" },
      { id: "admissions", type: "textarea", label: "Have you been admitted to hospital for any other reason in the last 5 years?", hint: "Why, and the year." },
      {
        id: "infections",
        type: "textarea",
        label: "Have you had any serious infections?",
        hint: "For example glandular fever, Lyme disease, COVID-19 with lasting symptoms, recurrent UTIs or parasites.",
      },
      { id: "injuries", type: "textarea", label: "Have you had any significant injuries, accidents or head injuries?" },
      { id: "mentalHealth", type: "textarea", label: "Have you received, or are you receiving, mental health support?", hint: "Only share what you're comfortable with." },
      { id: "antibiotics", type: "single", label: "How many courses of antibiotics have you had in the last 5 years?", options: ["None", "1 to 2", "3 to 5", "More than 5", "Not sure"] },
      {
        id: "longTermMeds",
        type: "multi",
        label: "Have you taken any of these regularly for more than 3 months, now or in the past?",
        options: ["Acid-reducing medication (such as omeprazole)", "Steroid tablets", "The contraceptive pill", "Isotretinoin (Roaccutane)", "Antidepressants", "Sleeping tablets", "None of these"],
      },
      { id: "caesarean", type: "single", label: "Were you born by caesarean section?", options: YES_NO_UNSURE },
      { id: "breastfed", type: "single", label: "Were you breastfed as a baby?", options: YES_NO_UNSURE },
      {
        id: "dental",
        type: "multi",
        label: "Do you have any of the following dental work?",
        options: ["Metal or amalgam (silver) fillings", "Amalgam fillings previously removed", "Root canal treatment", "Dental implants", "Gum disease", "None of these", "Not sure"],
      },
    ],
  },
  {
    id: "medications",
    title: "Medications, supplements and allergies",
    questions: [
      { id: "onMedication", type: "single", required: true, label: "Are you currently taking any prescribed medications?", options: YES_NO },
      {
        id: "medications",
        type: "textarea",
        label: "If yes, please list each medication, the dose, how often you take it, and what it's for",
        hint: "Include contraception, HRT, testosterone, inhalers, creams and injections.",
      },
      {
        id: "supplements",
        type: "textarea",
        label: "Are you taking any supplements, vitamins, herbal or homeopathic remedies?",
        hint: "Brand, dose and how often. You are welcome to upload photos of the labels under Documents.",
      },
      { id: "drugAllergies", type: "textarea", required: true, label: "Do you have any allergies to medications?", hint: 'Name and reaction, or write "None".' },
      { id: "foodAllergies", type: "textarea", required: true, label: "Do you have any food allergies or intolerances?", hint: 'Name and reaction, or write "None".' },
      { id: "otherAllergies", type: "textarea", label: "Do you have any other allergies, for example latex, plasters or environmental?" },
      { id: "anaphylaxis", type: "single", required: true, label: "Have you ever had anaphylaxis?", options: YES_NO },
      { id: "adrenalinePen", type: "single", label: "If yes, do you carry an adrenaline pen?", options: YES_NO },
    ],
  },
  {
    id: "womens",
    title: "Women's health",
    questions: [
      { id: "pregnant", sex: "F", type: "single", required: true, label: "Are you currently pregnant, trying to conceive, or breastfeeding?", options: YES_NO },
      {
        id: "cycleNow",
        sex: "F",
        type: "single",
        label: "Which best describes you now?",
        options: ["Regular periods", "Irregular periods", "No periods (other reason)", "Pregnant", "Breastfeeding", "Perimenopausal", "Postmenopausal"],
      },
      { id: "firstPeriodAge", sex: "F", type: "text", label: "Age at first period" },
      { id: "lastPeriod", sex: "F", type: "date", label: "Date of last period" },
      { id: "cycleLength", sex: "F", type: "text", label: "Typical cycle length and period length (days)" },
      {
        id: "womensConditions",
        sex: "F",
        type: "multi",
        label: "Do you have any of the following?",
        options: [
          "Heavy periods",
          "Painful periods",
          "PMS or PMDD",
          "Spotting between periods",
          "Endometriosis",
          "Fibroids",
          "Fertility difficulties",
          "Miscarriage",
          "Hot flushes or night sweats",
          "Vaginal dryness",
          "None of these",
        ],
      },
      { id: "pregnancies", sex: "F", type: "textarea", label: "Number of pregnancies and births", hint: "Please include any complications, such as gestational diabetes or pre-eclampsia." },
      { id: "contraceptionHrt", sex: "F", type: "textarea", label: "Contraception or HRT, current or past", hint: "Type and how long." },
      { id: "smear", sex: "F", type: "text", label: "Date of last cervical screening (smear) and result" },
      { id: "mammogram", sex: "F", type: "text", label: "Date of last mammogram, if applicable" },
    ],
  },
  {
    id: "mens",
    title: "Men's health",
    questions: [
      { id: "conceiving", sex: "M", type: "single", label: "Are you and your partner currently trying to conceive?", options: YES_NO },
      {
        id: "mensConditions",
        sex: "M",
        type: "multi",
        label: "Do you have any of the following?",
        options: ["Low libido", "Erectile difficulties", "Waking at night to urinate", "Weak urine flow", "Low energy or motivation", "Loss of muscle mass", "Fertility difficulties", "None of these"],
      },
      { id: "testosteroneUse", sex: "M", type: "single", label: "Have you ever used testosterone, anabolic steroids or similar?", options: YES_NO },
      { id: "testosteroneDetail", sex: "M", type: "textarea", label: "If yes, please give details" },
      { id: "psa", sex: "M", type: "text", label: "Date and result of last PSA test, if any" },
    ],
  },
  {
    id: "family",
    title: "Family history",
    intro: "Please tell us about health conditions in your close blood relatives (parents, siblings, grandparents and children).",
    questions: [
      {
        id: "familyConditions",
        type: "multi",
        label: "Do any close blood relatives have the following? Please tick all that apply.",
        options: [
          "Heart disease or heart attack before age 60",
          "Stroke",
          "High blood pressure",
          "High cholesterol",
          "Type 1 diabetes",
          "Type 2 diabetes",
          "Thyroid disease",
          "Autoimmune disease",
          "Breast or ovarian cancer",
          "Prostate cancer",
          "Bowel cancer",
          "Other cancer",
          "Dementia or Alzheimer's",
          "Osteoporosis",
          "Mental health conditions",
          "Addiction",
          "Coeliac or inflammatory bowel disease",
          "Blood clotting disorder",
          "None of these",
          "Not known",
        ],
      },
      { id: "familyDetail", type: "textarea", label: "Please add who, and their age at diagnosis", hint: 'For example: "Father, heart attack at 54".' },
      { id: "parents", type: "textarea", label: "Are your parents living?", hint: "If not, their age and cause of death, if you're comfortable sharing." },
      { id: "genetic", type: "textarea", label: "Do you know of any genetic conditions or genetic test results in your family?", hint: "For example BRCA, familial hypercholesterolaemia or haemochromatosis." },
    ],
  },
  {
    id: "lifestyle",
    title: "Lifestyle",
    questions: [
      { id: "height", type: "text", label: "Height", hint: "cm, or feet and inches." },
      { id: "weight", type: "text", label: "Current weight", hint: "kg, or stone and pounds." },
      { id: "weightChange", type: "single", label: "Has your weight changed significantly in the last 12 months?", options: ["Gained", "Lost", "Stable"] },
      { id: "weightChangeDetail", type: "text", label: "If it has changed, how much and why?" },
      { id: "smoking", type: "single", required: true, label: "Do you smoke or vape?", options: ["Never", "Ex-smoker", "Current smoker", "Vape"] },
      { id: "smokingDetail", type: "text", label: "If you are an ex-smoker, the year you stopped; if you smoke, how many a day" },
      { id: "alcohol", type: "single", label: "Alcohol units per week", hint: "A unit is a single measure of spirits or half a pint of beer.", options: ["None", "1 to 7", "8 to 14", "15 to 21", "More than 21"] },
      { id: "drugs", type: "single", label: "Do you use any recreational drugs?", options: ["No", "Occasionally", "Regularly", "Prefer to discuss in person"] },
      {
        id: "diet",
        type: "multi",
        label: "How would you describe your usual diet?",
        options: ["Omnivore", "Vegetarian", "Vegan", "Pescatarian", "Gluten-free", "Dairy-free", "Low-carb or keto", "Intermittent fasting", "Other"],
      },
      { id: "typicalDay", type: "textarea", label: "Describe a typical day of eating: breakfast, lunch, dinner, snacks and drinks" },
      { id: "water", type: "single", label: "Water per day", options: ["Less than 1 litre", "1 to 2 litres", "More than 2 litres"] },
      { id: "caffeine", type: "single", label: "Caffeinated drinks per day", options: ["None", "1 to 2", "3 to 4", "5 or more"] },
      { id: "bowels", type: "single", label: "How often do you usually open your bowels?", options: ["More than 3 times a day", "1 to 3 times a day", "Every other day", "Less often than every other day"] },
      { id: "exercise", type: "textarea", label: "Exercise: type, how often, and for how long" },
      { id: "sleepHours", type: "single", label: "Average hours of sleep per night", options: ["Less than 5", "5 to 6", "7 to 8", "More than 8"] },
      {
        id: "sleepProblems",
        type: "multi",
        label: "Do you have any problems with sleep?",
        options: ["Trouble falling asleep", "Waking in the night", "Waking too early", "Not refreshed on waking", "Snoring", "None"],
      },
      { id: "stress", type: "single", label: "Stress level over the last month", hint: "1 is very low, 10 is very high.", options: ONE_TO_TEN },
      { id: "stressSources", type: "textarea", label: "What are your main sources of stress?" },
      { id: "shiftsTravel", type: "single", label: "Do you work night shifts or travel frequently across time zones?", options: YES_NO },
      { id: "exposure", type: "textarea", label: "Any significant exposure to mould, chemicals, heavy metals or pesticides, at home or work?" },
      { id: "readiness", type: "single", label: "How ready do you feel to make changes to your diet and lifestyle?", hint: "1 is not ready yet, 10 is ready to start now.", options: ONE_TO_TEN },
    ],
  },
  {
    id: "symptoms",
    title: "Symptom checklist",
    intro: "Please tick any symptoms you have experienced regularly in the last 3 months. Skip any that don't apply.",
    questions: [
      { id: "symptoms", type: "multi", label: "Symptoms in the last 3 months", options: flat(SYMPTOMS), groups: SYMPTOMS },
      { id: "symptomsOther", type: "textarea", label: "Anything else about your symptoms you'd like us to know?" },
    ],
  },
];

/** The questions asked of a patient with this sex at birth. */
export function questionsFor(sex: "F" | "M"): Section[] {
  return SECTIONS.map((s) => ({ ...s, questions: s.questions.filter((q) => !q.sex || q.sex === sex) })).filter((s) => s.questions.length > 0);
}
