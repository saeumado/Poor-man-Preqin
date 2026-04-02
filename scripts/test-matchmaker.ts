import assert from "node:assert/strict";

import { scoreLpMatches } from "@/lib/matchmaker";

const gp = {
  firm_id: "gp-1",
  firm_name: "Atlas Growth Partners",
  firm_type: "Fund Manager",
  country: "United States",
  region: "North America",
  aum_usd_mn: 450,
  funds_raised_last_10y_usd_mn: 900,
  year_established: new Date().getFullYear() - 4,
  funds_count: 2,
  asset_classes_json: JSON.stringify(["PE", "PD"]),
  strategy_tags_json: JSON.stringify(["Growth", "Buyout", "Mid Market"]),
  geography_focus_json: JSON.stringify(["North America", "United States"]),
};

const lpMatches = scoreLpMatches(gp, [
  {
    firm_id: "lp-strong",
    firm_name: "Northshore Endowment",
    firm_type: "Endowment",
    city: "Boston",
    country: "United States",
    region: "North America",
    website: null,
    aum_usd_mn: 12000,
    allocation_to_alternatives_pct: 22,
    asset_classes_json: JSON.stringify(["PE", "PD"]),
    strategy_preferences_json: JSON.stringify(["Growth", "Buyout"]),
    geographic_preferences_json: JSON.stringify(["North America", "United States"]),
    first_time_fund_flag: true,
    first_close_investor_flag: true,
  },
  {
    firm_id: "lp-weak",
    firm_name: "Continental Treasury Pool",
    firm_type: "Government Agency",
    city: "Berlin",
    country: "Germany",
    region: "Europe",
    website: null,
    aum_usd_mn: 25000,
    allocation_to_alternatives_pct: 2,
    asset_classes_json: JSON.stringify(["HF"]),
    strategy_preferences_json: JSON.stringify(["Macro"]),
    geographic_preferences_json: JSON.stringify(["Europe"]),
    first_time_fund_flag: false,
    first_close_investor_flag: false,
  },
]);

assert.equal(lpMatches.length, 2);
assert.equal(lpMatches[0]?.firm_id, "lp-strong");
assert.ok(lpMatches[0]!.total_score > lpMatches[1]!.total_score);

const strongBreakdown = new Map(
  lpMatches[0]!.breakdown.map((item) => [item.key, item.score]),
);
assert.ok((strongBreakdown.get("geography") ?? 0) > 0);
assert.ok((strongBreakdown.get("assetClass") ?? 0) > 0);
assert.ok((strongBreakdown.get("strategy") ?? 0) > 0);
assert.ok((strongBreakdown.get("investorProfile") ?? 0) > 0);
assert.ok((strongBreakdown.get("emergingManager") ?? 0) > 0);
assert.ok(
  lpMatches[0]!.reasons.some((reason) => reason.toLowerCase().includes("first-time")),
);

console.log("Matchmaker scoring tests passed.");
