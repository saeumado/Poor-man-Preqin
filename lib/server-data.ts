import fs from "node:fs/promises";
import path from "node:path";

import { queryRows } from "@/lib/duckdb";
import { scoreLpMatches, DEFAULT_MATCH_WEIGHTS } from "@/lib/matchmaker";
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
  const [summary] = await queryRows<{
    gp_firms: number;
    lp_firms: number;
    gp_contacts: number;
    lp_contacts: number;
    gp_dry_powder: number;
    lp_aum: number;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM gp_firms) AS gp_firms,
      (SELECT COUNT(*) FROM lp_firms) AS lp_firms,
      (SELECT COUNT(*) FROM gp_contacts) AS gp_contacts,
      (SELECT COUNT(*) FROM lp_contacts) AS lp_contacts,
      (SELECT COALESCE(SUM(dry_powder_usd_mn), 0) FROM gp_firms) AS gp_dry_powder,
      (SELECT COALESCE(SUM(aum_usd_mn), 0) FROM lp_firms) AS lp_aum
  `);

  const countryRows = await queryRows<{
    country: string;
    gpFirmCount: number;
    lpFirmCount: number;
    gpDryPowderUsdMn: number;
    lpAumUsdMn: number;
    totalFirmCount: number;
  }>(`
    WITH gp_country AS (
      SELECT
        COALESCE(country, 'Unknown') AS country,
        COUNT(*) AS gpFirmCount,
        COALESCE(SUM(dry_powder_usd_mn), 0) AS gpDryPowderUsdMn
      FROM gp_firms
      GROUP BY 1
    ),
    lp_country AS (
      SELECT
        COALESCE(country, 'Unknown') AS country,
        COUNT(*) AS lpFirmCount,
        COALESCE(SUM(aum_usd_mn), 0) AS lpAumUsdMn
      FROM lp_firms
      GROUP BY 1
    )
    SELECT
      COALESCE(gp_country.country, lp_country.country) AS country,
      COALESCE(gp_country.gpFirmCount, 0) AS gpFirmCount,
      COALESCE(lp_country.lpFirmCount, 0) AS lpFirmCount,
      COALESCE(gp_country.gpDryPowderUsdMn, 0) AS gpDryPowderUsdMn,
      COALESCE(lp_country.lpAumUsdMn, 0) AS lpAumUsdMn,
      COALESCE(gp_country.gpFirmCount, 0) + COALESCE(lp_country.lpFirmCount, 0) AS totalFirmCount
    FROM gp_country
    FULL OUTER JOIN lp_country
      ON gp_country.country = lp_country.country
    ORDER BY totalFirmCount DESC, country ASC
    LIMIT 16
  `);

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
    countryRows: countryRows.map((row) => ({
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
  const table = entity === "gp" ? "gp_firms" : "lp_firms";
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
  const sortDirection = query.sortDirection === "asc" ? "ASC" : "DESC";
  const whereClauses = ["1 = 1"];
  const params: Record<string, unknown> = {
    pageSize: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  };

  if (query.search) {
    whereClauses.push("search_blob ILIKE '%' || $search || '%'");
    params.search = query.search;
  }
  if (query.region) {
    whereClauses.push("region = $region");
    params.region = query.region;
  }
  if (query.country) {
    whereClauses.push("country = $country");
    params.country = query.country;
  }
  if (query.firmType) {
    whereClauses.push("firm_type = $firmType");
    params.firmType = query.firmType;
  }
  if (query.assetClass) {
    whereClauses.push("asset_classes_text ILIKE '%' || $assetClass || '%'");
    params.assetClass = query.assetClass;
  }
  if (query.strategy) {
    whereClauses.push(
      entity === "gp"
        ? "strategy_tags_text ILIKE '%' || $strategy || '%'"
        : "strategy_preferences_text ILIKE '%' || $strategy || '%'",
    );
    params.strategy = query.strategy;
  }
  if (query.minYear !== null) {
    whereClauses.push("year_established >= $minYear");
    params.minYear = query.minYear;
  }
  if (query.maxYear !== null) {
    whereClauses.push("year_established <= $maxYear");
    params.maxYear = query.maxYear;
  }
  if (query.minValue !== null) {
    whereClauses.push(`${valueField} >= $minValue`);
    params.minValue = query.minValue;
  }
  if (query.maxValue !== null) {
    whereClauses.push(`${valueField} <= $maxValue`);
    params.maxValue = query.maxValue;
  }
  const fundCountSelect =
    entity === "gp"
      ? "funds_closed_count, funds_in_market_count,"
      : "NULL AS funds_closed_count, NULL AS funds_in_market_count,";
  const rows = await queryRows<
    ExplorerPayload["rows"][number] & { total_count: number }
  >(
    `
      SELECT
        firm_id,
        firm_name,
        city,
        country,
        region,
        website,
        firm_type,
        year_established,
        total_staff,
        investment_team_staff,
        aum_usd_mn,
        dry_powder_usd_mn,
        ${fundCountSelect}
        funds_count,
        strategy_tags_json,
        strategy_preferences_json,
        asset_classes_json,
        first_time_fund_flag,
        first_close_investor_flag,
        COUNT(*) OVER() AS total_count
      FROM ${table}
      WHERE ${whereClauses.join(" AND ")}
      ORDER BY ${sortBy} ${sortDirection} NULLS LAST, firm_name ASC
      LIMIT $pageSize
      OFFSET $offset
    `,
    params,
  );

  const total = rows[0]?.total_count ?? 0;
  const filterOptions = await readFilterOptions();
  const ranges = await queryRows<{
    min_year: number | null;
    max_year: number | null;
    min_value: number | null;
    max_value: number | null;
  }>(`
    SELECT
      MIN(year_established) AS min_year,
      MAX(year_established) AS max_year,
      MIN(${valueField}) AS min_value,
      MAX(${valueField}) AS max_value
    FROM ${table}
  `);

  return {
    entity,
    rows: rows.map(({ total_count: _ignored, ...row }) => {
      const normalizedRow = row as Record<string, unknown>;
      return {
        firm_id:
          toStringOrNull(normalizedRow.firm_id) ??
          toStringOrNull(normalizedRow.FIRM_ID) ??
          "",
        firm_name:
          toStringOrNull(normalizedRow.firm_name) ??
          toStringOrNull(normalizedRow.FIRM_NAME) ??
          "",
        city:
          toStringOrNull(normalizedRow.city) ??
          toStringOrNull(normalizedRow.CITY),
        country:
          toStringOrNull(normalizedRow.country) ??
          toStringOrNull(normalizedRow.COUNTRY),
        region:
          toStringOrNull(normalizedRow.region) ??
          toStringOrNull(normalizedRow.REGION),
        website:
          toStringOrNull(normalizedRow.website) ??
          toStringOrNull(normalizedRow.WEBSITE),
        firm_type:
          toStringOrNull(normalizedRow.firm_type) ??
          toStringOrNull(normalizedRow.FIRM_TYPE),
        year_established:
          toNumberOrNull(normalizedRow.year_established) ??
          toNumberOrNull(normalizedRow.YEAR_ESTABLISHED),
        total_staff:
          toNumberOrNull(normalizedRow.total_staff) ??
          toNumberOrNull(normalizedRow.TOTAL_STAFF),
        investment_team_staff:
          toNumberOrNull(normalizedRow.investment_team_staff) ??
          toNumberOrNull(normalizedRow.INVESTMENT_TEAM_STAFF),
        aum_usd_mn:
          toNumberOrNull(normalizedRow.aum_usd_mn) ??
          toNumberOrNull(normalizedRow.AUM_USD_MN),
        dry_powder_usd_mn:
          toNumberOrNull(normalizedRow.dry_powder_usd_mn) ??
          toNumberOrNull(normalizedRow.DRY_POWDER_USD_MN),
        funds_closed_count:
          toNumberOrNull(normalizedRow.funds_closed_count) ??
          toNumberOrNull(normalizedRow.FUNDS_CLOSED_COUNT),
        funds_in_market_count:
          toNumberOrNull(normalizedRow.funds_in_market_count) ??
          toNumberOrNull(normalizedRow.FUNDS_IN_MARKET_COUNT),
        funds_count:
          toNumberOrNull(normalizedRow.funds_count) ??
          toNumberOrNull(normalizedRow.FUNDS_COUNT),
        funds_raised_last_10y_usd_mn:
          toNumberOrNull(normalizedRow.funds_raised_last_10y_usd_mn) ??
          toNumberOrNull(normalizedRow.FUNDS_RAISED_LAST_10Y_USD_MN),
        strategy_tags_json:
          toStringOrNull(normalizedRow.strategy_tags_json) ??
          toStringOrNull(normalizedRow.STRATEGY_TAGS_JSON),
        strategy_preferences_json:
          toStringOrNull(normalizedRow.strategy_preferences_json) ??
          toStringOrNull(normalizedRow.STRATEGY_PREFERENCES_JSON),
        asset_classes_json:
          toStringOrNull(normalizedRow.asset_classes_json) ??
          toStringOrNull(normalizedRow.ASSET_CLASSES_JSON),
        geography_focus_json:
          toStringOrNull(normalizedRow.geography_focus_json) ??
          toStringOrNull(normalizedRow.GEOGRAPHY_FOCUS_JSON),
        geographic_preferences_json:
          toStringOrNull(normalizedRow.geographic_preferences_json) ??
          toStringOrNull(normalizedRow.GEOGRAPHIC_PREFERENCES_JSON),
        first_time_fund_flag:
          toBooleanOrNull(normalizedRow.first_time_fund_flag) ??
          toBooleanOrNull(normalizedRow.FIRST_TIME_FUND_FLAG),
        first_close_investor_flag:
          toBooleanOrNull(normalizedRow.first_close_investor_flag) ??
          toBooleanOrNull(normalizedRow.FIRST_CLOSE_INVESTOR_FLAG),
      };
    }),
    total: Number(total),
    page: query.page,
    pageSize: query.pageSize,
    ranges: {
      year: {
        min: ranges[0]?.min_year ?? null,
        max: ranges[0]?.max_year ?? null,
      },
      value: {
        min: ranges[0]?.min_value ?? null,
        max: ranges[0]?.max_value ?? null,
      },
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
  const firmTable = entity === "gp" ? "gp_firms" : "lp_firms";
  const contactTable = entity === "gp" ? "gp_contacts" : "lp_contacts";
  const [rawSummary] = await queryRows<Record<string, unknown>>(
    `SELECT * FROM ${firmTable} WHERE firm_id = $firmId LIMIT 1`,
    { firmId },
  );

  const contacts = await queryRows<ExplorerDetail["contacts"][number]>(
    `
      SELECT
        contact_id,
        name,
        role,
        job_title,
        email,
        tel,
        city,
        country
      FROM ${contactTable}
      WHERE firm_id = $firmId
      ORDER BY job_title ASC NULLS LAST, name ASC
      `,
    { firmId },
  );
  const normalizedContacts = contacts.map((contact) => {
    const row = contact as Record<string, unknown>;
    return {
      contact_id: toStringOrNull(row.contact_id) ?? toStringOrNull(row.CONTACT_ID),
      name: toStringOrNull(row.name) ?? toStringOrNull(row.NAME),
      role: toStringOrNull(row.role) ?? toStringOrNull(row.ROLE),
      job_title:
        toStringOrNull(row.job_title) ?? toStringOrNull(row.JOB_TITLE),
      email: toStringOrNull(row.email) ?? toStringOrNull(row.EMAIL),
      tel: toStringOrNull(row.tel) ?? toStringOrNull(row.TEL),
      city: toStringOrNull(row.city) ?? toStringOrNull(row.CITY),
      country: toStringOrNull(row.country) ?? toStringOrNull(row.COUNTRY),
    };
  });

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
  const whereClauses = ["1 = 1"];
  const params: Record<string, unknown> = {};

  if (filters.search) {
    whereClauses.push("search_blob ILIKE '%' || $search || '%'");
    params.search = filters.search;
  }
  if (filters.region) {
    whereClauses.push("region = $region");
    params.region = filters.region;
  }
  if (filters.country) {
    whereClauses.push("country = $country");
    params.country = filters.country;
  }
  if (filters.strategy) {
    whereClauses.push("strategy_tags_text ILIKE '%' || $strategy || '%'");
    params.strategy = filters.strategy;
  }
  if (filters.minAum !== null) {
    whereClauses.push("aum_usd_mn >= $minAum");
    params.minAum = filters.minAum;
  }
  if (filters.maxAum !== null) {
    whereClauses.push("aum_usd_mn <= $maxAum");
    params.maxAum = filters.maxAum;
  }

  const rows = await queryRows<MatchmakerGpOption>(
    `
      SELECT
        firm_id,
        firm_name,
        firm_type,
        country,
        region,
        aum_usd_mn,
        funds_raised_last_10y_usd_mn,
        funds_closed_count,
        funds_in_market_count,
        funds_count,
        total_staff,
        investment_team_staff,
        asset_classes_json,
        strategy_tags_json,
        geography_focus_json
      FROM gp_firms
      WHERE ${whereClauses.join(" AND ")}
      ORDER BY aum_usd_mn DESC NULLS LAST, firm_name ASC
      LIMIT 50
    `,
    params,
  );

  const filterOptions = await readFilterOptions();
  const [ranges] = await queryRows<{
    min_aum: number | null;
    max_aum: number | null;
  }>(`
    SELECT
      MIN(aum_usd_mn) AS min_aum,
      MAX(aum_usd_mn) AS max_aum
    FROM gp_firms
  `);

  return {
    options: rows.map((row) => ({
      ...row,
      firm_id: String(row.firm_id),
      aum_usd_mn: toNumberOrNull(row.aum_usd_mn),
      funds_raised_last_10y_usd_mn: toNumberOrNull(row.funds_raised_last_10y_usd_mn),
      funds_closed_count: toNumberOrNull(row.funds_closed_count),
      funds_in_market_count: toNumberOrNull(row.funds_in_market_count),
      funds_count: toNumberOrNull(row.funds_count),
      total_staff: toNumberOrNull(row.total_staff),
      investment_team_staff: toNumberOrNull(row.investment_team_staff),
      short_description: buildShortDescription({
        entity: "gp",
        firmType: row.firm_type,
        assetClasses: toJsonArray(row.asset_classes_json),
        strategies: toJsonArray(row.strategy_tags_json),
        geographies: toJsonArray(row.geography_focus_json),
        aum: toNumberOrNull(row.aum_usd_mn),
        dryPowder: null,
      }),
    })),
    filters: {
      regions: filterOptions.gp.regions,
      countries: filterOptions.gp.countries,
      strategies: filterOptions.gp.strategies,
    },
    ranges: {
      aum: {
        min: ranges?.min_aum ?? null,
        max: ranges?.max_aum ?? null,
      },
    },
  };
}

export async function getMatchmakerData(
  gpFirmId: string,
  limit = 50,
): Promise<MatchmakerPayload> {
  const [gp] = await queryRows<GpMatchRow>(
    `
      SELECT
        firm_id,
        firm_name,
        firm_type,
        country,
        region,
        aum_usd_mn,
        funds_raised_last_10y_usd_mn,
        funds_closed_count,
        funds_in_market_count,
        funds_count,
        year_established,
        total_staff,
        investment_team_staff,
        asset_classes_json,
        strategy_tags_json,
        geography_focus_json
      FROM gp_firms
      WHERE firm_id = $gpFirmId
      LIMIT 1
    `,
    { gpFirmId },
  );

  if (!gp) {
    throw new Error(`GP firm ${gpFirmId} was not found.`);
  }

  const lpRows = await queryRows<LpMatchRow>(
    `
      SELECT
        firm_id,
        firm_name,
        firm_type,
        city,
        country,
        region,
        website,
        aum_usd_mn,
        alternatives_allocation_pct AS allocation_to_alternatives_pct,
        asset_classes_json,
        strategy_preferences_json,
        geographic_preferences_json,
        first_time_fund_flag,
        first_close_investor_flag
      FROM lp_firms
      ORDER BY firm_name ASC
    `,
  );

  const normalizedLpRows = lpRows.map((row) => {
    const normalized = row as Record<string, unknown>;
    return {
      firm_id:
        toStringOrNull(normalized.firm_id) ??
        toStringOrNull(normalized.FIRM_ID) ??
        "",
      firm_name:
        toStringOrNull(normalized.firm_name) ??
        toStringOrNull(normalized.FIRM_NAME) ??
        "",
      firm_type:
        toStringOrNull(normalized.firm_type) ??
        toStringOrNull(normalized.FIRM_TYPE),
      city:
        toStringOrNull(normalized.city) ??
        toStringOrNull(normalized.CITY),
      country:
        toStringOrNull(normalized.country) ??
        toStringOrNull(normalized.COUNTRY),
      region:
        toStringOrNull(normalized.region) ??
        toStringOrNull(normalized.REGION),
      website:
        toStringOrNull(normalized.website) ??
        toStringOrNull(normalized.WEBSITE),
      aum_usd_mn:
        toNumberOrNull(normalized.aum_usd_mn) ??
        toNumberOrNull(normalized.AUM_USD_MN),
      allocation_to_alternatives_pct:
        toNumberOrNull(normalized.allocation_to_alternatives_pct) ??
        toNumberOrNull(normalized.ALLOCATION_TO_ALTERNATIVES_PCT),
      asset_classes_json:
        toStringOrNull(normalized.asset_classes_json) ??
        toStringOrNull(normalized.ASSET_CLASSES_JSON),
      strategy_preferences_json:
        toStringOrNull(normalized.strategy_preferences_json) ??
        toStringOrNull(normalized.STRATEGY_PREFERENCES_JSON),
      geographic_preferences_json:
        toStringOrNull(normalized.geographic_preferences_json) ??
        toStringOrNull(normalized.GEOGRAPHIC_PREFERENCES_JSON),
      first_time_fund_flag:
        toBooleanOrNull(normalized.first_time_fund_flag) ??
        toBooleanOrNull(normalized.FIRST_TIME_FUND_FLAG),
      first_close_investor_flag:
        toBooleanOrNull(normalized.first_close_investor_flag) ??
        toBooleanOrNull(normalized.FIRST_CLOSE_INVESTOR_FLAG),
    } satisfies LpMatchRow;
  });

  const scoredMatches = scoreLpMatches(gp, normalizedLpRows)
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

function buildDetailSummary(
  entity: ExplorerEntity,
  row?: Record<string, unknown>,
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

function buildLpAllocationBreakdown(row?: Record<string, unknown>) {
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
  row: Record<string, unknown> | undefined,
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
  dryPowder,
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

async function getLpContactsForMatchRows(matches: MatchmakerRow[]) {
  if (matches.length === 0) {
    return new Map<string, MatchmakerContact[]>();
  }

  const ids = matches
    .map((match) => match.firm_id)
    .filter(Boolean)
    .map((value) => `'${value.replaceAll("'", "''")}'`)
    .join(", ");

  const rows = await queryRows<Record<string, unknown>>(
    `
      SELECT
        firm_id,
        contact_id,
        name,
        role,
        job_title,
        email,
        tel,
        city,
        country
      FROM lp_contacts
      WHERE firm_id IN (${ids})
      ORDER BY firm_id ASC, job_title ASC NULLS LAST, name ASC
    `,
  );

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

function csvEscape(value: string | number) {
  const stringValue = String(value);
  if (/[",\n]/.test(stringValue)) {
    return `"${stringValue.replaceAll('"', '""')}"`;
  }
  return stringValue;
}
