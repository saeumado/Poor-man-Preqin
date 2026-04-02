import fs from "node:fs/promises";
import path from "node:path";

import { DuckDBInstance } from "@duckdb/node-api";
import XLSX from "xlsx";

import {
  buildAssetClassList,
  buildAssetFlags,
  chooseFirstNumber,
  chooseFirstValue,
  cleanScalar,
  collectText,
  collectValues,
  computeMissingDataScore,
  dedupeContacts,
  normalizeColumnName,
  parseBoolean,
  parseNumber,
} from "./transform.ts";
import type { ExplorerEntity } from "../lib/types.ts";

type RawRow = Record<string, unknown>;

const rootDir = process.cwd();
const rawDir = path.join(rootDir, "data", "raw");
const processedDir = path.join(rootDir, "data", "processed");
const csvDir = path.join(processedDir, "csv");
const metadataDir = path.join(processedDir, "metadata");

const workbookConfigs = [
  {
    entity: "gp" as const,
    workbook: "GP.xlsx",
    firmsSheet: "Preqin_Export",
    contactsSheet: "Contacts_Export",
  },
  {
    entity: "lp" as const,
    workbook: "LP.xlsx",
    firmsSheet: "Preqin_Export",
    contactsSheet: "Contacts_Export",
  },
];

async function main() {
  await fs.mkdir(csvDir, { recursive: true });
  await fs.mkdir(metadataDir, { recursive: true });

  const filterOptions = {
    gp: createFilterBuckets(),
    lp: createFilterBuckets(),
  };

  const dataDictionary: string[] = [
    "# Preqin Data Dictionary",
    "",
    "Canonical outputs are rebuilt from the Excel exports in `data/raw`.",
    "",
  ];

  for (const config of workbookConfigs) {
    const workbookPath = path.join(rawDir, config.workbook);
    const workbook = XLSX.readFile(workbookPath, {
      cellDates: false,
      dense: true,
    });

    const firmsRaw = XLSX.utils.sheet_to_json<RawRow>(
      workbook.Sheets[config.firmsSheet],
      { defval: "" },
    );
    const contactsRaw = XLSX.utils.sheet_to_json<RawRow>(
      workbook.Sheets[config.contactsSheet],
      { defval: "" },
    );

    const firms = firmsRaw.map((row) => canonicalizeFirm(config.entity, row));
    const contacts = dedupeContacts(
      contactsRaw.map((row) => canonicalizeContact(config.entity, row)),
    );

    firms.forEach((row) => {
      addIfPresent(filterOptions[config.entity].regions, row.region);
      addIfPresent(filterOptions[config.entity].countries, row.country);
      addIfPresent(filterOptions[config.entity].firmTypes, row.firm_type);
      JSON.parse(String(row.asset_classes_json ?? "[]")).forEach((item: string) =>
        addIfPresent(filterOptions[config.entity].assetClasses, item),
      );
      const strategyKey =
        config.entity === "gp" ? "strategy_tags_json" : "strategy_preferences_json";
      JSON.parse(String(row[strategyKey] ?? "[]")).forEach((item: string) =>
        addIfPresent(filterOptions[config.entity].strategies, item),
      );
    });

    await writeCsv(path.join(csvDir, `${config.entity}_firms.csv`), firms);
    await writeCsv(path.join(csvDir, `${config.entity}_contacts.csv`), contacts);

    dataDictionary.push(
      `## ${config.entity.toUpperCase()} firms`,
      "",
      `Source workbook: \`${config.workbook}\` / sheet \`${config.firmsSheet}\``,
      "",
      ...describeFields(firms[0]),
      "",
      `## ${config.entity.toUpperCase()} contacts`,
      "",
      `Source workbook: \`${config.workbook}\` / sheet \`${config.contactsSheet}\``,
      "",
      ...describeFields(contacts[0]),
      "",
    );

    const aliasMap = Object.keys(firmsRaw[0] ?? {}).map((key) => ({
      raw: key,
      alias: normalizeColumnName(key),
    }));

    await fs.writeFile(
      path.join(metadataDir, `${config.entity}-column-aliases.json`),
      JSON.stringify(aliasMap, null, 2),
      "utf8",
    );
  }

  await fs.writeFile(
    path.join(processedDir, "filter-options.json"),
    JSON.stringify(
      {
        gp: materializeOptionSets(filterOptions.gp),
        lp: materializeOptionSets(filterOptions.lp),
      },
      null,
      2,
    ),
    "utf8",
  );

  await fs.writeFile(
    path.join(processedDir, "data-dictionary.md"),
    dataDictionary.join("\n"),
    "utf8",
  );

  await buildDuckDb();
  console.log("Processed data rebuilt successfully.");
}

function canonicalizeFirm(entity: ExplorerEntity, rawRow: RawRow) {
  const raw = Object.fromEntries(
    Object.entries(rawRow).map(([key, value]) => [key, cleanScalar(value)]),
  );

  const assetFlags = buildAssetFlags(entity, rawRow);
  const assetClasses = buildAssetClassList(assetFlags);
  const strategyTags =
    entity === "gp"
      ? collectValues(rawRow, [
          "PE: MAIN FIRM STRATEGY",
          "PE: STRATEGIES",
          "RE: STRATEGIES",
          "PD: MAIN DEBT STRATEGY",
          "PD: STRATEGIES",
          "NR: MAIN NATURAL RESOURCES STRATEGY",
          "NR: STRATEGIES",
          "INF: STRATEGIES",
          "HF: CORE FUND STRATEGIES OFFERED",
          "HF: OTHER FUND STRATEGIES OFFERED",
        ])
      : [];
  const strategyPreferences =
    entity === "lp"
      ? collectValues(rawRow, [
          "PE: STRATEGY PREFERENCES",
          "RE: STRATEGY PREFERENCES",
          "PD: STRATEGY PREFERENCES",
          "NR: STRATEGY PREFERENCES",
          "INF: STRATEGY PREFERENCES",
          "HF STRATEGY PREFERENCES",
        ])
      : [];
  const geographyFocus =
    entity === "gp"
      ? collectValues(rawRow, [
          "PE: GEOGRAPHIC EXPOSURE",
          "RE: GEOGRAPHIC EXPOSURE",
          "PD: GEOGRAPHIC EXPOSURE",
          "NR: GEOGRAPHIC EXPOSURE",
          "INF: GEOGRAPHIC EXPOSURE",
          "HF: GEOGRAPHIC FOCUS",
          "HF: OTHER GEOGRAPHIES",
        ])
      : [];
  const geographicPreferences =
    entity === "lp"
      ? collectValues(rawRow, [
          "PE: GEOGRAPHIC PREFERENCES",
          "RE: GEOGRAPHIC PREFERENCES",
          "PD: GEOGRAPHIC PREFERENCES",
          "NR: GEOGRAPHIC PREFERENCES",
          "INF: GEOGRAPHIC PREFERENCES",
          "HF GEOGRAPHIC PREFERENCES",
        ])
      : [];

  const fundsCount =
    entity === "gp"
      ? sumNumbers([
          parseNumber(rawRow["PE: TOTAL NO. OF FUNDS IN MARKET"]),
          parseNumber(rawRow["PE: TOTAL NO. OF FUNDS CLOSED"]),
          parseNumber(rawRow["RE: TOTAL NO. OF FUNDS IN MARKET"]),
          parseNumber(rawRow["RE: TOTAL NO. OF FUNDS CLOSED"]),
          parseNumber(rawRow["PD: TOTAL NO. OF FUNDS IN MARKET"]),
          parseNumber(rawRow["PD: TOTAL NO. OF FUNDS CLOSED"]),
          parseNumber(rawRow["NR: TOTAL NO. OF FUNDS IN MARKET"]),
          parseNumber(rawRow["NR: TOTAL NO. OF FUNDS CLOSED"]),
          parseNumber(rawRow["INF: TOTAL NO. OF FUNDS IN MARKET"]),
          parseNumber(rawRow["INF: TOTAL NO. OF FUNDS CLOSED"]),
        ])
      : chooseFirstNumber(rawRow, ["FUNDS COUNT"]);

  const canonical = {
    firm_id: chooseFirstValue(rawRow, ["FIRM ID", "FIRM_ID"]) ?? "",
    firm_name:
      chooseFirstValue(rawRow, ["FIRM NAME", "FUND MANAGER", "INVESTOR"]) ?? "",
    city: chooseFirstValue(rawRow, ["CITY"]),
    country: chooseFirstValue(rawRow, ["COUNTRY", "COUNTRY/TERRITORY"]),
    region: chooseFirstValue(rawRow, ["REGION"]),
    website: chooseFirstValue(rawRow, ["WEBSITE"]),
    firm_type: chooseFirstValue(rawRow, ["FIRM TYPE"]),
    year_established: chooseFirstNumber(rawRow, ["YEAR EST."]),
    total_staff: chooseFirstNumber(rawRow, ["TOTAL STAFF"]),
    investment_team_staff: chooseFirstNumber(rawRow, ["INVESTMENT TEAM STAFF"]),
    aum_usd_mn:
      entity === "lp"
        ? chooseFirstNumber(rawRow, ["AUM (USD MN)"])
        : chooseFirstNumber(rawRow, [
            "ALTERNATIVES: ASSETS UNDER MANAGEMENT (USD MN)",
            "TOTAL:ASSETS UNDER MANAGEMENT (USD MN)",
          ]),
    dry_powder_usd_mn:
      entity === "gp"
        ? sumNumbers([
            parseNumber(rawRow["PE: ESTIMATED DRY POWDER (USD MN)"]),
            parseNumber(rawRow["RE: ESTIMATED DRY POWDER(USD MN)"]),
            parseNumber(rawRow["PD: ESTIMATED DRY POWDER (USD MN)"]),
            parseNumber(rawRow["NR: ESTIMATED DRY POWDER (USD. MN)"]),
            parseNumber(rawRow["INF: ESTIMATED DRY POWDER (USD MN)"]),
          ])
        : null,
    funds_count: fundsCount,
    funds_raised_last_10y_usd_mn:
      entity === "gp"
        ? sumNumbers([
            parseNumber(rawRow["PE: TOTAL FUNDS RAISED LAST 10 YEARS (USD MN)"]),
            parseNumber(rawRow["RE: TOTAL FUNDS RAISED IN LAST 10 YEARS (USD MN)"]),
            parseNumber(rawRow["PD: TOTAL FUNDS RAISED (LAST 10 YEARS) (USD MN)"]),
            parseNumber(rawRow["NR: TOTAL FUNDS RAISED (LAST 10 YEARS) (USD. MN)"]),
            parseNumber(rawRow["INF: TOTAL FUNDS RAISED LAST 10 YEARS (USD MN)"]),
          ])
        : null,
    alternatives_allocation_pct:
      entity === "lp"
        ? chooseFirstNumber(rawRow, ["ALLOCATION: ALTERNATIVES (%)"])
        : null,
    pe_target_allocation_pct:
      entity === "lp" ? chooseFirstNumber(rawRow, ["PE TARGET ALLOCATION (%)"]) : null,
    re_target_allocation_pct:
      entity === "lp" ? chooseFirstNumber(rawRow, ["RE TARGET ALLOCATION (%)"]) : null,
    pd_target_allocation_pct:
      entity === "lp" ? chooseFirstNumber(rawRow, ["PD TARGET ALLOCATION (%)"]) : null,
    inf_target_allocation_pct:
      entity === "lp" ? chooseFirstNumber(rawRow, ["INF TARGET ALLOCATION (%)"]) : null,
    nr_target_allocation_pct:
      entity === "lp" ? chooseFirstNumber(rawRow, ["NR: TARGET ALLOCATION (%)"]) : null,
    first_time_fund_flag:
      entity === "lp"
        ? anyTrue([
            parseBoolean(rawRow["PE: FIRST-TIME FUNDS"]),
            parseBoolean(rawRow["RE: FIRST-TIME FUNDS"]),
            parseBoolean(rawRow["PD: FIRST-TIME FUNDS"]),
            parseBoolean(rawRow["NR: FIRST-TIME FUNDS"]),
            parseBoolean(rawRow["INF: FIRST-TIME FUNDS"]),
          ])
        : null,
    first_close_investor_flag:
      entity === "lp"
        ? anyTrue([
            parseBoolean(rawRow["PE: FIRST-CLOSE INVESTOR"]),
            parseBoolean(rawRow["NR: FIRST-CLOSE INVESTOR"]),
          ])
        : null,
    asset_classes_json: JSON.stringify(assetClasses),
    asset_classes_text: assetClasses.join(" | "),
    strategy_tags_json: JSON.stringify(strategyTags),
    strategy_tags_text: strategyTags.join(" | "),
    strategy_preferences_json: JSON.stringify(strategyPreferences),
    strategy_preferences_text: strategyPreferences.join(" | "),
    geography_focus_json: JSON.stringify(geographyFocus),
    geography_focus_text: geographyFocus.join(" | "),
    geographic_preferences_json: JSON.stringify(geographicPreferences),
    geographic_preferences_text: geographicPreferences.join(" | "),
    search_blob: [
      chooseFirstValue(rawRow, ["FIRM NAME", "FUND MANAGER", "INVESTOR"]),
      chooseFirstValue(rawRow, ["CITY"]),
      chooseFirstValue(rawRow, ["COUNTRY"]),
      chooseFirstValue(rawRow, ["REGION"]),
      collectText(rawRow, [
        "PE: MAIN FIRM STRATEGY",
        "PE: STRATEGIES",
        "RE: STRATEGIES",
        "PD: STRATEGIES",
        "NR: STRATEGIES",
        "INF: STRATEGIES",
        "PE: STRATEGY PREFERENCES",
        "RE: STRATEGY PREFERENCES",
        "PD: STRATEGY PREFERENCES",
        "NR: STRATEGY PREFERENCES",
        "INF: STRATEGY PREFERENCES",
      ]),
      assetClasses.join(" "),
    ]
      .filter(Boolean)
      .join(" | "),
  };

  const missingDataScore = computeMissingDataScore(canonical, [
    "firm_id",
    "firm_name",
    "country",
    "region",
    "firm_type",
    entity === "gp" ? "dry_powder_usd_mn" : "aum_usd_mn",
    "funds_count",
  ]);

  return {
    ...raw,
    ...Object.fromEntries(
      Object.keys(raw).map((key) => [`raw_${normalizeColumnName(key)}`, raw[key]]),
    ),
    ...canonical,
    ...assetFlags,
    missing_data_score: missingDataScore,
  };
}

function canonicalizeContact(entity: ExplorerEntity, rawRow: RawRow) {
  const raw = Object.fromEntries(
    Object.entries(rawRow).map(([key, value]) => [key, cleanScalar(value)]),
  );
  const canonical = {
    entity,
    firm_id: chooseFirstValue(rawRow, ["FIRM_ID", "FIRM ID"]) ?? "",
    contact_id: chooseFirstValue(rawRow, ["CONTACT_ID", "CONTACT ID"]),
    firm_name: chooseFirstValue(rawRow, ["FUND MANAGER", "INVESTOR"]),
    firm_type: chooseFirstValue(rawRow, ["FIRM TYPE"]),
    name: chooseFirstValue(rawRow, ["NAME"]),
    title: chooseFirstValue(rawRow, ["TITLE"]),
    role: chooseFirstValue(rawRow, ["ROLE"]),
    job_title: chooseFirstValue(rawRow, ["JOB TITLE"]),
    asset_class: chooseFirstValue(rawRow, ["ASSET CLASS"]),
    email: chooseFirstValue(rawRow, ["EMAIL"]),
    tel: chooseFirstValue(rawRow, ["TEL"]),
    city: chooseFirstValue(rawRow, ["CITY"]),
    state: chooseFirstValue(rawRow, ["STATE"]),
    country: chooseFirstValue(rawRow, ["COUNTRY/TERRITORY"]),
    zip_code: chooseFirstValue(rawRow, ["ZIP CODE"]),
    search_blob: [
      chooseFirstValue(rawRow, ["NAME"]),
      chooseFirstValue(rawRow, ["JOB TITLE"]),
      chooseFirstValue(rawRow, ["ROLE"]),
      chooseFirstValue(rawRow, ["EMAIL"]),
    ]
      .filter(Boolean)
      .join(" | "),
  };

  const missingDataScore = computeMissingDataScore(canonical, [
    "firm_id",
    "name",
    "job_title",
    "email",
    "country",
  ]);

  return {
    ...raw,
    ...Object.fromEntries(
      Object.keys(raw).map((key) => [`raw_${normalizeColumnName(key)}`, raw[key]]),
    ),
    ...canonical,
    missing_data_score: missingDataScore,
  };
}

async function writeCsv(filePath: string, rows: Array<Record<string, unknown>>) {
  const columns = Array.from(
    rows.reduce((set, row) => {
      Object.keys(row).forEach((key) => set.add(key));
      return set;
    }, new Set<string>()),
  );

  const lines = [
    columns.map(escapeCsv).join(","),
    ...rows.map((row) => columns.map((column) => escapeCsv(row[column])).join(",")),
  ];
  await fs.writeFile(filePath, lines.join("\n"), "utf8");
}

async function buildDuckDb() {
  const dbPath = path.join(processedDir, "preqin.duckdb");
  await fs.rm(dbPath, { force: true });
  const instance = await DuckDBInstance.create(dbPath);
  const connection = await instance.connect();

  try {
    for (const table of ["gp_firms", "gp_contacts", "lp_firms", "lp_contacts"]) {
      const csvPath = toDuckPath(path.join(csvDir, `${table}.csv`));
      const parquetPath = toDuckPath(path.join(processedDir, `${table}.parquet`));
      await connection.run(`
        CREATE OR REPLACE TABLE ${table} AS
        SELECT * FROM read_csv_auto('${csvPath}', header = true, all_varchar = false, ignore_errors = true);
      `);
      await connection.run(`
        COPY ${table} TO '${parquetPath}' (FORMAT PARQUET);
      `);
    }
  } finally {
    connection.closeSync();
  }
}

function toDuckPath(filePath: string) {
  return filePath.replace(/\\/g, "/").replace(/'/g, "''");
}

function escapeCsv(value: unknown) {
  if (value === null || value === undefined) {
    return "";
  }
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function createFilterBuckets() {
  return {
    regions: new Set<string>(),
    countries: new Set<string>(),
    firmTypes: new Set<string>(),
    assetClasses: new Set<string>(),
    strategies: new Set<string>(),
  };
}

function materializeOptionSets(optionSet: Record<string, Set<string>>) {
  return Object.fromEntries(
    Object.entries(optionSet).map(([key, value]) => [
      key,
      Array.from(value).sort((left, right) => left.localeCompare(right)),
    ]),
  );
}

function addIfPresent(target: Set<string>, value: unknown) {
  const cleaned = cleanScalar(value);
  if (cleaned) {
    target.add(cleaned);
  }
}

function anyTrue(values: Array<boolean | null>) {
  const known = values.filter((value) => value !== null);
  if (known.length === 0) {
    return null;
  }
  return known.some(Boolean);
}

function sumNumbers(values: Array<number | null>) {
  const available = values.filter((value): value is number => value !== null);
  if (available.length === 0) {
    return null;
  }
  return Number(available.reduce((sum, value) => sum + value, 0).toFixed(2));
}

function describeFields(exampleRow?: Record<string, unknown>) {
  if (!exampleRow) {
    return ["No rows present."];
  }

  return Object.keys(exampleRow)
    .filter((key) => !key.startsWith("raw_"))
    .slice(0, 40)
    .map((key) => `- \`${key}\``);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
