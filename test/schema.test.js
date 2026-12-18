import { test } from "node:test";
import assert from "node:assert/strict";
import { validateTermsReply, TERMS_SCHEMA } from "../src/lib/schema.js";
import { PAGE_TEXT, goodReply } from "./fixtures.js";

const errs = (r) => validateTermsReply(r, PAGE_TEXT);
const has = (list, re) => assert.ok(list.some((e) => re.test(e)), `expected an error matching ${re}, got:\n${list.join("\n")}`);

test("a correct reply has no errors", () => {
  assert.deepEqual(errs(goodReply()), []);
});

test("term matching ignores case and extra spaces", () => {
  const r = goodReply();
  r.terms[0].term = "Basis   Points";
  assert.deepEqual(errs(r), []);
});

test("rejects non-objects", () => {
  has(errs(null), /must be a JSON object/);
  has(errs([1, 2]), /got array/);
  has(errs("hello"), /got string/);
});

test("rejects missing and unexpected top-level fields", () => {
  const r = goodReply();
  delete r.page_topic;
  r.confidence = 0.9;
  const e = errs(r);
  has(e, /missing required field "page_topic"/);
  has(e, /unexpected field "confidence"/);
});

test("checks page_topic length and type", () => {
  has(errs({ ...goodReply(), page_topic: "x" }), /page_topic: length/);
  has(errs({ ...goodReply(), page_topic: 42 }), /page_topic: must be a string/);
});

test("checks reading_level is a whole number in range", () => {
  has(errs({ ...goodReply(), reading_level: 9.5 }), /reading_level: must be a whole number/);
  has(errs({ ...goodReply(), reading_level: "12" }), /reading_level: must be a whole number/);
  has(errs({ ...goodReply(), reading_level: 30 }), /reading_level: must be between 1 and 16/);
});

test("checks the number of terms", () => {
  const r = goodReply();
  r.terms = r.terms.slice(0, 2);
  has(errs(r), /terms: must have 3-10 items, got 2/);
  has(errs({ ...goodReply(), terms: "lots" }), /terms: must be an array/);
});

test("flags a term that is not on the page (hallucinated)", () => {
  const r = goodReply();
  r.terms[1].term = "monetary easing";
  has(errs(r), /terms\[1\]\.term: "monetary easing" does not appear in the page text/);
});

test("flags duplicate terms", () => {
  const r = goodReply();
  r.terms[3] = { ...r.terms[0] };
  has(errs(r), /terms\[3\]\.term: "basis points" is listed more than once/);
});

test("flags a definition that just repeats the term", () => {
  const r = goodReply();
  r.terms[3].plain_meaning = "Stagflation is a kind of bad economy.";
  has(errs(r), /terms\[3\]\.plain_meaning: must explain "stagflation" without using the term itself/);
});

test("checks plain_meaning length", () => {
  const r = goodReply();
  r.terms[0].plain_meaning = "Small unit.";
  has(errs(r), /terms\[0\]\.plain_meaning: length must be 15-200/);
});

test("checks category enum and difficulty range", () => {
  const r = goodReply();
  r.terms[0].category = "money";
  r.terms[1].difficulty = 7;
  r.terms[2].difficulty = "hard";
  const e = errs(r);
  has(e, /terms\[0\]\.category: must be one of/);
  has(e, /terms\[1\]\.difficulty: must be between 1 and 5/);
  has(e, /terms\[2\]\.difficulty: must be a whole number/);
});

test("checks fields inside each term", () => {
  const r = goodReply();
  delete r.terms[0].category;
  r.terms[1].source = "wiki";
  r.terms[2] = "ARM";
  const e = errs(r);
  has(e, /terms\[0\]: missing required field "category"/);
  has(e, /terms\[1\]: unexpected field "source"/);
  has(e, /terms\[2\]: must be an object/);
});

test("the schema sent to Gemini lists every required field", () => {
  assert.deepEqual(TERMS_SCHEMA.required, ["page_topic", "reading_level", "terms"]);
  assert.deepEqual(TERMS_SCHEMA.properties.terms.items.required, ["term", "plain_meaning", "category", "difficulty"]);
});
