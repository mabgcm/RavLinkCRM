/**
 * Tests for the public-survey helpers (app/src/lib/survey.js): picking
 * survey responses out of channelLogs and computing the at-a-glance
 * stats the Survey view shows. Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isSurveyResponse,
  respondentCode,
  surveyFields,
  fieldValue,
  parseEaseRating,
  computeSurveyStats,
} from "../src/lib/survey.js";

const response = (overrides = {}) => ({
  source: "site",
  name: "Survey respondent A3F9K",
  summary: "Family doctor · Voicemail - left a message",
  sourceContent: {
    type: "form",
    fields: [
      { label: "Clinic type", value: "Family doctor" },
      { label: "Callback", value: "Never called back" },
      { label: "Ease rating (1-5)", value: "2" },
    ],
  },
  ...overrides,
});

test("isSurveyResponse matches only site logs with the respondent prefix", () => {
  assert.equal(isSurveyResponse(response()), true);
  assert.equal(isSurveyResponse(response({ source: "whatsapp" })), false);
  assert.equal(isSurveyResponse(response({ name: "Jane Doe" })), false);
  assert.equal(isSurveyResponse(response({ name: undefined })), false);
  assert.equal(isSurveyResponse(null), false);
  assert.equal(isSurveyResponse("nope"), false);
});

test("respondentCode strips the prefix and trims", () => {
  assert.equal(respondentCode("Survey respondent TEST1"), "TEST1");
  assert.equal(respondentCode("Survey respondent   A3F9K "), "A3F9K");
  assert.equal(respondentCode("Jane Doe"), "");
  assert.equal(respondentCode(undefined), "");
});

test("surveyFields keeps labelled string answers only", () => {
  assert.deepEqual(surveyFields(response()).length, 3);
  assert.deepEqual(surveyFields({}), []);
  assert.deepEqual(surveyFields({ sourceContent: { fields: "nope" } }), []);
  assert.deepEqual(
    surveyFields({ sourceContent: { fields: [{ label: "A", value: 4 }, { value: "x" }, { label: "B", value: "" }] } }),
    [{ label: "A", value: "4" }]
  );
});

test("fieldValue reads one answer by label", () => {
  assert.equal(fieldValue(response(), "Callback"), "Never called back");
  assert.equal(fieldValue(response(), "Missing"), "");
});

test("parseEaseRating takes the leading digit, 1-5 only", () => {
  assert.equal(parseEaseRating("3"), 3);
  assert.equal(parseEaseRating("1 - Very hard"), 1);
  assert.equal(parseEaseRating("5 - Very easy"), 5);
  assert.equal(parseEaseRating("0"), null);
  assert.equal(parseEaseRating("9"), null);
  assert.equal(parseEaseRating(""), null);
  assert.equal(parseEaseRating(null), null);
});

test("computeSurveyStats tallies callbacks and averages ease", () => {
  const stats = computeSurveyStats([
    response(),
    response({
      name: "Survey respondent B7Q2X",
      sourceContent: {
        type: "form",
        fields: [
          { label: "Callback", value: "Never called back" },
          { label: "Ease rating (1-5)", value: "4" },
        ],
      },
    }),
    response({
      name: "Survey respondent C9M4P",
      sourceContent: {
        type: "form",
        fields: [{ label: "Callback", value: "Same day" }],
      },
    }),
  ]);
  assert.equal(stats.total, 3);
  assert.deepEqual(stats.callback, [
    { value: "Never called back", count: 2 },
    { value: "Same day", count: 1 },
  ]);
  assert.equal(stats.easeCount, 2);
  assert.equal(stats.easeAvg, 3);
});

test("computeSurveyStats handles the empty set", () => {
  const stats = computeSurveyStats([]);
  assert.equal(stats.total, 0);
  assert.deepEqual(stats.callback, []);
  assert.equal(stats.easeAvg, null);
  assert.equal(stats.easeCount, 0);
});
