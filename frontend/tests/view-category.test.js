import test from "node:test";
import assert from "node:assert/strict";
import { inferQuestionCategory, QUESTION_CATEGORIES } from "../rag_core/categories.js";

test("local category inference preserves the four public categories", () => {
  assert.deepEqual([
    "What symptoms can dehydration cause?",
    "What treatment options are typically compared?",
    "How can supplements interact with prescription medications?",
    "What is the purpose of routine screening?",
  ].map(inferQuestionCategory), QUESTION_CATEGORIES);
});

test("a specific interaction or prevention signal takes priority over treatment words", () => {
  assert.equal(inferQuestionCategory("Can two medications be taken together?"), "Drug interactions");
  assert.equal(inferQuestionCategory("How can vaccination prevent disease and avoid treatment?"), "Preventive care");
  assert.equal(inferQuestionCategory("What is a polygon?"), "Symptoms");
});
