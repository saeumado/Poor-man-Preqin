import assert from "node:assert/strict";

import {
  cleanScalar,
  dedupeContacts,
  normalizeColumnName,
  parseBoolean,
  parseNumber,
  splitMultiValue,
} from "./transform.ts";

assert.equal(cleanScalar(" Unknown "), null);
assert.equal(cleanScalar("  hello "), "hello");

assert.equal(
  normalizeColumnName("PE: TOTAL FUNDS RAISED LAST 10 YEARS (USD MN)"),
  "pe_total_funds_raised_last_10_years_usd_mn",
);

assert.equal(parseNumber("1,234.5"), 1234.5);
assert.equal(parseNumber("(42.8)"), -42.8);
assert.equal(parseNumber("n/a"), null);

assert.equal(parseBoolean("Yes"), true);
assert.equal(parseBoolean("N"), false);
assert.equal(parseBoolean("Maybe"), null);

assert.deepEqual(splitMultiValue("North America; Europe / Asia"), [
  "North America",
  "Europe",
  "Asia",
]);

const rows = dedupeContacts([
  { contact_id: "1", firm_id: "a", email: "x@y.com", name: "Alex" },
  { contact_id: "1", firm_id: "a", email: "x@y.com", name: "Alex" },
  { contact_id: "2", firm_id: "a", email: "b@y.com", name: "Blair" },
]);
assert.equal(rows.length, 2);

console.log("All ETL helper tests passed.");
