export const QUESTION_CATEGORIES = ["Symptoms", "Treatments", "Drug interactions", "Preventive care"];

const signals = [
  ["Drug interactions", [
    /\b(?:drug|medication|medicine|supplement) interactions?\b/iu,
    /\b(?:interacts? with|interactions? (?:between|with)|contraindicated with|taken together|take together|combined with|mixing medications)\b/iu,
  ]],
  ["Preventive care", [
    /\b(?:prevent\w*|screening|immuni[sz]\w*|vaccin\w*|check[- ]?ups?|risk reduction|reduce the risk)\b/iu,
    /\b(?:routine care|early detection|healthy habits|protect against)\b/iu,
  ]],
  ["Treatments", [
    /\b(?:treat\w*|therap\w*|medication options?|surgery|recover\w*|rehabilitation|pain relief)\b/iu,
    /\b(?:antibiotics?|side effects?|medicines?|medications?|dosage|manag(?:e|ed|ement|ing))\b/iu,
  ]],
];

// Category affects retrieval focus and organization. It does not interpret symptoms.
export function inferQuestionCategory(text) {
  return signals.find(([, patterns]) => patterns.some((pattern) => pattern.test(text)))?.[0] ?? "Symptoms";
}
