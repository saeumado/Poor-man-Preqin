import fs from "node:fs/promises";
import path from "node:path";

import { DEFAULT_MATCH_WEIGHTS, scoreLpMatches } from "@/lib/matchmaker";
import { getRuntimeSnapshot, type RuntimeRow } from "@/lib/runtime-data";
import { formatCompactNumber } from "@/lib/utils";
import type {
  ExplorerDetail,
  ExplorerEntity,
  ExplorerPayload,
  ExplorerQuery,
  MatchmakerContact,
  MatchmakerGpDiscoveryPayload,
  MatchmakerGpFilters,
  MatchmakerGpOption,
  MatchmakerPayload,
  MatchmakerRow,
  OverviewData,
} from "@/lib/types";

const processedDir = path.join(process.cwd(), "data", "processed");

type FilterOptions = Record<
  ExplorerEntity,
  {
    regions: string[];
    countries: string[];
    firmTypes: string[];
    assetClasses: string[];
    strategies: string[];
  }
>;

type GpMatchRow = {
  firm_id: string;
  firm_name: string;
  firm_type: string | null;
  country: string | null;
  region: string | null;
  aum_usd_mn: number | null;
  funds_raised_last_10y_usd_mn: number | null;
  funds_closed_count: number | null;
  funds_in_market_count: number | null;
  funds_count: number | null;
  year_established: number | null;
  total_staff: number | null;
  investment_team_staff: number | null;
  asset_classes_json: string | null;
  strategy_tags_json: string | null;
  geography_focus_json: string | null;
};

type LpMatchRow = {
  firm_id: string;
  firm_name: string;
  firm_type: string | null;
  city: string | null;
  country: string | null;
  region: string | null;
  website: string | null;
  aum_usd_mn: number | null;
  allocation_to_alternatives_pct: number | null;
  asset_classes_json: string | null;
  strategy_preferences_json: string | null;
  geographic_preferences_json: string | null;
  first_time_fund_flag: boolean | null;
  first_close_investor_flag: boolean | null;
};

export async function getOverviewData(): Promise<OverviewData> {
  const { overview } = await getRuntimeSnapshot();
  const summary = overview.summary;

  return {
    kpis: [
      {
        label: "GP firms",
        formattedValue: Number(summary.gp_firms ?? 0).toLocaleString(),
        helper: "Managers",
      },
      {
        label: "LP firms",
        formattedValue: Number(summary.lp_firms ?? 0).toLocaleString(),
        helper: "Allocators",
      },
      {
        label: "GP dry powder",
        formattedValue: formatCompactNumber(Number(summary.gp_dry_powder ?? 0)),
        helper: "USD mn",
      },
      {
        label: "LP AUM",
        formattedValue: formatCompactNumber(Number(summary.lp_aum ?? 0)),
        helper: "USD mn",
      },
      {
        label: "GP contacts",
        formattedValue: Number(summary.gp_contacts ?? 0).toLocaleString(),
        helper: "People",
      },
      {
        label: "LP contacts",
        formattedValue: Number(summary.lp_contacts ?? 0).toLocaleString(),
        helper: "People",
      },
    ],
    countryRows: overview.countryRows.map((row) => ({
      ...row,
      gpFirmCount: Number(row.gpFirmCount ?? 0),
      lpFirmCount: Number(row.lpFirmCount ?? 0),
      gpDryPowderUsdMn: Number(row.gpDryPowderUsdMn ?? 0),
      lpAumUsdMn: Number(row.lpAumUsdMn ?? 0),
      totalFirmCount: Number(row.totalFirmCount ?? 0),
    })),
  };
}

export async function getExplorerData(
  entity: ExplorerEntity,
  query: ExplorerQuery,
): Promise<ExplorerPayload> {
  const data = await getRuntimeSnapshot();
  const rows = entity === "gp" ? data.gpFirms : data.lpFirms;
  const valueField = "aum_usd_mn";
  const allowedSorts = new Set([
    "firm_name",
    "city",
    "region",
    "country",
    "firm_type",
    valueField,
    "funds_closed_count",
    "funds_in_market_count",
    "funds_count",
    "year_established",
  ]);
  const sortBy = allowedSorts.has(query.sortBy ?? "") ? query.sortBy! : valueField;
  const sortDirection = query.sortDirection === "asc" ? "asc" : "desc";

  const filteredRows = rows.filter((row) => matchesExplorerQuery(entity, row, query));
  const sortedRows = sortRows(filteredRows, sortBy, sortDirection);
  const offset = (query.page - 1) * query.pageSize;
  const pagedRows = sortedRows.slice(offset, offset + query.pageSize);
  const filterOptions = await readFilterOptions();

  return {
    entity,
    rows: pagedRows.map(toExplorerRow),
    total: filteredRows.length,
    page: query.page,
    pageSize: query.pageSize,
    ranges: {
      year: makeRange(rows, "year_established"),
      value: makeRange(rows, valueField),
    },
    filters: filterOptions[entity],
    highlights:
      entity === "gp"
        ? [
            "Searchable manager universe",
            "Contact-linked firm records",
            "AUM and fundraising views",
          ]
        : [
            "Allocator screening",
            "Preference-aware filtering",
            "Contact-linked LP profiles",
          ],
  };
}

export async function getFirmDetail(
  entity: ExplorerEntity,
  firmId: string,
): Promise<ExplorerDetail> {
  const data = await getRuntimeSnapshot();
  const firms = entity === "gp" ? data.gpFirms : data.lpFirms;
  const contactRows = entity === "gp" ? data.gpContacts : data.lpContacts;
  const rawSummary = firms.find((row) => toStringOrNull(row.firm_id) === firmId);

  const normalizedContacts = contactRows
    .filter((row) => toStringOrNull(row.firm_id) === firmId)
    .sort((left, right) => compareByJobTitleThenName(left, right))
    .map(toExplorerContact);

  const summary = buildDetailSummary(entity, rawSummary);
  const allocationBreakdown =
    entity === "lp" ? buildLpAllocationBreakdown(rawSummary) : [];
  const blankNameContacts = normalizedContacts.filter(
    (contact) => !contact.name || !contact.name.trim(),
  ).length;

  return {
    summary,
    contacts: normalizedContacts,
    allocationBreakdown,
    contactsSummaryNote:
      blankNameContacts > 0
        ? "Some source contact records do not include a person name."
        : null,
    highlights:
      entity === "gp"
        ? [
            `${normalizedContacts.length.toLocaleString()} linked professionals`,
            summary?.aum_usd_mn
              ? `${formatCompactNumber(summary.aum_usd_mn)} USD mn AUM`
              : "AUM not disclosed",
            summary?.funds_count
              ? `${summary.funds_count.toLocaleString()} fund records`
              : "Limited fund count disclosure",
          ]
        : [
            `${normalizedContacts.length.toLocaleString()} linked professionals`,
            summary?.aum_usd_mn
              ? `${formatCompactNumber(summary.aum_usd_mn)} USD mn AUM`
              : "AUM not disclosed",
            summary?.first_time_fund_flag === true
              ? "Signals openness to first-time funds"
              : "No explicit first-time fund signal",
          ],
  };
}

export async function getMatchmakerGpOptions(
  filters: MatchmakerGpFilters,
): Promise<MatchmakerGpDiscoveryPayload> {
  const data = await getRuntimeSnapshot();
  const rows = data.gpFirms
    .filter((row) => matchesMatchmakerGpFilters(row, filters))
    .sort((left, right) => {
      const aumComparison = compareNullableValues(
        toNumberOrNull(left.aum_usd_mn),
        toNumberOrNull(right.aum_usd_mn),
        "desc",
      );
      return aumComparison || compareStrings(left.firm_name, right.firm_name);
    })
    .slice(0, 50);

  const filterOptions = await readFilterOptions();

  return {
    options: rows.map(toMatchmakerGpOption),
    filters: {
      regions: filterOptions.gp.regions,
      countries: filterOptions.gp.countries,
      strategies: filterOptions.gp.strategies,
    },
    ranges: {
      aum: makeRange(data.gpFirms, "aum_usd_mn"),
    },
  };
}

export async function getMatchmakerData(
  gpFirmId: string,
  limit = 50,
): Promise<MatchmakerPayload> {
  const data = await getRuntimeSnapshot();
  const gp = data.gpFirms.map(toGpMatchRow).find((row) => row.firm_id === gpFirmId);

  if (!gp) {
    throw new Error(`GP firm ${gpFirmId} was not found.`);
  }

  const lpRows = data.lpFirms
    .map(toLpMatchRow)
    .sort((left, right) => compareStrings(left.firm_name, right.firm_name));

  const scoredMatches = scoreLpMatches(gp, lpRows)
    .slice(0, Math.max(1, limit))
    .map((row) => ({
      ...row,
      firm_id: String(row.firm_id),
    }));

  const contactsByFirmId = await getLpContactsForMatchRows(scoredMatches);
  const matches = scoredMatches.map((row) => ({
    ...row,
    contacts: contactsByFirmId.get(row.firm_id) ?? [],
  }));

  return {
    gp: {
      firm_id: String(gp.firm_id),
      firm_name: gp.firm_name,
      firm_type: gp.firm_type,
      country: gp.country,
      region: gp.region,
      aum_usd_mn: toNumberOrNull(gp.aum_usd_mn),
      funds_raised_last_10y_usd_mn: toNumberOrNull(gp.funds_raised_last_10y_usd_mn),
      funds_closed_count: toNumberOrNull(gp.funds_closed_count),
      funds_in_market_count: toNumberOrNull(gp.funds_in_market_count),
      funds_count: toNumberOrNull(gp.funds_count),
      total_staff: toNumberOrNull(gp.total_staff),
      investment_team_staff: toNumberOrNull(gp.investment_team_staff),
      asset_classes_json: gp.asset_classes_json,
      strategy_tags_json: gp.strategy_tags_json,
      geography_focus_json: gp.geography_focus_json,
      short_description: buildShortDescription({
        entity: "gp",
        firmType: gp.firm_type,
        assetClasses: toJsonArray(gp.asset_classes_json),
        strategies: toJsonArray(gp.strategy_tags_json),
        geographies: toJsonArray(gp.geography_focus_json),
        aum: toNumberOrNull(gp.aum_usd_mn),
        dryPowder: null,
      }),
    },
    weights: DEFAULT_MATCH_WEIGHTS,
    matches,
  };
}

export async function getMatchmakerCsv(
  gpFirmId: string,
  limit = 100,
): Promise<string> {
  const payload = await getMatchmakerData(gpFirmId, limit);
  const headers = [
    "gp_firm_id",
    "gp_firm_name",
    "lp_firm_id",
    "lp_firm_name",
    "lp_firm_type",
    "country",
    "region",
    "aum_usd_mn",
    "alternatives_allocation_pct",
    "total_score",
    "geography_score",
    "asset_class_score",
    "strategy_score",
    "investor_profile_score",
    "emerging_manager_score",
    "reasons",
    "top_contacts",
  ];

  const lines = [
    headers.join(","),
    ...payload.matches.map((match) => {
      const breakdownByKey = new Map(
        match.breakdown.map((item) => [item.key, item.score]),
      );
      const topContacts = match.contacts
        .slice(0, 3)
        .map((contact) =>
          [contact.name, contact.job_title, contact.email]
            .filter(Boolean)
            .join(" / "),
        )
        .join(" | ");

      return [
        payload.gp.firm_id,
        payload.gp.firm_name,
        match.firm_id,
        match.firm_name,
        match.firm_type ?? "",
        match.country ?? "",
        match.region ?? "",
        match.aum_usd_mn ?? "",
        match.allocation_to_alternatives_pct ?? "",
        match.total_score,
        breakdownByKey.get("geography") ?? 0,
        breakdownByKey.get("assetClass") ?? 0,
        breakdownByKey.get("strategy") ?? 0,
        breakdownByKey.get("investorProfile") ?? 0,
        breakdownByKey.get("emergingManager") ?? 0,
        match.reasons.join(" | "),
        topContacts,
      ]
        .map(csvEscape)
        .join(",");
    }),
  ];

  return lines.join("\n");
}

async function readFilterOptions(): Promise<FilterOptions> {
  const raw = await fs.readFile(
    path.join(processedDir, "filter-options.json"),
    "utf8",
  );
  return JSON.parse(raw) as FilterOptions;
}

function matchesExplorerQuery(
  entity: ExplorerEntity,
  row: RuntimeRow,
  query: ExplorerQuery,
) {
  if (query.search && !includesInsensitive(row.search_blob, query.search)) {
    return false;
  }
  if (query.region && toStringOrNull(row.region) !== query.region) {
    return false;
  }
  if (query.country && toStringOrNull(row.country) !== query.country) {
    return false;
  }
  if (query.firmType && toStringOrNull(row.firm_type) !== query.firmType) {
    return false;
  }
  if (query.assetClass && !includesInsensitive(row.asset_classes_text, query.assetClass)) {
    return false;
  }
  if (query.strategy) {
    const strategyField =
      entity === "gp" ? row.strategy_tags_text : row.strategy_preferences_text;
    if (!includesInsensitive(strategyField, query.strategy)) {
      return false;
    }
  }

  return matchesNumberRange(row.year_established, query.minYear, query.maxYear) &&
    matchesNumberRange(row.aum_usd_mn, query.minValue, query.maxValue);
}

function matchesMatchmakerGpFilters(row: RuntimeRow, filters: MatchmakerGpFilters) {
  if (filters.search && !includesInsensitive(row.search_blob, filters.search)) {
    return false;
  }
  if (filters.region && toStringOrNull(row.region) !== filters.region) {
    return false;
  }
  if (filters.country && toStringOrNull(row.country) !== filters.country) {
    return false;
  }
  if (filters.strategy && !includesInsensitive(row.strategy_tags_text, filters.strategy)) {
    return false;
  }

  return matchesNumberRange(row.aum_usd_mn, filters.minAum, filters.maxAum);
}

function matchesNumberRange(
  value: unknown,
  minValue: number | null,
  maxValue: number | null,
) {
  const parsed = toNumberOrNull(value);
  if (minValue !== null && (parsed === null || parsed < minValue)) {
    return false;
  }
  if (maxValue !== null && (parsed === null || parsed > maxValue)) {
    return false;
  }
  return true;
}

function includesInsensitive(value: unknown, search: string) {
  const haystack = toStringOrNull(value);
  return haystack ? haystack.toLowerCase().includes(search.toLowerCase()) : false;
}

function toExplorerRow(row: RuntimeRow): ExplorerPayload["rows"][number] {
  return {
    firm_id:
      toStringOrNull(row.firm_id) ??
      toStringOrNull(row.FIRM_ID) ??
      "",
    firm_name:
      toStringOrNull(row.firm_name) ??
      toStringOrNull(row.FIRM_NAME) ??
      "",
    city:
      toStringOrNull(row.city) ?? toStringOrNull(row.CITY),
    country:
      toStringOrNull(row.country) ?? toStringOrNull(row.COUNTRY),
    region:
      toStringOrNull(row.region) ?? toStringOrNull(row.REGION),
    website:
      toStringOrNull(row.website) ?? toStringOrNull(row.WEBSITE),
    firm_type:
      toStringOrNull(row.firm_type) ?? toStringOrNull(row.FIRM_TYPE),
    year_established:
      toNumberOrNull(row.year_established) ?? toNumberOrNull(row.YEAR_ESTABLISHED),
    total_staff:
      toNumberOrNull(row.total_staff) ?? toNumberOrNull(row.TOTAL_STAFF),
    investment_team_staff:
      toNumberOrNull(row.investment_team_staff) ??
      toNumberOrNull(row.INVESTMENT_TEAM_STAFF),
    aum_usd_mn:
      toNumberOrNull(row.aum_usd_mn) ?? toNumberOrNull(row.AUM_USD_MN),
    dry_powder_usd_mn:
      toNumberOrNull(row.dry_powder_usd_mn) ??
      toNumberOrNull(row.DRY_POWDER_USD_MN),
    funds_closed_count:
      toNumberOrNull(row.funds_closed_count) ??
      toNumberOrNull(row.FUNDS_CLOSED_COUNT),
    funds_in_market_count:
      toNumberOrNull(row.funds_in_market_count) ??
      toNumberOrNull(row.FUNDS_IN_MARKET_COUNT),
    funds_count:
      toNumberOrNull(row.funds_count) ?? toNumberOrNull(row.FUNDS_COUNT),
    funds_raised_last_10y_usd_mn:
      toNumberOrNull(row.funds_raised_last_10y_usd_mn) ??
      toNumberOrNull(row.FUNDS_RAISED_LAST_10Y_USD_MN),
    strategy_tags_json:
      toStringOrNull(row.strategy_tags_json) ?? toStringOrNull(row.STRATEGY_TAGS_JSON),
    strategy_preferences_json:
      toStringOrNull(row.strategy_preferences_json) ??
      toStringOrNull(row.STRATEGY_PREFERENCES_JSON),
    asset_classes_json:
      toStringOrNull(row.asset_classes_json) ??
      toStringOrNull(row.ASSET_CLASSES_JSON),
    geography_focus_json:
      toStringOrNull(row.geography_focus_json) ??
      toStringOrNull(row.GEOGRAPHY_FOCUS_JSON),
    geographic_preferences_json:
      toStringOrNull(row.geographic_preferences_json) ??
      toStringOrNull(row.GEOGRAPHIC_PREFERENCES_JSON),
    first_time_fund_flag:
      toBooleanOrNull(row.first_time_fund_flag) ??
      toBooleanOrNull(row.FIRST_TIME_FUND_FLAG),
    first_close_investor_flag:
      toBooleanOrNull(row.first_close_investor_flag) ??
      toBooleanOrNull(row.FIRST_CLOSE_INVESTOR_FLAG),
  };
}

function toExplorerContact(row: RuntimeRow): ExplorerDetail["contacts"][number] {
  return {
    contact_id:
      toStringOrNull(row.contact_id) ?? toStringOrNull(row.CONTACT_ID),
    name: toStringOrNull(row.name) ?? toStringOrNull(row.NAME),
    role: toStringOrNull(row.role) ?? toStringOrNull(row.ROLE),
    job_title:
      toStringOrNull(row.job_title) ?? toStringOrNull(row.JOB_TITLE),
    email: toStringOrNull(row.email) ?? toStringOrNull(row.EMAIL),
    tel: toStringOrNull(row.tel) ?? toStringOrNull(row.TEL),
    city: toStringOrNull(row.city) ?? toStringOrNull(row.CITY),
    country: toStringOrNull(row.country) ?? toStringOrNull(row.COUNTRY),
  };
}

function toMatchmakerGpOption(row: RuntimeRow): MatchmakerGpOption {
  const option = toGpMatchRow(row);
  return {
    firm_id: option.firm_id,
    firm_name: option.firm_name,
    firm_type: option.firm_type,
    country: option.country,
    region: option.region,
    aum_usd_mn: option.aum_usd_mn,
    funds_raised_last_10y_usd_mn: option.funds_raised_last_10y_usd_mn,
    funds_closed_count: option.funds_closed_count,
    funds_in_market_count: option.funds_in_market_count,
    funds_count: option.funds_count,
    total_staff: option.total_staff,
    investment_team_staff: option.investment_team_staff,
    asset_classes_json: option.asset_classes_json,
    strategy_tags_json: option.strategy_tags_json,
    geography_focus_json: option.geography_focus_json,
    short_description: buildShortDescription({
      entity: "gp",
      firmType: option.firm_type,
      assetClasses: toJsonArray(option.asset_classes_json),
      strategies: toJsonArray(option.strategy_tags_json),
      geographies: toJsonArray(option.geography_focus_json),
      aum: option.aum_usd_mn,
      dryPowder: null,
    }),
  };
}

function toGpMatchRow(row: RuntimeRow): GpMatchRow {
  return {
    firm_id: toStringOrNull(row.firm_id) ?? "",
    firm_name: toStringOrNull(row.firm_name) ?? "",
    firm_type: toStringOrNull(row.firm_type),
    country: toStringOrNull(row.country),
    region: toStringOrNull(row.region),
    aum_usd_mn: toNumberOrNull(row.aum_usd_mn),
    funds_raised_last_10y_usd_mn: toNumberOrNull(row.funds_raised_last_10y_usd_mn),
    funds_closed_count: toNumberOrNull(row.funds_closed_count),
    funds_in_market_count: toNumberOrNull(row.funds_in_market_count),
    funds_count: toNumberOrNull(row.funds_count),
    year_established: toNumberOrNull(row.year_established),
    total_staff: toNumberOrNull(row.total_staff),
    investment_team_staff: toNumberOrNull(row.investment_team_staff),
    asset_classes_json: toStringOrNull(row.asset_classes_json),
    strategy_tags_json: toStringOrNull(row.strategy_tags_json),
    geography_focus_json: toStringOrNull(row.geography_focus_json),
  };
}

function toLpMatchRow(row: RuntimeRow): LpMatchRow {
  return {
    firm_id: toStringOrNull(row.firm_id) ?? "",
    firm_name: toStringOrNull(row.firm_name) ?? "",
    firm_type: toStringOrNull(row.firm_type),
    city: toStringOrNull(row.city),
    country: toStringOrNull(row.country),
    region: toStringOrNull(row.region),
    website: toStringOrNull(row.website),
    aum_usd_mn: toNumberOrNull(row.aum_usd_mn),
    allocation_to_alternatives_pct: toNumberOrNull(row.alternatives_allocation_pct),
    asset_classes_json: toStringOrNull(row.asset_classes_json),
    strategy_preferences_json: toStringOrNull(row.strategy_preferences_json),
    geographic_preferences_json: toStringOrNull(row.geographic_preferences_json),
    first_time_fund_flag: toBooleanOrNull(row.first_time_fund_flag),
    first_close_investor_flag: toBooleanOrNull(row.first_close_investor_flag),
  };
}

function buildDetailSummary(
  entity: ExplorerEntity,
  row?: RuntimeRow,
): ExplorerDetail["summary"] {
  const assetClasses = toJsonArray(row?.asset_classes_json);
  const strategies =
    entity === "gp"
      ? toJsonArray(row?.strategy_tags_json)
      : toJsonArray(row?.strategy_preferences_json);
  const geographies =
    entity === "gp"
      ? toJsonArray(row?.geography_focus_json)
      : toJsonArray(row?.geographic_preferences_json);
  const totalStaff =
    toNumberOrNull(row?.total_staff) ??
    toNumberOrNull(row?.raw_total_staff) ??
    toNumberOrNull(row?.["TOTAL STAFF"]);
  const investmentTeamStaff =
    toNumberOrNull(row?.investment_team_staff) ??
    toNumberOrNull(row?.raw_investment_team_staff) ??
    toNumberOrNull(row?.["INVESTMENT TEAM STAFF"]);

  return {
    firm_id: toStringOrNull(row?.firm_id) ?? "",
    firm_name: toStringOrNull(row?.firm_name) ?? "",
    city: toStringOrNull(row?.city),
    country: toStringOrNull(row?.country),
    region: toStringOrNull(row?.region),
    website: toStringOrNull(row?.website),
    firm_type: toStringOrNull(row?.firm_type),
    year_established: toNumberOrNull(row?.year_established),
    total_staff: totalStaff,
    investment_team_staff: investmentTeamStaff,
    aum_usd_mn: toNumberOrNull(row?.aum_usd_mn),
    dry_powder_usd_mn: toNumberOrNull(row?.dry_powder_usd_mn),
    funds_closed_count: toNumberOrNull(row?.funds_closed_count),
    funds_in_market_count: toNumberOrNull(row?.funds_in_market_count),
    funds_count: toNumberOrNull(row?.funds_count),
    funds_raised_last_10y_usd_mn:
      toNumberOrNull(row?.funds_raised_last_10y_usd_mn) ??
      toNumberOrNull(row?.raw_pe_total_funds_raised_last_10_years_usd_mn),
    strategy_tags_json: stringifyJson(toJsonArray(row?.strategy_tags_json)),
    strategy_preferences_json: stringifyJson(
      toJsonArray(row?.strategy_preferences_json),
    ),
    asset_classes_json: stringifyJson(assetClasses),
    geography_focus_json: stringifyJson(toJsonArray(row?.geography_focus_json)),
    geographic_preferences_json: stringifyJson(
      toJsonArray(row?.geographic_preferences_json),
    ),
    first_time_fund_flag: toBooleanOrNull(row?.first_time_fund_flag),
    first_close_investor_flag: toBooleanOrNull(row?.first_close_investor_flag),
    address:
      toStringOrNull(row?.raw_address) ??
      toStringOrNull(row?.address),
    email:
      toStringOrNull(row?.raw_email) ??
      toStringOrNull(row?.email),
    tel: toStringOrNull(row?.raw_tel) ?? toStringOrNull(row?.tel),
    short_description: buildShortDescription({
      entity,
      firmType: toStringOrNull(row?.firm_type),
      assetClasses,
      strategies,
      geographies,
      aum: toNumberOrNull(row?.aum_usd_mn),
      dryPowder: null,
    }),
    tpa: null,
    allocation_to_alternatives_usd_mn:
      toNumberOrNull(row?.raw_allocation_alternatives_usd_mn),
    allocation_to_alternatives_pct:
      toNumberOrNull(row?.alternatives_allocation_pct),
  };
}

function buildLpAllocationBreakdown(row?: RuntimeRow) {
  const rows = [
    allocationRow("Private Equity", row, "raw_investing_in_pe", "raw_pe_allocation_usd_mn", "raw_pe_allocation", "raw_pe_target_allocation_usd_mn", "raw_pe_target_allocation"),
    allocationRow("Real Estate", row, "raw_investing_in_re", "raw_re_allocation_usd_mn", "raw_re_allocation", "raw_re_target_allocation_usd_mn", "raw_re_target_allocation"),
    allocationRow("Hedge Funds", row, "raw_investing_in_hf", "raw_hf_allocation_usd_mn", "raw_hf_allocation", "raw_hf_target_allocation_usd_mn", "raw_hf_target_allocation"),
    allocationRow("Infrastructure", row, "raw_investing_in_inf", "raw_inf_allocation_usd_mn", "raw_inf_allocation", "raw_inf_target_allocation_usd_mn", "raw_inf_target_allocation"),
    allocationRow("Private Debt", row, "raw_investing_in_pd", "raw_pd_allocation_usd_mn", "raw_pd_allocation", "raw_pd_target_allocation_usd_mn", "raw_pd_target_allocation"),
    allocationRow("Natural Resources", row, "raw_investing_in_nr", "raw_nr_allocation_usd_mn", "raw_nr_allocation", "raw_nr_target_allocation_usd_mn", "raw_nr_target_allocation"),
    allocationRow("Equities", row, null, "raw_allocation_equities_usd_mn", "raw_allocation_equities", "raw_target_allocation_equities_usd_mn_min", "raw_target_allocation_equities_min"),
    allocationRow("Fixed Income", row, null, "raw_allocation_fixed_income_usd_mn", "raw_allocation_fixed_income", "raw_target_allocation_fixed_income_usd_mn_min", "raw_target_allocation_fixed_income_min"),
    allocationRow("Cash", row, null, "raw_allocation_cash_usd_mn", "raw_allocation_cash", "raw_target_allocation_cash_usd_mn_min", "raw_target_allocation_cash_min"),
    allocationRow("Other", row, null, "raw_allocation_other_usd_mn", "raw_allocation_other", "raw_target_allocation_other_usd_mn_min", "raw_target_allocation_other_min"),
  ];

  return rows.filter(
    (item) =>
      item.investing !== null ||
      item.currentAllocationMn !== null ||
      item.currentAllocationPct !== null ||
      item.targetAllocationMn !== null ||
      item.targetAllocationPct !== null,
  );
}

function allocationRow(
  assetClass: string,
  row: RuntimeRow | undefined,
  investingKey: string | null,
  currentMnKey: string,
  currentPctKey: string,
  targetMnKey: string,
  targetPctKey: string,
) {
  return {
    assetClass,
    investing: investingKey ? toInvestingLabel(row?.[investingKey]) : null,
    currentAllocationMn: toNumberOrNull(row?.[currentMnKey]),
    currentAllocationPct: toNumberOrNull(row?.[currentPctKey]),
    targetAllocationMn: toNumberOrNull(row?.[targetMnKey]),
    targetAllocationPct: toNumberOrNull(row?.[targetPctKey]),
  };
}

function buildShortDescription({
  entity,
  firmType,
  assetClasses,
  strategies,
  geographies,
  aum,
}: {
  entity: ExplorerEntity;
  firmType: string | null;
  assetClasses: string[];
  strategies: string[];
  geographies: string[];
  aum: number | null;
  dryPowder: number | null;
}) {
  const parts: string[] = [];

  if (firmType) {
    parts.push(firmType);
  } else {
    parts.push(entity === "gp" ? "GP firm" : "LP organization");
  }

  if (assetClasses.length > 0) {
    parts.push(`focused on ${assetClasses.slice(0, 3).join(", ")}`);
  }

  if (strategies.length > 0) {
    parts.push(`with interests in ${strategies.slice(0, 3).join(", ")}`);
  }

  if (geographies.length > 0) {
    parts.push(`across ${geographies.slice(0, 2).join(" and ")}`);
  }

  if (entity === "lp" && aum) {
    parts.push(`reporting ${formatCompactNumber(aum)} USD mn AUM`);
  }

  if (entity === "gp" && aum) {
    parts.push(`with ${formatCompactNumber(aum)} USD mn AUM`);
  }

  return parts.join(" ");
}

async function getLpContactsForMatchRows(matches: MatchmakerRow[]) {
  if (matches.length === 0) {
    return new Map<string, MatchmakerContact[]>();
  }

  const data = await getRuntimeSnapshot();
  const ids = new Set(matches.map((match) => match.firm_id).filter(Boolean));
  const rows = data.lpContacts
    .filter((row) => {
      const firmId = toStringOrNull(row.firm_id) ?? toStringOrNull(row.FIRM_ID);
      return firmId ? ids.has(firmId) : false;
    })
    .sort((left, right) => {
      const leftFirmId = toStringOrNull(left.firm_id) ?? toStringOrNull(left.FIRM_ID);
      const rightFirmId = toStringOrNull(right.firm_id) ?? toStringOrNull(right.FIRM_ID);
      return (
        compareStrings(leftFirmId, rightFirmId) ||
        compareByJobTitleThenName(left, right)
      );
    });

  const map = new Map<string, MatchmakerContact[]>();

  for (const row of rows) {
    const firmId = toStringOrNull(row.firm_id) ?? toStringOrNull(row.FIRM_ID);
    if (!firmId) {
      continue;
    }
    const contact = {
      contact_id: toStringOrNull(row.contact_id) ?? toStringOrNull(row.CONTACT_ID),
      name: toStringOrNull(row.name) ?? toStringOrNull(row.NAME),
      role: toStringOrNull(row.role) ?? toStringOrNull(row.ROLE),
      job_title: toStringOrNull(row.job_title) ?? toStringOrNull(row.JOB_TITLE),
      email: toStringOrNull(row.email) ?? toStringOrNull(row.EMAIL),
      tel: toStringOrNull(row.tel) ?? toStringOrNull(row.TEL),
      city: toStringOrNull(row.city) ?? toStringOrNull(row.CITY),
      country: toStringOrNull(row.country) ?? toStringOrNull(row.COUNTRY),
    } satisfies MatchmakerContact;

    const contacts = map.get(firmId) ?? [];
    if (contacts.length < 3) {
      contacts.push(contact);
      map.set(firmId, contacts);
    }
  }

  return map;
}

function sortRows(rows: RuntimeRow[], sortBy: string, direction: "asc" | "desc") {
  return [...rows].sort((left, right) => {
    const comparison = compareNullableValues(left[sortBy], right[sortBy], direction);
    return comparison || compareStrings(left.firm_name, right.firm_name);
  });
}

function compareNullableValues(
  left: unknown,
  right: unknown,
  direction: "asc" | "desc",
) {
  const leftValue = normalizeSortableValue(left);
  const rightValue = normalizeSortableValue(right);
  const leftMissing = leftValue === null;
  const rightMissing = rightValue === null;

  if (leftMissing && rightMissing) return 0;
  if (leftMissing) return 1;
  if (rightMissing) return -1;

  if (typeof leftValue === "number" && typeof rightValue === "number") {
    return direction === "asc" ? leftValue - rightValue : rightValue - leftValue;
  }

  const comparison = String(leftValue).localeCompare(String(rightValue));
  return direction === "asc" ? comparison : -comparison;
}

function normalizeSortableValue(value: unknown) {
  const numberValue = toNumberOrNull(value);
  if (numberValue !== null) {
    return numberValue;
  }
  return toStringOrNull(value);
}

function compareStrings(left: unknown, right: unknown) {
  return (toStringOrNull(left) ?? "").localeCompare(toStringOrNull(right) ?? "");
}

function compareByJobTitleThenName(left: RuntimeRow, right: RuntimeRow) {
  return (
    compareNullableValues(
      toStringOrNull(left.job_title) ?? toStringOrNull(left.JOB_TITLE),
      toStringOrNull(right.job_title) ?? toStringOrNull(right.JOB_TITLE),
      "asc",
    ) ||
    compareStrings(
      toStringOrNull(left.name) ?? toStringOrNull(left.NAME),
      toStringOrNull(right.name) ?? toStringOrNull(right.NAME),
    )
  );
}

function makeRange(rows: RuntimeRow[], field: string) {
  const values = rows
    .map((row) => toNumberOrNull(row[field]))
    .filter((value): value is number => value !== null);
  return {
    min: values.length > 0 ? Math.min(...values) : null,
    max: values.length > 0 ? Math.max(...values) : null,
  };
}

function toJsonArray(value: unknown) {
  if (typeof value !== "string") {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function stringifyJson(value: string[]) {
  return JSON.stringify(value);
}

function toStringOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function toNumberOrNull(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toBooleanOrNull(value: unknown) {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return null;
}

function toInvestingLabel(value: unknown) {
  const normalized = toStringOrNull(value);
  if (!normalized) return null;
  return normalized;
}

function csvEscape(value: string | number) {
  const stringValue = String(value);
  if (/[",\n]/.test(stringValue)) {
    return `"${stringValue.replaceAll('"', '""')}"`;
  }
  return stringValue;
}
