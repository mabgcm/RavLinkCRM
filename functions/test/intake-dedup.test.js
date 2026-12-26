"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { processIntake } = require("../lib/intake");

/**
 * Stateful in-memory Firestore stand-in for the dedup paths.
 *
 * - `leads` seeds documents that really exist (query AND doc.get see them).
 * - `ghosts` seeds documents the dedup QUERY returns but a direct
 *   doc(id).get() reports as missing — the production ghost state: a lead
 *   deleted in the panel whose identity still surfaces as a dedup hit.
 * - `failUpdateIds` makes doc(id).update() throw a Firestore NOT_FOUND,
 *   simulating a target deleted between the check and the write.
 */
function fakeDb({ leads = [], ghosts = [], failUpdateIds = new Set() } = {}) {
  const store = new Map(leads.map((l) => [l.id, { ...l }]));
  const ghostMap = new Map(ghosts.map((l) => [l.id, { ...l }]));
  const added = { leads: [], activities: [], calls: [], channelLogs: [], duplicateFlags: [] };
  const updates = [];

  const activitySink = {
    add: async (data) => {
      added.activities.push(data);
      return { id: "activity1" };
    },
  };

  const docRef = (id) => ({
    id,
    get: async () =>
      store.has(id)
        ? { exists: true, id, data: () => ({ ...store.get(id) }) }
        : { exists: false, id, data: () => undefined },
    update: async (data) => {
      updates.push({ id, data });
      if (failUpdateIds.has(id) || !store.has(id)) {
        throw Object.assign(new Error("5 NOT_FOUND: No document to update"), { code: 5 });
      }
      store.set(id, { ...store.get(id), ...data });
    },
    collection: () => activitySink,
  });

  const queryFor = (field, value) => {
    const q = {
      where: (f, op, v) => queryFor(f, v),
      limit: () => q,
      get: async () => {
        const all = [
          ...[...store.entries()].map(([id, data]) => ({ id, data })),
          ...[...ghostMap.entries()].map(([id, data]) => ({ id, data })),
        ];
        const hits = field ? all.filter((d) => d.data[field] === value) : all;
        return {
          empty: hits.length === 0,
          docs: hits.map((d) => ({ id: d.id, data: () => ({ ...d.data }) })),
        };
      },
    };
    return q;
  };

  return {
    added,
    updates,
    store,
    doc: () => ({ get: async () => ({ exists: false, data: () => ({}) }) }),
    collection: (path) => {
      const name = path.split("/").pop();
      if (name === "leads") {
        return {
          ...queryFor(null, null),
          add: async (data) => {
            added.leads.push(data);
            const id = `newlead${added.leads.length}`;
            store.set(id, { ...data });
            return { id, collection: () => activitySink };
          },
          doc: (id) => docRef(id),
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

const MATT = {
  name: "Mehmet Ali Bugucam",
  businessName: "Rav Link Inc.",
  phone: "+1 437-219-6444",
  email: "info@ravlink.ca",
  phoneKey: "+14372196444",
  emailKey: "info@ravlink.ca",
};

const SITE_SUBMISSION = {
  name: MATT.name,
  businessName: MATT.businessName,
  phone: MATT.phone,
  email: MATT.email,
  area: "Toronto",
  service: "website-design",
  timing: "immediate",
  decisionMaker: true,
  summary: "Form submission from the site.",
};

test("dedup ghost: query hit on a deleted lead creates a NEW lead, never merges into the void", async () => {
  const db = fakeDb({
    ghosts: [{ id: "RjHWAGunI3woAREp29H7", ...MATT, stage: "contacted", score: "B", scoreReason: "B" }],
  });
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "site",
    data: { ...SITE_SUBMISSION },
  });
  assert.equal(result.status, "created");
  assert.notEqual(result.leadId, "RjHWAGunI3woAREp29H7");
  assert.equal(db.added.leads.length, 1);
  assert.equal(db.updates.length, 0); // no write was attempted on the ghost
  assert.equal(db.added.channelLogs.length, 0);
  assert.ok(db.store.has(result.leadId));
});

test("dedup: a verifiably existing lead still merges as before", async () => {
  const db = fakeDb({
    leads: [
      {
        id: "real1",
        ...MATT,
        stage: "contacted",
        score: "B",
        scoreReason: "B — earlier",
        createdAt: new Date("2026-12-20T00:00:00Z"),
        stageSince: new Date("2026-12-20T00:00:00Z"),
      },
    ],
  });
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "site",
    data: { ...SITE_SUBMISSION },
  });
  assert.equal(result.status, "merged");
  assert.equal(result.leadId, "real1");
  assert.equal(db.added.leads.length, 0);
  assert.equal(db.updates.length, 1);
  assert.equal(db.updates[0].id, "real1");
  // Stage never moves backwards on a merge.
  assert.equal(db.store.get("real1").stage, "contacted");
});

test("dedup race: target deleted between check and update falls back to a new lead", async () => {
  const db = fakeDb({
    leads: [{ id: "race1", ...MATT, stage: "new", score: "B", scoreReason: "B" }],
    failUpdateIds: new Set(["race1"]),
  });
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "site",
    data: { ...SITE_SUBMISSION },
  });
  assert.equal(result.status, "created");
  assert.equal(db.added.leads.length, 1);
  assert.ok(db.store.has(result.leadId));
});

test("service normalization end-to-end: site form 'SEO' becomes a local-seo lead, not a C log", async () => {
  const db = fakeDb();
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "site",
    data: { ...SITE_SUBMISSION, service: "SEO" },
  });
  assert.equal(result.status, "created");
  assert.notEqual(result.score, "C");
  assert.equal(db.added.leads.length, 1);
  assert.equal(db.added.leads[0].service, "local-seo");
  assert.equal(db.added.channelLogs.length, 0);
});

test("service normalization end-to-end: form goal ids and unknown services still become leads", async () => {
  for (const [sent, stored] of [
    ["paid-ads", "google-ads"],
    ["more-leads", "other"],
    ["Underwater Basket Weaving", "other"],
  ]) {
    const db = fakeDb();
    const result = await processIntake(db, {
      tenantId: "ravlink",
      source: "site",
      data: { ...SITE_SUBMISSION, service: sent },
    });
    assert.equal(result.status, "created", `service ${sent}`);
    assert.equal(db.added.leads[0].service, stored, `service ${sent}`);
    assert.equal(db.added.channelLogs.length, 0, `service ${sent}`);
  }
});

test("service normalization end-to-end: explicit agent rejection is NOT rewritten", async () => {
  const db = fakeDb();
  const result = await processIntake(db, {
    tenantId: "ravlink",
    source: "voice",
    data: { ...SITE_SUBMISSION, service: "plumbing", flags: { serviceNotOffered: true } },
  });
  assert.equal(result.status, "logged");
  assert.equal(result.score, "C");
  assert.equal(db.added.leads.length, 0);
  assert.equal(db.added.channelLogs.length, 1);
  assert.equal(db.added.channelLogs[0].service, "plumbing");
});
