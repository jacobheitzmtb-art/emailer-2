import assert from "node:assert/strict";
import test from "node:test";

import { normalizeWebsite, parseBusinessCsv } from "../../lib/csv";

test("parses flexible CSV columns and removes duplicate websites", () => {
  const records = parseBusinessCsv(`business,url,city,category
Acme Plumbing,acme.example,Austin,Plumbing
Duplicate,https://acme.example,Austin,Plumbing
Bright Dental,https://bright.example/contact,Madison,Dentistry`);

  assert.equal(records.length, 2);
  assert.deepEqual(records[0], {
    name: "Acme Plumbing",
    website: "https://acme.example",
    location: "Austin",
    industry: "Plumbing",
  });
  assert.equal(records[1].website, "https://bright.example/contact");
});

test("normalizes safe web schemes and rejects non-web URLs", () => {
  assert.equal(normalizeWebsite("example.com"), "https://example.com");
  assert.throws(() => normalizeWebsite("file:///etc/passwd"), /Only http and https/);
});

test("requires a website column", () => {
  assert.throws(() => parseBusinessCsv("name,city\nAcme,Austin"), /website or url column/);
});
