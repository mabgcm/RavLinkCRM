"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { templates, getFollowupTemplate } = require("../lib/followupTemplates");

const KEYS = [
  "noresponse1", "noresponse2", "noresponse3",
  "noshow1", "noshow2",
  "proposal1", "proposal2", "proposal3",
];

const EN_LEAD = { name: "Jane Owner", businessName: "Jane's Dental", service: "website-design", language: "EN" };
const TR_LEAD = { name: "Ayşe Yılmaz", businessName: "Ayşe Diş Kliniği", service: "website-design", language: "TR" };

test("every template renders non-empty subject+body in EN and TR", () => {
  for (const key of KEYS) {
    for (const lead of [EN_LEAD, TR_LEAD]) {
      const out = getFollowupTemplate(key, lead);
      assert.ok(out, key);
      assert.ok(out.subject && out.subject.length > 3, `${key} subject`);
      assert.ok(out.body && out.body.length > 20, `${key} body`);
      // function .subject/.body shape agrees
      assert.equal(templates[key].subject(lead), out.subject);
      assert.equal(templates[key].body(lead), out.body);
    }
  }
});

test("variables (name, business, service) are substituted", () => {
  const en = getFollowupTemplate("noresponse1", EN_LEAD);
  assert.match(en.body, /Jane Owner/);
  assert.match(en.body + en.subject, /Jane's Dental/);
  assert.match(en.body, /website-design/);
  const tr = getFollowupTemplate("proposal1", TR_LEAD);
  assert.match(tr.body, /Ayşe Yılmaz/);
  assert.match(tr.body + tr.subject, /Ayşe Diş Kliniği/);
});

test("language: TR only for TR leads, EN otherwise", () => {
  assert.match(getFollowupTemplate("noresponse1", TR_LEAD).body, /Merhaba/);
  assert.match(getFollowupTemplate("noresponse1", EN_LEAD).body, /Hi Jane Owner/);
  assert.match(getFollowupTemplate("noresponse1", { ...EN_LEAD, language: undefined }).body, /Hi Jane Owner/);
  assert.match(getFollowupTemplate("noresponse1", { ...TR_LEAD, language: "tr" }).body, /Merhaba/);
});

test("CASL: every email carries identity + unsubscribe line in its language", () => {
  for (const key of KEYS) {
    const en = getFollowupTemplate(key, EN_LEAD);
    assert.match(en.body, /Rav Link Inc\./, `${key} en identity`);
    assert.match(en.body, /unsubscribe/i, `${key} en unsubscribe`);
    const tr = getFollowupTemplate(key, TR_LEAD);
    assert.match(tr.body, /Rav Link Inc\./, `${key} tr identity`);
    assert.match(tr.body, /abonelikten çık/i, `${key} tr unsubscribe`);
  }
});

test("unknown template key returns null; empty lead still renders", () => {
  assert.equal(getFollowupTemplate("nope", EN_LEAD), null);
  const out = getFollowupTemplate("noshow1", {});
  assert.ok(out.subject.length > 3 && out.body.length > 20);
});
