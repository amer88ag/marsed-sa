// G4 policy for tools/release-gate.js: CI/deploy configuration must equal an
// explicitly approved list (path -> git blob hash). Kept in its own module so the
// rule is unit-tested (test/release-gate-g4.test.js) and every change to the
// approved list is a reviewable diff of this file.
//
// How to approve a CI/deploy change (owner decision, reviewed PR only):
//   1. Merge the reviewed change itself.
//   2. In a separate PR, update APPROVED with `git ls-tree -r <commit> -- .github vercel.json .vercelignore package.json`
//      and state in the PR which change is being approved and by whom.
"use strict";

const PATHS = [".github", "vercel.json", ".vercelignore", "package.json"];

// Approved state = main 379fe17 (2026-11-30), after the owner merged #40, which
// changed .github/workflows/chirps-rnl-history.yml (previous hash at a59d397 differed).
const APPROVED = Object.freeze({
  ".github/workflows/chirps-city-series.yml": "5dfa248611e96dfcfca55e42539940aadff3df3a",
  ".github/workflows/chirps-live-source.yml": "23784d8f5b0367503a0ad3743229ede5660c8045",
  ".github/workflows/chirps-rnl-history.yml": "3ee3f1d4d9bd41668b775bdef8f7e45fca11f534",
  ".github/workflows/dashboard-quality.yml": "cc0b0a51ebad8c9241c33f96504ac2cd8ec0b09d"
});

// `git ls-tree -r HEAD -- <PATHS>` output -> { path: blobHash }
function parseLsTree(text) {
  const out = {};
  String(text || "").split("\n").filter(Boolean).forEach(line => {
    const tab = line.indexOf("\t");
    const meta = line.slice(0, tab).split(" "), file = line.slice(tab + 1);
    if (meta[1] === "blob") out[file] = meta[2];
  });
  return out;
}

// Differences between the approved list and what is committed; empty = pass.
function problems(actual, approved) {
  const a = approved || APPROVED, list = [];
  for (const [file, hash] of Object.entries(a)) {
    if (!(file in actual)) list.push("removed: " + file);
    else if (actual[file] !== hash) list.push("changed: " + file);
  }
  for (const file of Object.keys(actual)) if (!(file in a)) list.push("added: " + file);
  return list;
}

module.exports = { PATHS, APPROVED, parseLsTree, problems };
