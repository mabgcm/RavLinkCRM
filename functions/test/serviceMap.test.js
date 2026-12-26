"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { normalizeService } = require("../lib/serviceMap");
const { DEFAULT_SERVICES } = require("../lib/intake");

test("normalizeService: slugs pass through unchanged", () => {
  for (const slug of DEFAULT_SERVICES) {
    assert.equal(normalizeService(slug, DEFAULT_SERVICES), slug);
  }
});

test("normalizeService: the production bug — 'SEO' maps to local-seo", () => {
  assert.equal(normalizeService("SEO", DEFAULT_SERVICES), "local-seo");
  assert.equal(normalizeService("seo", DEFAULT_SERVICES), "local-seo");
  assert.equal(normalizeService("Seo Services", DEFAULT_SERVICES), "local-seo");
});

test("normalizeService: LeadWizard goal ids all resolve", () => {
  // Every `goals` option value in the site form (LeadFlowData.jsx).
  assert.equal(normalizeService("seo", DEFAULT_SERVICES), "local-seo");
  assert.equal(normalizeService("paid-ads", DEFAULT_SERVICES), "google-ads");
  assert.equal(normalizeService("social-media", DEFAULT_SERVICES), "social-media");
  assert.equal(normalizeService("more-leads", DEFAULT_SERVICES), "other");
  assert.equal(normalizeService("increase-sales", DEFAULT_SERVICES), "other");
  assert.equal(normalizeService("brand-awareness", DEFAULT_SERVICES), "other");
});

test("normalizeService: panel display labels map to their slugs", () => {
  assert.equal(normalizeService("Website Design", DEFAULT_SERVICES), "website-design");
  assert.equal(normalizeService("Local SEO", DEFAULT_SERVICES), "local-seo");
  assert.equal(normalizeService("Google Maps SEO", DEFAULT_SERVICES), "google-maps-seo");
  assert.equal(normalizeService("Google Ads", DEFAULT_SERVICES), "google-ads");
  assert.equal(normalizeService("Meta Ads", DEFAULT_SERVICES), "meta-ads");
  assert.equal(normalizeService("Social Media Management", DEFAULT_SERVICES), "social-media");
  assert.equal(normalizeService("AI Receptionist", DEFAULT_SERVICES), "ai-receptionist");
  assert.equal(normalizeService("Branding", DEFAULT_SERVICES), "branding");
  assert.equal(normalizeService("Other", DEFAULT_SERVICES), "other");
});

test("normalizeService: Turkish labels (the site is bilingual)", () => {
  assert.equal(normalizeService("Yerel SEO", DEFAULT_SERVICES), "local-seo");
  assert.equal(normalizeService("Web Sitesi Tasarımı", DEFAULT_SERVICES), "website-design");
  assert.equal(normalizeService("Google Haritalar SEO", DEFAULT_SERVICES), "google-maps-seo");
  assert.equal(normalizeService("Google Reklamları", DEFAULT_SERVICES), "google-ads");
  assert.equal(normalizeService("Meta Reklamları", DEFAULT_SERVICES), "meta-ads");
  assert.equal(normalizeService("Sosyal Medya Yönetimi", DEFAULT_SERVICES), "social-media");
  assert.equal(normalizeService("Yapay Zeka Resepsiyonisti", DEFAULT_SERVICES), "ai-receptionist");
  assert.equal(normalizeService("Markalaşma", DEFAULT_SERVICES), "branding");
  assert.equal(normalizeService("Diğer", DEFAULT_SERVICES), "other");
  assert.equal(normalizeService("SEO HİZMETLERİ", DEFAULT_SERVICES), "local-seo");
});

test("normalizeService: common free-text variants", () => {
  assert.equal(normalizeService("Google Business Profile", DEFAULT_SERVICES), "google-maps-seo");
  assert.equal(normalizeService("Facebook Ads", DEFAULT_SERVICES), "meta-ads");
  assert.equal(normalizeService("Virtual Receptionist", DEFAULT_SERVICES), "ai-receptionist");
  assert.equal(normalizeService("Contractor Marketing", DEFAULT_SERVICES), "other");
  assert.equal(normalizeService("SEO, Social Media", DEFAULT_SERVICES), "local-seo");
});

test("normalizeService: unknown values fall back to 'other', never a wrongful reject", () => {
  assert.equal(normalizeService("Underwater Basket Weaving", DEFAULT_SERVICES), "other");
  assert.equal(normalizeService("plumbing", DEFAULT_SERVICES), "other");
});

test("normalizeService: without 'other' in the tenant list the raw value survives", () => {
  assert.equal(normalizeService("Underwater Basket Weaving", ["website-design"]), "Underwater Basket Weaving");
  // Alias whose target the tenant does not offer also falls to raw.
  assert.equal(normalizeService("SEO", ["website-design"]), "SEO");
});

test("normalizeService: alias target not offered falls back to 'other' when offered", () => {
  assert.equal(normalizeService("SEO", ["website-design", "other"]), "other");
});

test("normalizeService: explicit serviceNotOffered flag pins the raw value", () => {
  assert.equal(
    normalizeService("plumbing", DEFAULT_SERVICES, { serviceNotOffered: true }),
    "plumbing"
  );
  assert.equal(
    normalizeService("SEO", DEFAULT_SERVICES, { serviceNotOffered: true }),
    "SEO"
  );
});

test("normalizeService: empty stays empty", () => {
  assert.equal(normalizeService("", DEFAULT_SERVICES), "");
  assert.equal(normalizeService("   ", DEFAULT_SERVICES), "");
  assert.equal(normalizeService(null, DEFAULT_SERVICES), "");
  assert.equal(normalizeService(undefined, DEFAULT_SERVICES), "");
});
