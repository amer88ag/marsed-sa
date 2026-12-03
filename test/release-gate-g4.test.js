// G4: CI/deploy configuration must equal the approved list (tools/release-gate-g4.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const G4 = require("../tools/release-gate-g4.js");

const approved = { ...G4.APPROVED };
const lsTree = files => Object.entries(files).map(([f, h]) => "100644 blob " + h + "\t" + f).join("\n");

test("committed CI/deploy files at HEAD equal the approved list", () => {
  const actual = G4.parseLsTree(execFileSync("git", ["ls-tree", "-r", "HEAD", "--", ...G4.PATHS], { encoding: "utf8" }));
  assert.deepEqual(G4.problems(actual), []);
});
test("an edited workflow fails", () => {
  const f = ".github/workflows/dashboard-quality.yml";
  assert.deepEqual(G4.problems({ ...approved, [f]: "0".repeat(40) }), ["changed: " + f]);
});
test("an added deploy file fails (e.g. vercel.json)", () => {
  assert.deepEqual(G4.problems({ ...approved, "vercel.json": "1".repeat(40) }), ["added: vercel.json"]);
  assert.deepEqual(G4.problems({ ...approved, ".github/workflows/new.yml": "2".repeat(40) }), ["added: .github/workflows/new.yml"]);
});
test("a removed workflow fails", () => {
  const f = ".github/workflows/chirps-live-source.yml", a = { ...approved }; delete a[f];
  assert.deepEqual(G4.problems(a), ["removed: " + f]);
});
test("ls-tree parsing keeps paths with spaces and ignores non-blob entries", () => {
  const parsed = G4.parseLsTree("100644 blob abc\t.github/a b.yml\n160000 commit def\t.github/sub\n");
  assert.deepEqual(parsed, { ".github/a b.yml": "abc" });
  assert.deepEqual(G4.parseLsTree(""), {});
});
test("the approved list cannot be emptied silently", () => {
  assert.ok(Object.keys(G4.APPROVED).length >= 4);
  assert.ok(Object.isFrozen(G4.APPROVED));
  for (const h of Object.values(G4.APPROVED)) assert.match(h, /^[0-9a-f]{40}$/);
});
test("release-gate.js is valid JavaScript and wires G4 to this module", () => {
  execFileSync(process.execPath, ["--check", "tools/release-gate.js"]);
  const src = require("node:fs").readFileSync("tools/release-gate.js", "utf8");
  assert.match(src, /require\("\.\/release-gate-g4\.js"\)/);
  assert.match(src, /G4\.problems\(actual\)/);
  assert.doesNotMatch(src, /diff", "--name-only", ORIGINAL_BASELINE, "HEAD", "--", \.\.\.paths/, "old baseline diff for G4 removed");
});
