from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import duckdb
import pandas as pd

from transform import (
    build_asset_class_list,
    build_asset_flags,
    choose_first_number,
    choose_first_value,
    clean_scalar,
    collect_text,
    collect_values,
    compute_missing_data_score,
    dedupe_contacts,
    normalize_column_name,
    parse_boolean,
    parse_number,
)


ROOT_DIR = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT_DIR / "data" / "raw"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
CSV_DIR = PROCESSED_DIR / "csv"
METADATA_DIR = PROCESSED_DIR / "metadata"
RUNTIME_DIR = PROCESSED_DIR / "runtime"
DB_PATH = PROCESSED_DIR / "preqin.duckdb"

FIRM_RUNTIME_FIELDS = [
    "firm_id",
    "firm_name",
    "city",
    "country",
    "region",
    "website",
    "firm_type",
    "year_established",
    "total_staff",
    "investment_team_staff",
    "aum_usd_mn",
    "dry_powder_usd_mn",
    "funds_closed_count",
    "funds_in_market_count",
    "funds_count",
    "funds_raised_last_10y_usd_mn",
    "alternatives_allocation_pct",
    "asset_classes_json",
    "asset_classes_text",
    "strategy_tags_json",
    "strategy_tags_text",
    "strategy_preferences_json",
    "strategy_preferences_text",
    "geography_focus_json",
    "geography_focus_text",
    "geographic_preferences_json",
    "geographic_preferences_text",
    "first_time_fund_flag",
    "first_close_investor_flag",
    "search_blob",
    "raw_address",
    "raw_email",
    "raw_tel",
    "raw_total_staff",
    "raw_investment_team_staff",
    "raw_pe_total_funds_raised_last_10_years_usd_mn",
    "raw_allocation_alternatives_usd_mn",
    "raw_investing_in_pe",
    "raw_pe_allocation_usd_mn",
    "raw_pe_allocation",
    "raw_pe_target_allocation_usd_mn",
    "raw_pe_target_allocation",
    "raw_investing_in_re",
    "raw_re_allocation_usd_mn",
    "raw_re_allocation",
    "raw_re_target_allocation_usd_mn",
    "raw_re_target_allocation",
    "raw_investing_in_hf",
    "raw_hf_allocation_usd_mn",
    "raw_hf_allocation",
    "raw_hf_target_allocation_usd_mn",
    "raw_hf_target_allocation",
    "raw_investing_in_inf",
    "raw_inf_allocation_usd_mn",
    "raw_inf_allocation",
    "raw_inf_target_allocation_usd_mn",
    "raw_inf_target_allocation",
    "raw_investing_in_pd",
    "raw_pd_allocation_usd_mn",
    "raw_pd_allocation",
    "raw_pd_target_allocation_usd_mn",
    "raw_pd_target_allocation",
    "raw_investing_in_nr",
    "raw_nr_allocation_usd_mn",
    "raw_nr_allocation",
    "raw_nr_target_allocation_usd_mn",
    "raw_nr_target_allocation",
    "raw_allocation_equities_usd_mn",
    "raw_allocation_equities",
    "raw_target_allocation_equities_usd_mn_min",
    "raw_target_allocation_equities_min",
    "raw_allocation_fixed_income_usd_mn",
    "raw_allocation_fixed_income",
    "raw_target_allocation_fixed_income_usd_mn_min",
    "raw_target_allocation_fixed_income_min",
    "raw_allocation_cash_usd_mn",
    "raw_allocation_cash",
    "raw_target_allocation_cash_usd_mn_min",
    "raw_target_allocation_cash_min",
    "raw_allocation_other_usd_mn",
    "raw_allocation_other",
    "raw_target_allocation_other_usd_mn_min",
    "raw_target_allocation_other_min",
]

CONTACT_RUNTIME_FIELDS = [
    "firm_id",
    "contact_id",
    "name",
    "role",
    "job_title",
    "email",
    "tel",
    "city",
    "country",
]

WORKBOOK_CONFIGS = [
    {
        "entity": "gp",
        "workbook": "GP.xlsx",
        "firms_sheet": "Preqin_Export",
        "contacts_sheet": "Contacts_Export",
    },
    {
        "entity": "lp",
        "workbook": "LP.xlsx",
        "firms_sheet": "Preqin_Export",
        "contacts_sheet": "Contacts_Export",
    },
]


def main() -> None:
    CSV_DIR.mkdir(parents=True, exist_ok=True)
    METADATA_DIR.mkdir(parents=True, exist_ok=True)
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)

    filter_options = {"gp": make_filter_buckets(), "lp": make_filter_buckets()}
    runtime_rows: dict[str, list[dict[str, Any]]] = {}
    data_dictionary = [
        "# Preqin Data Dictionary",
        "",
        "Canonical outputs are rebuilt from the Excel exports in `data/raw`.",
        "",
    ]

    for config in WORKBOOK_CONFIGS:
        workbook_path = RAW_DIR / config["workbook"]
        firms_df = pd.read_excel(
            workbook_path,
            sheet_name=config["firms_sheet"],
            dtype=object,
            engine="openpyxl",
        ).fillna("")
        contacts_df = pd.read_excel(
            workbook_path,
            sheet_name=config["contacts_sheet"],
            dtype=object,
            engine="openpyxl",
        ).fillna("")

        firms_raw = firms_df.to_dict(orient="records")
        contacts_raw = contacts_df.to_dict(orient="records")

        firms = [canonicalize_firm(config["entity"], row) for row in firms_raw]
        contacts = dedupe_contacts(
            [canonicalize_contact(config["entity"], row) for row in contacts_raw]
        )

        for row in firms:
            add_if_present(filter_options[config["entity"]]["regions"], row.get("region"))
            add_if_present(
                filter_options[config["entity"]]["countries"], row.get("country")
            )
            add_if_present(
                filter_options[config["entity"]]["firmTypes"], row.get("firm_type")
            )
            for item in json.loads(row.get("asset_classes_json", "[]")):
                add_if_present(filter_options[config["entity"]]["assetClasses"], item)

            strategy_key = (
                "strategy_tags_json"
                if config["entity"] == "gp"
                else "strategy_preferences_json"
            )
            for item in json.loads(row.get(strategy_key, "[]")):
                add_if_present(filter_options[config["entity"]]["strategies"], item)

        firms_out = pd.DataFrame(firms)
        contacts_out = pd.DataFrame(contacts)
        firms_out.to_csv(CSV_DIR / f"{config['entity']}_firms.csv", index=False)
        contacts_out.to_csv(CSV_DIR / f"{config['entity']}_contacts.csv", index=False)
        firms_out.to_parquet(PROCESSED_DIR / f"{config['entity']}_firms.parquet", index=False)
        contacts_out.to_parquet(
            PROCESSED_DIR / f"{config['entity']}_contacts.parquet", index=False
        )
        runtime_rows[f"{config['entity']}_firms"] = firms
        runtime_rows[f"{config['entity']}_contacts"] = contacts

        data_dictionary.extend(
            [
                f"## {config['entity'].upper()} firms",
                "",
                f"Source workbook: `{config['workbook']}` / sheet `{config['firms_sheet']}`",
                "",
                *describe_fields(firms[0] if firms else None),
                "",
                f"## {config['entity'].upper()} contacts",
                "",
                f"Source workbook: `{config['workbook']}` / sheet `{config['contacts_sheet']}`",
                "",
                *describe_fields(contacts[0] if contacts else None),
                "",
            ]
        )

        alias_map = [
            {"raw": column, "alias": normalize_column_name(column)}
            for column in firms_df.columns
        ]
        (METADATA_DIR / f"{config['entity']}-column-aliases.json").write_text(
            json.dumps(alias_map, indent=2),
            encoding="utf-8",
        )

    (PROCESSED_DIR / "filter-options.json").write_text(
        json.dumps(
            {
                "gp": materialize_option_sets(filter_options["gp"]),
                "lp": materialize_option_sets(filter_options["lp"]),
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    write_runtime_snapshots(runtime_rows)

    (PROCESSED_DIR / "data-dictionary.md").write_text(
        "\n".join(data_dictionary),
        encoding="utf-8",
    )

    build_duckdb()
    print("Processed data rebuilt successfully.")


def write_runtime_snapshots(rows_by_table: dict[str, list[dict[str, Any]]]) -> None:
    gp_firms = rows_by_table.get("gp_firms", [])
    lp_firms = rows_by_table.get("lp_firms", [])
    gp_contacts = rows_by_table.get("gp_contacts", [])
    lp_contacts = rows_by_table.get("lp_contacts", [])

    snapshots = {
        "overview": build_runtime_overview(gp_firms, lp_firms, gp_contacts, lp_contacts),
        "gp-firms": compact_runtime_rows(gp_firms, FIRM_RUNTIME_FIELDS),
        "lp-firms": compact_runtime_rows(lp_firms, FIRM_RUNTIME_FIELDS),
        "gp-contacts": compact_runtime_rows(gp_contacts, CONTACT_RUNTIME_FIELDS),
        "lp-contacts": compact_runtime_rows(lp_contacts, CONTACT_RUNTIME_FIELDS),
    }

    for name, rows in snapshots.items():
        (RUNTIME_DIR / f"{name}.json").write_text(
            json.dumps(rows, ensure_ascii=False, allow_nan=False),
            encoding="utf-8",
        )


def compact_runtime_rows(
    rows: list[dict[str, Any]], fields: list[str]
) -> list[dict[str, Any]]:
    compacted = []
    for row in rows:
        compacted.append({field: row.get(field) for field in fields if field in row})
    return compacted


def build_runtime_overview(
    gp_firms: list[dict[str, Any]],
    lp_firms: list[dict[str, Any]],
    gp_contacts: list[dict[str, Any]],
    lp_contacts: list[dict[str, Any]],
) -> dict[str, Any]:
    country_map: dict[str, dict[str, Any]] = {}

    for row in gp_firms:
        country = row.get("country") or "Unknown"
        entry = country_map.setdefault(
            str(country),
            {
                "country": str(country),
                "gpFirmCount": 0,
                "lpFirmCount": 0,
                "gpDryPowderUsdMn": 0,
                "lpAumUsdMn": 0,
                "totalFirmCount": 0,
            },
        )
        entry["gpFirmCount"] += 1
        entry["gpDryPowderUsdMn"] += row.get("dry_powder_usd_mn") or 0

    for row in lp_firms:
        country = row.get("country") or "Unknown"
        entry = country_map.setdefault(
            str(country),
            {
                "country": str(country),
                "gpFirmCount": 0,
                "lpFirmCount": 0,
                "gpDryPowderUsdMn": 0,
                "lpAumUsdMn": 0,
                "totalFirmCount": 0,
            },
        )
        entry["lpFirmCount"] += 1
        entry["lpAumUsdMn"] += row.get("aum_usd_mn") or 0

    country_rows = []
    for entry in country_map.values():
        entry["gpDryPowderUsdMn"] = round(entry["gpDryPowderUsdMn"], 2)
        entry["lpAumUsdMn"] = round(entry["lpAumUsdMn"], 2)
        entry["totalFirmCount"] = entry["gpFirmCount"] + entry["lpFirmCount"]
        country_rows.append(entry)

    country_rows.sort(key=lambda item: (-item["totalFirmCount"], item["country"]))

    return {
        "summary": {
            "gp_firms": len(gp_firms),
            "lp_firms": len(lp_firms),
            "gp_contacts": len(gp_contacts),
            "lp_contacts": len(lp_contacts),
            "gp_dry_powder": round(
                sum((row.get("dry_powder_usd_mn") or 0) for row in gp_firms),
                2,
            ),
            "lp_aum": round(
                sum((row.get("aum_usd_mn") or 0) for row in lp_firms),
                2,
            ),
        },
        "countryRows": country_rows[:16],
    }


def canonicalize_firm(entity: str, raw_row: dict[str, Any]) -> dict[str, Any]:
    raw = {key: clean_scalar(value) for key, value in raw_row.items()}
    asset_flags = build_asset_flags(entity, raw_row)
    asset_classes = build_asset_class_list(asset_flags)

    strategy_tags = (
        collect_values(
            raw_row,
            [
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
            ],
        )
        if entity == "gp"
        else []
    )
    strategy_preferences = (
        collect_values(
            raw_row,
            [
                "PE: STRATEGY PREFERENCES",
                "RE: STRATEGY PREFERENCES",
                "PD: STRATEGY PREFERENCES",
                "NR: STRATEGY PREFERENCES",
                "INF: STRATEGY PREFERENCES",
                "HF STRATEGY PREFERENCES",
            ],
        )
        if entity == "lp"
        else []
    )
    geography_focus = (
        collect_values(
            raw_row,
            [
                "PE: GEOGRAPHIC EXPOSURE",
                "RE: GEOGRAPHIC EXPOSURE",
                "PD: GEOGRAPHIC EXPOSURE",
                "NR: GEOGRAPHIC EXPOSURE",
                "INF: GEOGRAPHIC EXPOSURE",
                "HF: GEOGRAPHIC FOCUS",
                "HF: OTHER GEOGRAPHIES",
            ],
        )
        if entity == "gp"
        else []
    )
    geographic_preferences = (
        collect_values(
            raw_row,
            [
                "PE: GEOGRAPHIC PREFERENCES",
                "RE: GEOGRAPHIC PREFERENCES",
                "PD: GEOGRAPHIC PREFERENCES",
                "NR: GEOGRAPHIC PREFERENCES",
                "INF: GEOGRAPHIC PREFERENCES",
                "HF GEOGRAPHIC PREFERENCES",
            ],
        )
        if entity == "lp"
        else []
    )

    funds_closed_count = (
        sum_numbers(
            [
                parse_number(raw_row.get("PE: TOTAL NO. OF FUNDS CLOSED")),
                parse_number(raw_row.get("RE: TOTAL NO. OF FUNDS CLOSED")),
                parse_number(raw_row.get("PD: TOTAL NO. OF FUNDS CLOSED")),
                parse_number(raw_row.get("NR: TOTAL NO. OF FUNDS CLOSED")),
                parse_number(raw_row.get("INF: TOTAL NO. OF FUNDS CLOSED")),
            ]
        )
        if entity == "gp"
        else None
    )
    funds_in_market_count = (
        sum_numbers(
            [
                parse_number(raw_row.get("PE: TOTAL NO. OF FUNDS IN MARKET")),
                parse_number(raw_row.get("RE: TOTAL NO. OF FUNDS IN MARKET")),
                parse_number(raw_row.get("PD: TOTAL NO. OF FUNDS IN MARKET")),
                parse_number(raw_row.get("NR: TOTAL NO. OF FUNDS IN MARKET")),
                parse_number(raw_row.get("INF: TOTAL NO. OF FUNDS IN MARKET")),
            ]
        )
        if entity == "gp"
        else None
    )
    funds_count = (
        sum_numbers([funds_closed_count, funds_in_market_count])
        if entity == "gp"
        else choose_first_number(raw_row, ["FUNDS COUNT"])
    )

    canonical = {
        "firm_id": choose_first_value(raw_row, ["FIRM ID", "FIRM_ID"]) or "",
        "firm_name": choose_first_value(
            raw_row, ["FIRM NAME", "FUND MANAGER", "INVESTOR"]
        )
        or "",
        "city": choose_first_value(raw_row, ["CITY"]),
        "country": choose_first_value(raw_row, ["COUNTRY", "COUNTRY/TERRITORY"]),
        "region": choose_first_value(raw_row, ["REGION"]),
        "website": choose_first_value(raw_row, ["WEBSITE"]),
        "firm_type": choose_first_value(raw_row, ["FIRM TYPE"]),
        "year_established": choose_first_number(raw_row, ["YEAR EST."]),
        "total_staff": choose_first_number(raw_row, ["TOTAL STAFF"]),
        "investment_team_staff": choose_first_number(raw_row, ["INVESTMENT TEAM STAFF"]),
        "aum_usd_mn": (
            choose_first_number(raw_row, ["AUM (USD MN)"])
            if entity == "lp"
            else choose_first_number(
                raw_row,
                [
                    "ALTERNATIVES: ASSETS UNDER MANAGEMENT (USD MN)",
                    "TOTAL:ASSETS UNDER MANAGEMENT (USD MN)",
                ],
            )
        ),
        "dry_powder_usd_mn": (
            sum_numbers(
                [
                    parse_number(raw_row.get("PE: ESTIMATED DRY POWDER (USD MN)")),
                    parse_number(raw_row.get("RE: ESTIMATED DRY POWDER(USD MN)")),
                    parse_number(raw_row.get("PD: ESTIMATED DRY POWDER (USD MN)")),
                    parse_number(raw_row.get("NR: ESTIMATED DRY POWDER (USD. MN)")),
                    parse_number(raw_row.get("INF: ESTIMATED DRY POWDER (USD MN)")),
                ]
            )
            if entity == "gp"
            else None
        ),
        "funds_closed_count": funds_closed_count,
        "funds_in_market_count": funds_in_market_count,
        "funds_count": funds_count,
        "funds_raised_last_10y_usd_mn": (
            sum_numbers(
                [
                    parse_number(
                        raw_row.get("PE: TOTAL FUNDS RAISED LAST 10 YEARS (USD MN)")
                    ),
                    parse_number(
                        raw_row.get("RE: TOTAL FUNDS RAISED IN LAST 10 YEARS (USD MN)")
                    ),
                    parse_number(
                        raw_row.get("PD: TOTAL FUNDS RAISED (LAST 10 YEARS) (USD MN)")
                    ),
                    parse_number(
                        raw_row.get("NR: TOTAL FUNDS RAISED (LAST 10 YEARS) (USD. MN)")
                    ),
                    parse_number(
                        raw_row.get("INF: TOTAL FUNDS RAISED LAST 10 YEARS (USD MN)")
                    ),
                ]
            )
            if entity == "gp"
            else None
        ),
        "alternatives_allocation_pct": (
            choose_first_number(raw_row, ["ALLOCATION: ALTERNATIVES (%)"])
            if entity == "lp"
            else None
        ),
        "pe_target_allocation_pct": (
            choose_first_number(raw_row, ["PE TARGET ALLOCATION (%)"])
            if entity == "lp"
            else None
        ),
        "re_target_allocation_pct": (
            choose_first_number(raw_row, ["RE TARGET ALLOCATION (%)"])
            if entity == "lp"
            else None
        ),
        "pd_target_allocation_pct": (
            choose_first_number(raw_row, ["PD TARGET ALLOCATION (%)"])
            if entity == "lp"
            else None
        ),
        "inf_target_allocation_pct": (
            choose_first_number(raw_row, ["INF TARGET ALLOCATION (%)"])
            if entity == "lp"
            else None
        ),
        "nr_target_allocation_pct": (
            choose_first_number(raw_row, ["NR: TARGET ALLOCATION (%)"])
            if entity == "lp"
            else None
        ),
        "first_time_fund_flag": (
            any_true(
                [
                    parse_boolean(raw_row.get("PE: FIRST-TIME FUNDS")),
                    parse_boolean(raw_row.get("RE: FIRST-TIME FUNDS")),
                    parse_boolean(raw_row.get("PD: FIRST-TIME FUNDS")),
                    parse_boolean(raw_row.get("NR: FIRST-TIME FUNDS")),
                    parse_boolean(raw_row.get("INF: FIRST-TIME FUNDS")),
                ]
            )
            if entity == "lp"
            else None
        ),
        "first_close_investor_flag": (
            any_true(
                [
                    parse_boolean(raw_row.get("PE: FIRST-CLOSE INVESTOR")),
                    parse_boolean(raw_row.get("NR: FIRST-CLOSE INVESTOR")),
                ]
            )
            if entity == "lp"
            else None
        ),
        "asset_classes_json": json.dumps(asset_classes),
        "asset_classes_text": " | ".join(asset_classes),
        "strategy_tags_json": json.dumps(strategy_tags),
        "strategy_tags_text": " | ".join(strategy_tags),
        "strategy_preferences_json": json.dumps(strategy_preferences),
        "strategy_preferences_text": " | ".join(strategy_preferences),
        "geography_focus_json": json.dumps(geography_focus),
        "geography_focus_text": " | ".join(geography_focus),
        "geographic_preferences_json": json.dumps(geographic_preferences),
        "geographic_preferences_text": " | ".join(geographic_preferences),
        "search_blob": " | ".join(
            part
            for part in [
                choose_first_value(raw_row, ["FIRM NAME", "FUND MANAGER", "INVESTOR"]),
                choose_first_value(raw_row, ["CITY"]),
                choose_first_value(raw_row, ["COUNTRY"]),
                choose_first_value(raw_row, ["REGION"]),
                collect_text(
                    raw_row,
                    [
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
                    ],
                ),
                " ".join(asset_classes),
            ]
            if part
        ),
    }

    missing_data_score = compute_missing_data_score(
        canonical,
        [
            "firm_id",
            "firm_name",
            "country",
            "region",
            "firm_type",
            "dry_powder_usd_mn" if entity == "gp" else "aum_usd_mn",
            "funds_count",
        ],
    )

    raw_aliases = {f"raw_{normalize_column_name(key)}": value for key, value in raw.items()}
    return {
        **raw,
        **raw_aliases,
        **canonical,
        **asset_flags,
        "missing_data_score": missing_data_score,
    }


def canonicalize_contact(entity: str, raw_row: dict[str, Any]) -> dict[str, Any]:
    raw = {key: clean_scalar(value) for key, value in raw_row.items()}
    canonical = {
        "entity": entity,
        "firm_id": choose_first_value(raw_row, ["FIRM_ID", "FIRM ID"]) or "",
        "contact_id": choose_first_value(raw_row, ["CONTACT_ID", "CONTACT ID"]),
        "firm_name": choose_first_value(raw_row, ["FUND MANAGER", "INVESTOR"]),
        "firm_type": choose_first_value(raw_row, ["FIRM TYPE"]),
        "name": choose_first_value(raw_row, ["NAME"]),
        "title": choose_first_value(raw_row, ["TITLE"]),
        "role": choose_first_value(raw_row, ["ROLE"]),
        "job_title": choose_first_value(raw_row, ["JOB TITLE"]),
        "asset_class": choose_first_value(raw_row, ["ASSET CLASS"]),
        "email": choose_first_value(raw_row, ["EMAIL"]),
        "tel": choose_first_value(raw_row, ["TEL"]),
        "city": choose_first_value(raw_row, ["CITY"]),
        "state": choose_first_value(raw_row, ["STATE"]),
        "country": choose_first_value(raw_row, ["COUNTRY/TERRITORY"]),
        "zip_code": choose_first_value(raw_row, ["ZIP CODE"]),
        "search_blob": " | ".join(
            part
            for part in [
                choose_first_value(raw_row, ["NAME"]),
                choose_first_value(raw_row, ["JOB TITLE"]),
                choose_first_value(raw_row, ["ROLE"]),
                choose_first_value(raw_row, ["EMAIL"]),
            ]
            if part
        ),
    }
    missing_data_score = compute_missing_data_score(
        canonical, ["firm_id", "name", "job_title", "email", "country"]
    )
    raw_aliases = {f"raw_{normalize_column_name(key)}": value for key, value in raw.items()}
    return {**raw, **raw_aliases, **canonical, "missing_data_score": missing_data_score}


def build_duckdb() -> None:
    if DB_PATH.exists():
        DB_PATH.unlink()
    connection = duckdb.connect(str(DB_PATH))
    try:
        for table_name in ["gp_firms", "gp_contacts", "lp_firms", "lp_contacts"]:
            parquet_path = (PROCESSED_DIR / f"{table_name}.parquet").as_posix()
            connection.execute(
                f"CREATE OR REPLACE TABLE {table_name} AS SELECT * FROM read_parquet('{parquet_path}')"
            )
    finally:
        connection.close()


def make_filter_buckets() -> dict[str, set[str]]:
    return {
        "regions": set(),
        "countries": set(),
        "firmTypes": set(),
        "assetClasses": set(),
        "strategies": set(),
    }


def materialize_option_sets(option_set: dict[str, set[str]]) -> dict[str, list[str]]:
    return {key: sorted(value) for key, value in option_set.items()}


def add_if_present(target: set[str], value: Any) -> None:
    cleaned = clean_scalar(value)
    if cleaned is not None:
        target.add(cleaned)


def any_true(values: list[bool | None]) -> bool | None:
    known = [value for value in values if value is not None]
    if not known:
        return None
    return any(known)


def sum_numbers(values: list[float | None]) -> float | None:
    available = [value for value in values if value is not None]
    if not available:
        return None
    return round(sum(available), 2)


def describe_fields(example_row: dict[str, Any] | None) -> list[str]:
    if not example_row:
        return ["No rows present."]
    return [f"- `{key}`" for key in list(example_row.keys()) if not key.startswith("raw_")][:40]


if __name__ == "__main__":
    main()
