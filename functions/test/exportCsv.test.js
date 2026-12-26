"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { leadsToCsv, callsToCsv, chunkText, LEAD_COLUMNS } = require("../lib/exportCsv");

test("leadsToCsv: header is exactly the DATA_MODEL column order", () => {
  const csv = leadsToCsv([]);
  assert.equal(
    csv.split("\r\n")[0],
    "id,name,businessName,phone,email,area,service,source,score,scoreReason,stage,timing,urgency,owner,language,consentBasis,marketingConsent,optOut,summary,nextStep,appointmentAt,transcriptUrl,recordingUrl,lossReason,createdAt,updatedAt,lastActivityAt"
  );
  assert.equal(LEAD_COLUMNS.length, 27);
});

test("leadsToCsv: RFC4180 escaping for commas, quotes and newlines", () => {
  const csv = leadsToCsv([
    {
      id: "l1",
      name: 'Jane "JD" Owner',
      businessName: "Jane's Dental, Inc.",
      summary: "Line one\nLine two, with comma",
      marketingConsent: true,
      optOut: false,
      createdAt: new Date("2026-12-20T12:00:00.000Z"),
    },
  ]);
  const row = csv.split("\r\n")[1];
  assert.match(row, /"Jane ""JD"" Owner"/);
  assert.match(row, /"Jane's Dental, Inc\."/);
  assert.match(row, /"Line one\nLine two, with comma"/);
  assert.match(row, /,true,false,/);
  assert.match(row, /2026-12-20T12:00:00\.000Z/);
});

test("leadsToCsv: Firestore timestamps become ISO, missing fields stay empty", () => {
  const csv = leadsToCsv([
    { id: "l2", name: "A", createdAt: { toMillis: () => Date.parse("2026-01-02T03:04:05.000Z") } },
  ]);
  const cells = csv.split("\r\n")[1].split(",");
  assert.equal(cells[0], "l2");
  assert.equal(cells[24], "2026-01-02T03:04:05.000Z"); // createdAt column
  assert.equal(cells[3], ""); // phone empty
});

test("callsToCsv: header and a row", () => {
  const csv = callsToCsv([
    { id: "c1", leadId: "l1", direction: "inbound", durationSec: 95, createdAt: new Date("2026-12-20T12:00:00.000Z") },
  ]);
  assert.equal(
    csv.split("\r\n")[0],
    "id,leadId,elevenLabsConversationId,phoneKey,direction,durationSec,summary,transcriptUrl,recordingUrl,createdAt"
  );
  const row = csv.split("\r\n")[1];
  assert.match(row, /^c1,l1,,,inbound,95/);
  assert.match(row, /2026-12-20T12:00:00\.000Z/);
});

test("chunkText: splits on the size boundary and rejoins exactly", () => {
  assert.deepEqual(chunkText("abcdef", 2), ["ab", "cd", "ef"]);
  assert.deepEqual(chunkText("abcde", 2), ["ab", "cd", "e"]);
  assert.deepEqual(chunkText("", 5), []);
  assert.deepEqual(chunkText("hello"), ["hello"]); // default size
  const big = "x".repeat(800001);
  const parts = chunkText(big);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].length, 800000);
  assert.equal(parts.join(""), big);
  // invalid size falls back to the default
  assert.deepEqual(chunkText("abc", 0), ["abc"]);
  assert.deepEqual(chunkText("abc", -3), ["abc"]);
});
