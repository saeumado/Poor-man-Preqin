from __future__ import annotations

import re
from typing import Any, Iterable


BLANK_SENTINELS = {"", "n/a", "na", "null", "none", "unknown", "-", "--"}


def clean_scalar(value: Any) -> str | None:
    if value is None:
        return None

    normalized = re.sub(r"\s+", " ", str(value)).strip()
    if not normalized:
        return None

    return None if normalized.lower() in BLANK_SENTINELS else normalized


def normalize_column_name(column_name: str) -> str:
    normalized = re.sub(r"[%/().:&'\-]+", " ", column_name.strip().lower())
    normalized = re.sub(r"\s+", "_", normalized)
    return normalized.strip("_")


def parse_number(value: Any) -> float | None:
    cleaned = clean_scalar(value)
    if cleaned is None:
        return None

    normalized = cleaned.replace("$", "").replace("%", "").replace(",", "").strip()
    normalized = re.sub(r"^\((.+)\)$", r"-\1", normalized)
    try:
        return float(normalized)
    except ValueError:
        return None


def parse_boolean(value: Any) -> bool | None:
    cleaned = clean_scalar(value)
    if cleaned is None:
        return None

    lowered = cleaned.lower()
    if lowered in {"yes", "y", "true", "1"}:
        return True
    if lowered in {"no", "n", "false", "0"}:
        return False
    return None


def split_multi_value(value: Any) -> list[str]:
    cleaned = clean_scalar(value)
    if cleaned is None:
        return []

    parts = re.split(r"\s*[|;,/]\s*|\s{2,}|\n+", cleaned)
    return list(dict.fromkeys(part.strip() for part in parts if part.strip()))


def choose_first_value(row: dict[str, Any], candidates: Iterable[str]) -> str | None:
    for candidate in candidates:
      value = clean_scalar(row.get(candidate))
      if value is not None:
          return value
    return None


def choose_first_number(row: dict[str, Any], candidates: Iterable[str]) -> float | None:
    for candidate in candidates:
        value = parse_number(row.get(candidate))
        if value is not None:
            return value
    return None


def collect_values(row: dict[str, Any], candidates: Iterable[str]) -> list[str]:
    values: list[str] = []
    for candidate in candidates:
        values.extend(split_multi_value(row.get(candidate)))
    return list(dict.fromkeys(values))


def collect_text(row: dict[str, Any], candidates: Iterable[str]) -> str:
    return " | ".join(collect_values(row, candidates))


def compute_missing_data_score(row: dict[str, Any], fields: Iterable[str]) -> float:
    field_list = list(fields)
    missing = 0
    for field in field_list:
        value = row.get(field)
        if isinstance(value, list):
            missing += 1 if not value else 0
        elif value in (None, ""):
            missing += 1

    return round((missing / len(field_list)) * 100, 2) if field_list else 0.0


def dedupe_contacts(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[str] = set()
    deduped: list[dict[str, Any]] = []
    for row in rows:
        key = "::".join(
            [
                clean_scalar(row.get("contact_id")) or "",
                clean_scalar(row.get("firm_id")) or clean_scalar(row.get("FIRM_ID")) or "",
                clean_scalar(row.get("email")) or clean_scalar(row.get("EMAIL")) or "",
                clean_scalar(row.get("name")) or clean_scalar(row.get("NAME")) or "",
            ]
        )
        if key not in seen:
            seen.add(key)
            deduped.append(row)
    return deduped


def build_asset_flags(entity: str, row: dict[str, Any]) -> dict[str, bool]:
    if entity == "gp":
        candidates = {
            "has_pe": ["PE: MAIN FIRM STRATEGY", "PE: STRATEGIES"],
            "has_re": ["RE: STRATEGIES", "RE: PROPERTY FOCUS"],
            "has_pd": ["PD: MAIN DEBT STRATEGY", "PD: STRATEGIES"],
            "has_inf": ["INF: STRATEGIES", "INF: INFRASTRUCTURE INDUSTRIES"],
            "has_nr": ["NR: MAIN NATURAL RESOURCES STRATEGY", "NR: STRATEGIES"],
            "has_hf": ["HF: FUND TYPES MANAGED", "HF: CORE FUND STRATEGIES OFFERED"],
        }
    else:
        candidates = {
            "has_pe": ["PE ALLOCATION (%)", "PE: STRATEGY PREFERENCES"],
            "has_re": ["RE ALLOCATION (%)", "RE: STRATEGY PREFERENCES"],
            "has_pd": ["PD ALLOCATION (%)", "PD: STRATEGY PREFERENCES"],
            "has_inf": ["INF ALLOCATION (%)", "INF: STRATEGY PREFERENCES"],
            "has_nr": ["NR: ALLOCATION (%)", "NR: STRATEGY PREFERENCES"],
            "has_hf": ["HF ALLOCATION (%)", "HF STRATEGY PREFERENCES"],
        }

    return {
        flag: any(clean_scalar(row.get(candidate)) is not None for candidate in names)
        for flag, names in candidates.items()
    }


def build_asset_class_list(flags: dict[str, bool]) -> list[str]:
    return [flag.replace("has_", "").upper() for flag, enabled in flags.items() if enabled]
