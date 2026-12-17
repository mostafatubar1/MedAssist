const DAY = 86_400_000;
const now = Date.now();
const iso = (offset) => new Date(now + offset).toISOString();

export const DEMO_PATIENT_ID = "10000000-0000-4000-8000-000000000001";

export const demoAnswer = {
  id: "20000000-0000-4000-8000-000000000001",
  question_id: "30000000-0000-4000-8000-000000000001",
  text: "Keeping a short record can make the conversation easier. Note when symptoms began, how long they last, what makes them better or worse, and any changes you notice. Bring that timeline to your appointment so your clinician can review it with you.",
  grounding_confidence: 0.86,
  created_at: iso(-DAY),
  sources: [
    { title: "MedlinePlus — Talking With Your Doctor", url: "https://medlineplus.gov/ency/patientinstructions/000860.htm", snippet: "Preparing symptom details can help make a health visit more useful." },
    { title: "NHS — Getting medical help", url: "https://www.nhs.uk/nhs-services/urgent-and-emergency-care-services/", snippet: "Guidance on choosing routine, urgent, or emergency services." },
  ],
};

export const demoPatientMessages = [
  { id: "patient-q-demo", kind: "question", text: "What information should I track before discussing recurring discomfort with a clinician?", created_at: iso(-DAY - 60_000) },
  { id: demoAnswer.id, kind: "answer", answer: demoAnswer },
];

export const demoQuestionHistory = [
  { id: "history-1", category: "Symptoms", text: "What details should I track before discussing recurring discomfort?", status: "answered", created_at: iso(-DAY), helpful: null },
  { id: "history-2", category: "Preventive care", text: "How should I prepare questions for an annual checkup?", status: "pending", created_at: iso(-3 * 60 * 60_000), helpful: null },
];

export const demoRelatedQuestions = {
  Symptoms: ["What symptom details are useful to record?", "When should a change in symptoms be discussed with a clinician?", "How can I prepare a symptom timeline?"],
  Treatments: ["What questions should I ask before starting a treatment?", "How can I keep track of treatment effects?", "What should I bring to a treatment follow-up?"],
  "Drug interactions": ["What information should I share about medicines and supplements?", "Where can I find reliable medicine safety information?", "What should I ask a pharmacist about interactions?"],
  "Preventive care": ["How can I prepare for a routine health visit?", "What preventive-care records should I keep?", "How often should I review screening recommendations?"],
};

export const demoConsents = [
  { id: "consent-1", patient_id: DEMO_PATIENT_ID, data_category: "Conversation history", shared: true },
  { id: "consent-2", patient_id: DEMO_PATIENT_ID, data_category: "Body map reports", shared: false },
  { id: "consent-3", patient_id: DEMO_PATIENT_ID, data_category: "Profile information", shared: true },
];

export const demoAuditEntries = [
  { id: "audit-1", actor_id: "90000000-0000-4000-8000-000000000021", action: "viewed_conversation_summary", target_id: DEMO_PATIENT_ID, timestamp: iso(-35 * 60_000), prev_hash: "7417e78a3c2ebbc00a20d77d7b07a4a5", hash: "62851c43ab87387525356b7ec90c4874" },
  { id: "audit-2", actor_id: DEMO_PATIENT_ID, action: "updated_consent", target_id: "consent-2", timestamp: iso(-2 * 60 * 60_000), prev_hash: "13c5507f00d3b17cf03a3c606b74a92d", hash: "7417e78a3c2ebbc00a20d77d7b07a4a5" },
  { id: "audit-3", actor_id: "90000000-0000-4000-8000-000000000019", action: "opened_pain_report", target_id: "report-demo-17", timestamp: iso(-2 * DAY), prev_hash: null, hash: "13c5507f00d3b17cf03a3c606b74a92d" },
];

export const demoQueue = [
  { id: "question-1", patient_id: "10000000-0000-4000-8000-000000000011", doctor_id: null, patient_name: "Samira Hassan", text: "I have had recurring headaches and would like to know what details to track before my appointment.", status: "pending", urgency: "priority", created_at: iso(-18 * 60_000) },
  { id: "question-2", patient_id: "10000000-0000-4000-8000-000000000012", doctor_id: "90000000-0000-4000-8000-000000000021", patient_name: "Youssef Nabil", text: "Can you explain how to prepare for a follow-up conversation about lower back discomfort?", status: "pending", urgency: "routine", created_at: iso(-72 * 60_000) },
  { id: "question-3", patient_id: "10000000-0000-4000-8000-000000000013", doctor_id: null, patient_name: "Mariam Adel", text: "My symptoms changed today and I need a clinician to review the new notes.", status: "pending", urgency: "urgent", created_at: iso(-2 * 60 * 60_000) },
  { id: "question-4", patient_id: "10000000-0000-4000-8000-000000000014", doctor_id: "90000000-0000-4000-8000-000000000021", patient_name: "Omar Fawzy", text: "What questions should I bring to my next routine visit?", status: "answered", urgency: "routine", created_at: iso(-DAY) },
];

export const demoMemories = demoQueue.map((question, index) => ({
  id: `memory-${index + 1}`,
  patient_id: question.patient_id,
  doctor_id: "90000000-0000-4000-8000-000000000021",
  patient_name: question.patient_name,
  patient_context: index === 0 ? "Follow-up requested · conversation sharing enabled" : "Review requested",
  updated_at: question.created_at,
  messages: [
    { role: "patient", content: question.text, timestamp: question.created_at },
    { role: "assistant", content: "Keep a brief timeline of when the symptoms began, how they change, and what seems to affect them. Bring the notes to your appointment for review.", timestamp: iso(new Date(question.created_at).getTime() - now + 4 * 60_000), has_reference: true },
    ...(index === 0 ? [{ role: "doctor", content: "I reviewed your notes. Please bring the symptom timeline to your scheduled appointment.", timestamp: iso(-8 * 60_000), has_reference: false }] : []),
  ],
}));

export const demoForumPosts = [
  { id: "forum-1", author: "Dr. Lina Farouk", role: "doctor", category: "Preventive care", title: "Helping patients prepare a useful symptom timeline", body: "What prompts have you found most helpful for capturing onset, duration, and changes without overwhelming the patient?", created_at: iso(-5 * 60 * 60_000), replies: 4, moderated: false },
  { id: "forum-2", author: "Nour A.", role: "patient", category: "Appointments", title: "Questions to bring to a follow-up visit", body: "I am building a short checklist for my next visit. Which general information is useful to have ready?", created_at: iso(-DAY), replies: 2, moderated: false },
  { id: "forum-3", author: "Dr. Kareem Said", role: "doctor", category: "Evidence", title: "How to explain source confidence clearly", body: "Sharing approaches for explaining evidence quality and uncertainty in patient-friendly language.", created_at: iso(-2 * DAY), replies: 7, moderated: false },
];

export const demoUsers = [
  { id: "user-demo-1", name: "Nour Adel", email: "nour.patient@example.test", role: "patient", status: "active", verified: true, joined_at: iso(-40 * DAY) },
  { id: "user-demo-2", name: "Dr. Lina Farouk", email: "lina.doctor@example.test", role: "doctor", status: "active", verified: true, joined_at: iso(-76 * DAY) },
  { id: "user-demo-3", name: "Omar Hassan", email: "omar.patient@example.test", role: "patient", status: "suspended", verified: false, joined_at: iso(-12 * DAY) },
  { id: "user-demo-4", name: "Dr. Kareem Said", email: "kareem.doctor@example.test", role: "doctor", status: "active", verified: true, joined_at: iso(-95 * DAY) },
];

export const demoAnalytics = {
  activeUsers: 128,
  questionsThisWeek: 46,
  answeredRate: 82,
  helpfulRate: 88,
  categories: [
    { label: "Symptoms", value: 42 },
    { label: "Treatments", value: 24 },
    { label: "Drug interactions", value: 14 },
    { label: "Preventive care", value: 20 },
  ],
};

export const demoEhrRecord = {
  allergies: ["Penicillin (reported)"],
  medications: ["Lisinopril · 10 mg"],
  recentVisit: "Routine follow-up · 14 days ago",
  problemList: ["Recurring headache — under review", "Seasonal allergy"],
};
