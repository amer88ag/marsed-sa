'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/services/precipitation/chirps-chart.js');

test('duplicate dates are rejected instead of silently overwriting rainfall', () => {
  const duplicate = [
    { date: '2026-09-01', precipitation_mm: 1 },
    { date: '2026-09-01', precipitation_mm: 9 }
  ];
  assert.throws(() => C.build(duplicate, []), /Duplicate CHIRPS date/);
});

test('invalid calendar dates are rejected', () => {
  assert.throws(() => C.build([{ date: '2026-02-30', precipitation_mm: 1 }], []), /Invalid CHIRPS date/);
});

test('missing and invalid date fields are rejected', () => {
  assert.throws(() => C.build([{ precipitation_mm: 1 }], []), /Invalid CHIRPS date/);
});
