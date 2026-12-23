"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { processIntake } = require("../lib/intake");

/**
 * Minimal in-memory Firestore stand-in: records every add() per collection
 * and answers every query with an empty snapshot (no duplicates found).
 * Tenant doc does not exist, so intake runs on the default config.
 */
function fakeDb() {
  const added = { leads: [], activities: [], calls: [], channelLogs: [], duplicateFlags: [] };
  const emptySnap = { empty: true, docs: [] };
  const query = {
    where: () => query,
    limit: () => query,
    get: async () => emptySnap,
  };
  const leadRef = (id) => ({
    id,
    collection: () => ({
      add: async (data) => {
        added.activities.push(data);
        return { id: "activity1" };
      },
    }),
    update: async () => {},
  });
  return {
    added,
    doc: () => ({ get: async () => ({ exists: false, data: () => ({}) }) }),
    collection: (path) => {
      const name = path.split("/").pop();
      if (name === "leads") {
        return {
          ...query,
          add: async (data) => {
            added.leads.push(data);
            return leadRef("lead1");
          },
          doc: (id) => leadRef(id),
        };
      }
      return {
        add: async (data) => {
          added[name].push(data);
          return { id: `${name}1` };
        },
      };
    },
  };
}

const VOICE_LEAD = {
  name: "Jane Owner",
  businessName: "Jane's Dental",
  phone: "+1 416 555 0134",
  email: "jane@example.ca",
  area: "Toronto",
  service: "website-design",
  timing: "immediate",
  decisionMaker: true,
  summary: "Wants a new website this month.",
  elevenLabsConversationId: "conv_abc123",
  durationSec: 95,
  transcriptUrl: "https://elevenlabs.io/app/conversational-ai/conversations/conv_abc123",
};

const TURNS = [
  { role: "agent", text: "Thanks for calling Rav Link.", secs: 0 },
  { role: "user", text: "Hi, I need a website for my clinic.", secs: 4 },
];

test("processIntake: voice lead stores transcriptTurns on the call record", async () => {
  const db = fakeDb();
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "voice",
    data: { ...VOICE_LEAD, transcriptTurns: TURNS },
  });
  assert.equal(result.status, "created");
  assert.equal(db.added.leads.length, 1);
  assert.equal(db.added.calls.length, 1);
  assert.deepEqual(db.added.calls[0].transcriptTurns, TURNS);
  assert.equal(db.added.calls[0].elevenLabsConversationId, "conv_abc123");
  assert.equal(db.added.calls[0].leadId, "lead1");
  // The activity carries the conversation id so the panel can match them.
  assert.equal(db.added.activities[0].elevenLabsConversationId, "conv_abc123");
});

test("processIntake: voice lead without transcript stores nothing extra", async () => {
  const db = fakeDb();
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "voice",
    data: { ...VOICE_LEAD },
  });
  assert.equal(result.status, "created");
  assert.equal(db.added.calls.length, 1);
  assert.ok(!("transcriptTurns" in db.added.calls[0]));
});

test("processIntake: C-gate voice contact never writes a lead or call record", async () => {
  const db = fakeDb();
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "voice",
    data: {
      ...VOICE_LEAD,
      area: "Vancouver", // out of the default service areas -> C gate
      transcriptTurns: TURNS,
    },
  });
  assert.equal(result.status, "logged");
  assert.equal(result.score, "C");
  assert.equal(db.added.channelLogs.length, 1);
  assert.equal(db.added.leads.length, 0);
  assert.equal(db.added.calls.length, 0);
  assert.ok(!("transcriptTurns" in db.added.channelLogs[0]));
});
