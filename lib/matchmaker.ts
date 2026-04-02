import type {
  MatchmakerBreakdown,
  MatchmakerRow,
  MatchmakerWeightKey,
  MatchmakerWeights,
} from "@/lib/types";

type GpCandidate = {
  firm_id: string;
  firm_name: string;
  firm_type: string | null;
  country: string | null;
  region: string | null;
  aum_usd_mn: number | null;
  funds_raised_last_10y_usd_mn: number | null;
  asset_classes_json: string | null;
  strategy_tags_json: string | null;
  geography_focus_json: string | null;
  year_established: number | null;
  funds_count: number | null;
};

type LpCandidate = Omit<MatchmakerRow, "total_score" | "breakdown" | "reasons" | "contacts">;

export const DEFAULT_MATCH_WEIGHTS: MatchmakerWeights = {
  geography: 35,
  assetClass: 25,
  strategy: 20,
  investorProfile: 10,
  emergingManager: 10,
};

const BREAKDOWN_LABELS: Record<MatchmakerWeightKey, string> = {
  geography: "Geography overlap",
  assetClass: "Asset-class overlap",
  strategy: "Strategy overlap",
  investorProfile: "Investor profile compatibility",
  emergingManager: "First-time / first-close compatibility",
};

const HIGH_CONVICTION_LP_TYPES = [
  "fund of funds",
  "family office",
  "endowment",
  "foundation",
  "pension",
  "insurance",
  "sovereign",
  "asset manager",
  "wealth manager",
  "consultant",
];

const MEDIUM_CONVICTION_LP_TYPES = [
  "bank",
  "investment company",
  "holding company",
  "corporate",
  "government agency",
];

export function scoreLpMatches(
  gp: GpCandidate,
  lpCandidates: LpCandidate[],
): MatchmakerRow[] {
  return lpCandidates
    .map((lp) => {
      const breakdown = buildBreakdown(gp, lp);
      const totalScore = breakdown.reduce((sum, item) => sum + item.score, 0);
      return {
        ...lp,
        total_score: roundScore(totalScore),
        breakdown,
        reasons: buildReasons(gp, lp, breakdown),
        contacts: [],
      };
    })
    .sort((left, right) => {
      if (right.total_score !== left.total_score) {
        return right.total_score - left.total_score;
      }
      if ((right.aum_usd_mn ?? -1) !== (left.aum_usd_mn ?? -1)) {
        return (right.aum_usd_mn ?? -1) - (left.aum_usd_mn ?? -1);
      }
      return left.firm_name.localeCompare(right.firm_name);
    });
}

function buildBreakdown(gp: GpCandidate, lp: LpCandidate): MatchmakerBreakdown[] {
  const gpGeographies = makeTokenSet([
    ...parseJsonArray(gp.geography_focus_json),
    gp.country,
    gp.region,
  ]);
  const lpGeographies = makeTokenSet([
    ...parseJsonArray(lp.geographic_preferences_json),
    lp.country,
    lp.region,
  ]);
  const gpAssetClasses = makeTokenSet(parseJsonArray(gp.asset_classes_json));
  const lpAssetClasses = makeTokenSet(parseJsonArray(lp.asset_classes_json));
  const gpStrategies = makeTokenSet(parseJsonArray(gp.strategy_tags_json));
  const lpStrategies = makeTokenSet(parseJsonArray(lp.strategy_preferences_json));

  return [
    overlapBreakdown(
      "geography",
      gpGeographies,
      lpGeographies,
      DEFAULT_MATCH_WEIGHTS.geography,
    ),
    overlapBreakdown(
      "assetClass",
      gpAssetClasses,
      lpAssetClasses,
      DEFAULT_MATCH_WEIGHTS.assetClass,
    ),
    overlapBreakdown(
      "strategy",
      gpStrategies,
      lpStrategies,
      DEFAULT_MATCH_WEIGHTS.strategy,
    ),
    investorProfileBreakdown(lp),
    emergingManagerBreakdown(gp, lp),
  ];
}

function overlapBreakdown(
  key: "geography" | "assetClass" | "strategy",
  left: Set<string>,
  right: Set<string>,
  maxScore: number,
): MatchmakerBreakdown {
  const shared = [...left].filter((item) => right.has(item));
  if (left.size === 0 || right.size === 0 || shared.length === 0) {
    return {
      key,
      label: BREAKDOWN_LABELS[key],
      score: 0,
      maxScore,
      detail: "No usable overlap in canonical fields.",
    };
  }

  const denominator = Math.max(1, Math.min(left.size, right.size));
  const ratio = Math.min(1, shared.length / denominator);
  return {
    key,
    label: BREAKDOWN_LABELS[key],
    score: roundScore(maxScore * ratio),
    maxScore,
    detail: `Shared: ${shared.slice(0, 4).join(", ")}${shared.length > 4 ? ", ..." : ""}`,
  };
}

function investorProfileBreakdown(lp: LpCandidate): MatchmakerBreakdown {
  const maxScore = DEFAULT_MATCH_WEIGHTS.investorProfile;
  const firmType = normalizeToken(lp.firm_type);
  if (!firmType) {
    return {
      key: "investorProfile",
      label: BREAKDOWN_LABELS.investorProfile,
      score: 0,
      maxScore,
      detail: "LP firm type not available.",
    };
  }

  const alternativesPct = lp.allocation_to_alternatives_pct ?? null;
  let ratio = 0.4;
  let detail = `${lp.firm_type} profile available.`;

  if (HIGH_CONVICTION_LP_TYPES.some((keyword) => firmType.includes(keyword))) {
    ratio = 1;
    detail = `${lp.firm_type} is typically active in alternative-manager selection.`;
  } else if (
    MEDIUM_CONVICTION_LP_TYPES.some((keyword) => firmType.includes(keyword))
  ) {
    ratio = 0.7;
    detail = `${lp.firm_type} can be a relevant allocator profile for manager outreach.`;
  }

  if (alternativesPct !== null && alternativesPct >= 10) {
    ratio = Math.max(ratio, 0.85);
    detail = `${detail} Alternatives allocation is ${alternativesPct.toFixed(2)}%.`;
  }

  return {
    key: "investorProfile",
    label: BREAKDOWN_LABELS.investorProfile,
    score: roundScore(maxScore * ratio),
    maxScore,
    detail,
  };
}

function emergingManagerBreakdown(
  gp: GpCandidate,
  lp: LpCandidate,
): MatchmakerBreakdown {
  const maxScore = DEFAULT_MATCH_WEIGHTS.emergingManager;
  const supportsFirstTime = lp.first_time_fund_flag === true;
  const supportsFirstClose = lp.first_close_investor_flag === true;
  const emergingManager = isEmergingManager(gp);

  if (!supportsFirstTime && !supportsFirstClose) {
    return {
      key: "emergingManager",
      label: BREAKDOWN_LABELS.emergingManager,
      score: 0,
      maxScore,
      detail: "No first-time or first-close preference disclosed.",
    };
  }

  let ratio = 0.35;
  const reasons: string[] = [];

  if (supportsFirstTime) {
    ratio += emergingManager ? 0.4 : 0.2;
    reasons.push(
      emergingManager
        ? "LP signals openness to first-time funds and GP looks like an emerging manager."
        : "LP signals openness to first-time funds.",
    );
  }
  if (supportsFirstClose) {
    ratio += emergingManager ? 0.25 : 0.15;
    reasons.push(
      emergingManager
        ? "First-close appetite is relevant for a smaller or newer GP profile."
        : "LP discloses first-close appetite.",
    );
  }

  return {
    key: "emergingManager",
    label: BREAKDOWN_LABELS.emergingManager,
    score: roundScore(maxScore * Math.min(1, ratio)),
    maxScore,
    detail: reasons.join(" "),
  };
}

function buildReasons(
  gp: GpCandidate,
  lp: LpCandidate,
  breakdown: MatchmakerBreakdown[],
): string[] {
  const reasons = breakdown
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((item) => item.detail);

  if (lp.aum_usd_mn !== null) {
    reasons.push(`LP reports ${formatMoney(lp.aum_usd_mn)} USD mn AUM.`);
  }
  if (lp.allocation_to_alternatives_pct !== null) {
    reasons.push(
      `LP allocates ${lp.allocation_to_alternatives_pct.toFixed(2)}% to alternatives.`,
    );
  }
  if (isEmergingManager(gp)) {
    reasons.push("GP profile qualifies as an emerging-manager style candidate in this MVP.");
  }

  return uniqueStrings(reasons).slice(0, 5);
}

function isEmergingManager(gp: GpCandidate) {
  const currentYear = new Date().getFullYear();
  return (
    (gp.year_established !== null && gp.year_established >= currentYear - 10) ||
    (gp.funds_count !== null && gp.funds_count <= 3)
  );
}

function parseJsonArray(value: string | null | undefined) {
  if (!value) {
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

function makeTokenSet(values: Array<string | null | undefined>) {
  return new Set(
    values
      .flatMap((value) => value ?? [])
      .map((value) => normalizeToken(value))
      .filter((value): value is string => Boolean(value)),
  );
}

function normalizeToken(value: string | null | undefined) {
  if (!value) {
    return null;
  }
  return value.trim().toLowerCase();
}

function roundScore(value: number) {
  return Math.round(value * 10) / 10;
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: value >= 1000 ? 1 : 2,
  }).format(value);
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}
