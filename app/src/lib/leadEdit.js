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
 * `current.nextStepAt` and `form.nextStepAt` are date strings (""
 * when unset) — the caller converts the stored Timestamp to that
 * shape. Two shapes are accepted: the edit form's and stage prompt's
 * "yyyy-mm-dd" (a change is returned as a Date at 12:00 UTC so the
 * Toronto calendar day survives the Firestore round-trip) and the
 * detail panel quick editor's "yyyy-mm-ddThh:mm" Toronto wall clock
 * (converted exactly like appointmentAt). Both sides are compared as
 * instants (parseNextStepAt), so the two shapes never produce a
 * phantom change against each other.
 *
 * `appointmentAt` follows the same string-compare shape but NOT the
 * noon-UTC rule: an appointment has a real time of day, so the form
 * value is a "yyyy-mm-ddThh:mm" string in America/Toronto wall-clock
 * time and a change is stored as the UTC instant that wall-clock time
 * denotes in Toronto (formDateTime below). The caller converts the
 * stored Timestamp to the same Toronto string shape
 * (leads.js leadDateTimeInputValue). An emptied input clears the
 * appointment (stored null).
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
  "appointmentAt",
  "appointmentLink",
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

const torontoPartsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** How far Toronto wall clock sits from UTC at instant `ms` (negative west). */
function torontoOffsetMs(ms) {
  const parts = {};
  for (const p of torontoPartsFmt.formatToParts(new Date(ms))) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const wallAsUtc = Date.UTC(
    +parts.year, +parts.month - 1, +parts.day,
    +parts.hour % 24, +parts.minute, +parts.second
  );
  return wallAsUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * "yyyy-mm-ddThh:mm" Toronto wall clock → the stored Date (the UTC
 * instant that wall-clock time denotes in Toronto). Unlike nextStepAt
 * there is no noon-UTC anchoring: the entered time IS the appointment
 * time, kept exactly as typed. Two offset passes settle DST edges
 * (the offset at the guessed instant can differ from the offset at
 * the true instant around a spring/fall transition). "" or malformed
 * input clears the appointment (null).
 */
function formDateTime(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || "");
  if (!m) return null;
  const wallAsUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const utc = wallAsUtc - torontoOffsetMs(wallAsUtc - torontoOffsetMs(wallAsUtc));
  const d = new Date(utc);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Parse a nextStepAt input string to epoch ms (or null): "yyyy-mm-dd"
 * anchors at 12:00 UTC (the date-only convention), "yyyy-mm-ddThh:mm"
 * is Toronto wall clock (formDateTime). "" / malformed → null.
 */
function parseNextStepAt(v) {
  const s = str(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = formDate(s);
    return d ? d.getTime() : null;
  }
  const d = formDateTime(s);
  return d ? d.getTime() : null;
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
    case "appointmentAt":
      return formDateTime(str(form.appointmentAt));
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
    case "appointmentAt":
      return str(current.appointmentAt); // compared as a datetime string below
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
      // Compared as instants: the form may carry either the date-only
      // shape or a Toronto datetime (see parseNextStepAt); only a real
      // change writes, as the instant the input denotes.
      const nextMs = parseNextStepAt(form.nextStepAt);
      if (nextMs !== parseNextStepAt(current.nextStepAt)) {
        fields.nextStepAt = nextMs == null ? null : new Date(nextMs);
        changed.push(key);
      }
      continue;
    }
    if (key === "appointmentAt") {
      // Datetimes compare as input strings (yyyy-mm-ddThh:mm);
      // only a real change writes, converted by the field's own rule.
      if (str(form.appointmentAt) !== str(current.appointmentAt)) {
        fields.appointmentAt = formDateTime(str(form.appointmentAt));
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
