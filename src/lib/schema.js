// Plainspeak: the JSON contract between the extension and the LLM.
//
// TERMS_SCHEMA is sent to Gemini so it knows the shape we want.
// validateTermsReply() is OUR check. We never trust the model just because we
// sent it a schema: every field is checked here, including rules a schema
// cannot express (the term must really appear on the page, no duplicates,
// a definition must not just repeat the word it defines).

export const CATEGORIES = ["technical", "legal", "financial", "medical", "acronym", "other"];

export const LIMITS = {
  minTerms: 3,
  maxTerms: 10,
  termMin: 2,
  termMax: 60,
  meaningMin: 15,
  meaningMax: 200,
  topicMin: 3,
  topicMax: 80,
  readingLevelMin: 1,
  readingLevelMax: 16,
  difficultyMin: 1,
  difficultyMax: 5,
};

// Standard JSON Schema (the subset Gemini understands).
export const TERMS_SCHEMA = {
  type: "object",
  properties: {
    page_topic: {
      type: "string",
      description: "What the page is about, in under 80 characters.",
    },
    reading_level: {
      type: "integer",
      description: "US school grade needed to read the page comfortably, 1 to 16.",
      minimum: LIMITS.readingLevelMin,
      maximum: LIMITS.readingLevelMax,
    },
    terms: {
      type: "array",
      minItems: LIMITS.minTerms,
      maxItems: LIMITS.maxTerms,
      items: {
        type: "object",
        properties: {
          term: {
            type: "string",
            description: "The jargon word or phrase, copied EXACTLY as it appears in the page text.",
          },
          plain_meaning: {
            type: "string",
            description: "What it means in plain English for a 12-year-old, 15 to 200 characters, without using the term itself.",
          },
          category: { type: "string", enum: CATEGORIES },
          difficulty: {
            type: "integer",
            description: "1 = most adults know it, 5 = only specialists know it.",
            minimum: LIMITS.difficultyMin,
            maximum: LIMITS.difficultyMax,
          },
        },
        required: ["term", "plain_meaning", "category", "difficulty"],
      },
    },
  },
  required: ["page_topic", "reading_level", "terms"],
};

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const normalize = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();

function checkKeys(obj, allowed, path, errors) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) errors.push(`${path}: unexpected field "${key}"`);
  }
  for (const key of allowed) {
    if (!(key in obj)) errors.push(`${path}: missing required field "${key}"`);
  }
}

function checkString(value, path, min, max, errors) {
  if (typeof value !== "string") {
    errors.push(`${path}: must be a string, got ${typeof value}`);
    return false;
  }
  const len = value.trim().length;
  if (len < min || len > max) {
    errors.push(`${path}: length must be ${min}-${max} characters, got ${len}`);
    return false;
  }
  return true;
}

function checkInt(value, path, min, max, errors) {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    errors.push(`${path}: must be a whole number, got ${JSON.stringify(value)}`);
    return false;
  }
  if (value < min || value > max) {
    errors.push(`${path}: must be between ${min} and ${max}, got ${value}`);
    return false;
  }
  return true;
}

/**
 * Validate a parsed reply against the contract.
 * @param {unknown} reply   the JSON the model returned (already parsed)
 * @param {string} pageText the text that was sent, used to check terms are real
 * @returns {string[]} a list of human-readable errors; empty means valid
 */
export function validateTermsReply(reply, pageText) {
  const errors = [];
  if (!isPlainObject(reply)) {
    return [`reply: must be a JSON object, got ${Array.isArray(reply) ? "array" : typeof reply}`];
  }
  checkKeys(reply, ["page_topic", "reading_level", "terms"], "reply", errors);

  if ("page_topic" in reply) {
    checkString(reply.page_topic, "page_topic", LIMITS.topicMin, LIMITS.topicMax, errors);
  }
  if ("reading_level" in reply) {
    checkInt(reply.reading_level, "reading_level", LIMITS.readingLevelMin, LIMITS.readingLevelMax, errors);
  }

  if (!("terms" in reply)) return errors;
  if (!Array.isArray(reply.terms)) {
    errors.push(`terms: must be an array, got ${typeof reply.terms}`);
    return errors;
  }
  if (reply.terms.length < LIMITS.minTerms || reply.terms.length > LIMITS.maxTerms) {
    errors.push(`terms: must have ${LIMITS.minTerms}-${LIMITS.maxTerms} items, got ${reply.terms.length}`);
  }

  const page = normalize(pageText || "");
  const seen = new Set();

  reply.terms.forEach((item, i) => {
    const path = `terms[${i}]`;
    if (!isPlainObject(item)) {
      errors.push(`${path}: must be an object`);
      return;
    }
    checkKeys(item, ["term", "plain_meaning", "category", "difficulty"], path, errors);

    let termOk = false;
    if ("term" in item && checkString(item.term, `${path}.term`, LIMITS.termMin, LIMITS.termMax, errors)) {
      const t = normalize(item.term);
      if (!page.includes(t)) {
        errors.push(`${path}.term: "${item.term}" does not appear in the page text; copy terms exactly from the page`);
      } else if (seen.has(t)) {
        errors.push(`${path}.term: "${item.term}" is listed more than once`);
      } else {
        termOk = true;
      }
      seen.add(t);
    }

    if (
      "plain_meaning" in item &&
      checkString(item.plain_meaning, `${path}.plain_meaning`, LIMITS.meaningMin, LIMITS.meaningMax, errors) &&
      termOk &&
      normalize(item.plain_meaning).includes(normalize(item.term))
    ) {
      errors.push(`${path}.plain_meaning: must explain "${item.term}" without using the term itself`);
    }

    if ("category" in item && !CATEGORIES.includes(item.category)) {
      errors.push(`${path}.category: must be one of ${CATEGORIES.join(", ")}, got ${JSON.stringify(item.category)}`);
    }
    if ("difficulty" in item) {
      checkInt(item.difficulty, `${path}.difficulty`, LIMITS.difficultyMin, LIMITS.difficultyMax, errors);
    }
  });

  return errors;
}
