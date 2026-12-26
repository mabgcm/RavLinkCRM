/**
 * Lead-edit diff engine (pure — no imports beyond ./normalize.js, so it
 * runs under `node --test`).
 *
 * The detail panel's edit form collects RAW input values (strings, as
 * they come out of <input>/<select> elements). buildLeadEdit converts
 * them to stored-value shapes, diffs them against the lead's current
 * values and returns:
 *
 *   fields  — only the fields that actually changed, ready for
 *             updateDoc (plus the derived dedup keys — nameKey /
 *             businessKey / phoneKey / emailKey — whenever an identity
 *             field changed, so dedup keeps working after an edit;
 *             the keys themselves never appear in `changed`)
 *   changed — the user-facing field keys that changed, in
 *             EDITABLE_FIELDS order
 *   summary — the stored English timeline summary, composed from the
 *             field keys ("Edited: name, phone.") and translated at
 *             render time by summaryI18n pattern 11, which resolves
 *             each key through the panel's field.* labels
 *
 * `current.nextStepAt` and `form.nextStepAt` are "yyyy-mm-dd" strings
 * ("" when unset) — the caller converts the stored Timestamp to that
 * shape. A changed date is returned as a Date at 12:00 UTC so the
 * Toronto calendar day survives the Firestore round-trip.
 */
import {
  normalizePhone,
  normalizeEmail,
  normalizeBusinessName,
  normalizeName,
} from "./normalize.js";

/** User-facing editable fields, in summary/display order. */
export const EDITABLE_FIELDS = [
  "name",
  "businessName",
  "phone",
  "email",
  "service",
  "area",
  "timing",
  "decisionMaker",
  "budgetSignal",
  "urgency",
  "score",
  "scoreReason",
  "source",
  "sourceDetail",
  "owner",
  "nextStep",
  "nextStepAt",
  "language",
  "consentBasis",
  "marketingConsent",
  "summary",
  "lossReason",
];

const str = (v) => (v == null ? "" : String(v).trim());

function formDecisionMaker(v) {
  if (v === "true") return true;
  if (v === "false") return false;
  if (v === "access") return "access";
  return null;
}

function formDate(v) {
  if (!v) return null;
  const d = new Date(`${v}T12:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Convert one raw form value to its stored shape. */
function convert(key, form) {
  switch (key) {
    case "name":
      return normalizeName(form.name);
    case "decisionMaker":
      return formDecisionMaker(form.decisionMaker);
    case "marketingConsent":
      return Boolean(form.marketingConsent);
    case "nextStepAt":
      return formDate(str(form.nextStepAt));
    default:
      return str(form[key]);
  }
}

/** The current stored value in the same shape convert() produces. */
function currentValue(key, current) {
  switch (key) {
    case "decisionMaker":
      return current.decisionMaker === undefined ? null : current.decisionMaker;
    case "marketingConsent":
      return Boolean(current.marketingConsent);
    case "nextStepAt":
      return str(current.nextStepAt); // compared as a date string below
    case "name":
      return normalizeName(current.name);
    default:
      return str(current[key]);
  }
}

export function buildLeadEdit(current, form) {
  const fields = {};
  const changed = [];

  for (const key of EDITABLE_FIELDS) {
    if (key === "nextStepAt") {
      // Dates compare as yyyy-mm-dd strings; only a real change writes.
      if (str(form.nextStepAt) !== str(current.nextStepAt)) {
        fields.nextStepAt = formDate(str(form.nextStepAt));
        changed.push(key);
      }
      continue;
    }
    const next = convert(key, form);
    if (next !== currentValue(key, current)) {
      fields[key] = next;
      changed.push(key);
    }
  }

  // Derived dedup keys ride along with identity-field changes (plan
  // §2.4) but are not user-facing changes, so they stay out of the
  // summary list.
  if (changed.includes("name")) fields.nameKey = fields.name.toLowerCase();
  if (changed.includes("businessName")) {
    fields.businessKey = normalizeBusinessName(fields.businessName);
  }
  if (changed.includes("phone")) fields.phoneKey = normalizePhone(fields.phone);
  if (changed.includes("email")) fields.emailKey = normalizeEmail(fields.email);

  return {
    fields,
    changed,
    summary: changed.length ? `Edited: ${changed.join(", ")}.` : "",
  };
}

export default buildLeadEdit;
