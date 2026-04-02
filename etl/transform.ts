import type { ExplorerEntity } from "../lib/types.ts";

type RawRow = Record<string, unknown>;

const blankSentinels = new Set([
  "",
  "n/a",
  "na",
  "null",
  "none",
  "unknown",
  "-",
  "--",
]);

export function cleanScalar(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = String(value).replace(/\s+/g, " ").trim();
  if (!normalized) {
    return null;
  }

  return blankSentinels.has(normalized.toLowerCase()) ? null : normalized;
}

export function normalizeColumnName(columnName: string) {
  return columnName
    .trim()
    .toLowerCase()
    .replace(/[%/().:&'-]+/g, " ")
    .replace(/\s+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function parseNumber(value: unknown): number | null {
  const cleaned = cleanScalar(value);
  if (!cleaned) {
    return null;
  }

  const normalized = cleaned
    .replace(/[$,%]/g, "")
    .replace(/\((.+)\)/, "-$1")
    .replace(/,/g, "")
    .trim();
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseBoolean(value: unknown): boolean | null {
  const cleaned = cleanScalar(value)?.toLowerCase();
  if (!cleaned) {
    return null;
  }
  if (["yes", "y", "true", "1"].includes(cleaned)) {
    return true;
  }
  if (["no", "n", "false", "0"].includes(cleaned)) {
    return false;
  }
  return null;
}

export function splitMultiValue(value: unknown) {
  const cleaned = cleanScalar(value);
  if (!cleaned) {
    return [] as string[];
  }

  return Array.from(
    new Set(
      cleaned
        .split(/\s*[|;,/]\s*|\s{2,}|\n+/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function chooseFirstValue(
  row: RawRow,
  candidates: string[],
): string | null {
  for (const candidate of candidates) {
    const value = cleanScalar(row[candidate]);
    if (value) {
      return value;
    }
  }

  return null;
}

export function chooseFirstNumber(
  row: RawRow,
  candidates: string[],
): number | null {
  for (const candidate of candidates) {
    const value = parseNumber(row[candidate]);
    if (value !== null) {
      return value;
    }
  }

  return null;
}

export function collectValues(row: RawRow, candidates: string[]) {
  const values = candidates.flatMap((candidate) => splitMultiValue(row[candidate]));
  return Array.from(new Set(values));
}

export function collectText(row: RawRow, candidates: string[]) {
  return collectValues(row, candidates).join(" | ");
}

export function computeMissingDataScore(
  row: Record<string, unknown>,
  fields: string[],
) {
  const missing = fields.filter((field) => {
    const value = row[field];
    if (Array.isArray(value)) {
      return value.length === 0;
    }
    return value === null || value === undefined || value === "";
  }).length;

  return Number(((missing / fields.length) * 100).toFixed(2));
}

export function dedupeContacts<T extends RawRow>(rows: T[]) {
  const seen = new Set<string>();
  const deduped: T[] = [];

  for (const row of rows) {
    const key = [
      cleanScalar(row["contact_id"]) ?? "",
      cleanScalar(row["firm_id"]) ?? cleanScalar(row["FIRM_ID"]) ?? "",
      cleanScalar(row["email"]) ?? cleanScalar(row["EMAIL"]) ?? "",
      cleanScalar(row["name"]) ?? cleanScalar(row["NAME"]) ?? "",
    ].join("::");

    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(row);
    }
  }

  return deduped;
}

export function buildAssetFlags(
  entity: ExplorerEntity,
  row: RawRow,
): Record<string, boolean> {
  const entityCandidates =
    entity === "gp"
      ? {
          has_pe: ["PE: MAIN FIRM STRATEGY", "PE: STRATEGIES"],
          has_re: ["RE: STRATEGIES", "RE: PROPERTY FOCUS"],
          has_pd: ["PD: MAIN DEBT STRATEGY", "PD: STRATEGIES"],
          has_inf: ["INF: STRATEGIES", "INF: INFRASTRUCTURE INDUSTRIES"],
          has_nr: ["NR: MAIN NATURAL RESOURCES STRATEGY", "NR: STRATEGIES"],
          has_hf: ["HF: FUND TYPES MANAGED", "HF: CORE FUND STRATEGIES OFFERED"],
        }
      : {
          has_pe: ["PE ALLOCATION (%)", "PE: STRATEGY PREFERENCES"],
          has_re: ["RE ALLOCATION (%)", "RE: STRATEGY PREFERENCES"],
          has_pd: ["PD ALLOCATION (%)", "PD: STRATEGY PREFERENCES"],
          has_inf: ["INF ALLOCATION (%)", "INF: STRATEGY PREFERENCES"],
          has_nr: ["NR: ALLOCATION (%)", "NR: STRATEGY PREFERENCES"],
          has_hf: ["HF ALLOCATION (%)", "HF STRATEGY PREFERENCES"],
        };

  return Object.fromEntries(
    Object.entries(entityCandidates).map(([flag, candidates]) => [
      flag,
      candidates.some((candidate) => cleanScalar(row[candidate]) !== null),
    ]),
  );
}

export function buildAssetClassList(flags: Record<string, boolean>) {
  return Object.entries(flags)
    .filter(([, enabled]) => enabled)
    .map(([flag]) => flag.replace(/^has_/, "").toUpperCase());
}
