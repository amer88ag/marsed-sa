"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Rain = require("../src/services/precipitation/accumulation.js");

function rows(times, values) {
  return times.map((time, i) => ({ time, mm: values ? values[i] : 1 }));
}

test("consecutive hourly rows produce complete past and future windows", () => {
  const input = rows([
    "2026-11-30T09:00", "2026-11-30T10:00", "2026-11-30T11:00",
    "2026-11-30T12:00", "2026-11-30T13:00", "2026-11-30T14:00"
  ]);
  const result = Rain.accumulate(input, "2026-11-30T12:00", [3, 2]);
  assert.equal(result.past[0].complete, true);
  assert.equal(result.past[0].mm, 3);
  assert.equal(result.next[1].complete, true);
  assert.equal(result.next[1].mm, 2);
});

test("a missing hour makes the window incomplete", () => {
  const input = rows(["2026-11-30T10:00", "2026-11-30T12:00", "2026-11-30T13:00"]);
  const result = Rain.accumulate(input, "2026-11-30T13:00", [3]);
  assert.equal(result.past[0].complete, false);
  assert.equal(result.past[0].mm, null);
  assert.equal(result.past[0].covered, 2);
});

test("a duplicate hour cannot make a window complete", () => {
  const input = rows([
    "2026-11-30T11:00", "2026-11-30T12:00",
    "2026-11-30T12:00", "2026-11-30T13:00"
  ]);
  const result = Rain.accumulate(input, "2026-11-30T13:00", [3]);
  assert.equal(result.past[0].complete, false);
  assert.equal(result.past[0].covered, 2);
});

test("out-of-order timestamps cannot make a window complete", () => {
  const input = rows([
    "2026-11-30T11:00", "2026-11-30T13:00",
    "2026-11-30T12:00", "2026-11-30T14:00"
  ]);
  const result = Rain.accumulate(input, "2026-11-30T14:00", [3]);
  assert.equal(result.past[0].complete, false);
  assert.equal(result.past[0].covered, 1);
});

test("a missing rainfall value preserves the time run but invalidates completeness", () => {
  const input = rows(
    ["2026-11-30T10:00", "2026-11-30T11:00", "2026-11-30T12:00"],
    [1, null, 2]
  );
  const result = Rain.accumulate(input, "2026-11-30T12:00", [3]);
  assert.equal(result.past[0].complete, false);
  assert.equal(result.past[0].covered, 2);
  assert.equal(result.past[0].partial_mm, 3);
});

test("hourStamp rejects invalid and non-hourly timestamps", () => {
  assert.equal(Rain.hourStamp("2026-02-30T10:00"), null);
  assert.equal(Rain.hourStamp("2026-11-30T10:30"), null);
});
