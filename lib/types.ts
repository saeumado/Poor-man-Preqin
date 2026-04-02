export type ExplorerEntity = "gp" | "lp";
export type SortDirection = "asc" | "desc";

export type OverviewData = {
  kpis: Array<{
    label: string;
    formattedValue: string;
    helper: string;
  }>;
  countryRows: Array<{
    country: string;
    gpFirmCount: number;
    lpFirmCount: number;
    gpDryPowderUsdMn: number;
    lpAumUsdMn: number;
    totalFirmCount: number;
  }>;
};

export type ExplorerRow = {
  firm_id: string;
  firm_name: string;
  city: string | null;
  country: string | null;
  region: string | null;
  website: string | null;
  firm_type: string | null;
  year_established: number | null;
  total_staff: number | null;
  investment_team_staff: number | null;
  aum_usd_mn: number | null;
  dry_powder_usd_mn: number | null;
  funds_closed_count: number | null;
  funds_in_market_count: number | null;
  funds_count: number | null;
  funds_raised_last_10y_usd_mn?: number | null;
  strategy_tags_json: string | null;
  strategy_preferences_json: string | null;
  asset_classes_json: string | null;
  geography_focus_json?: string | null;
  geographic_preferences_json?: string | null;
  first_time_fund_flag: boolean | null;
  first_close_investor_flag: boolean | null;
};

export type ExplorerFilters = {
  regions: string[];
  countries: string[];
  firmTypes: string[];
  assetClasses: string[];
  strategies: string[];
};

export type ExplorerPayload = {
  entity: ExplorerEntity;
  rows: ExplorerRow[];
  total: number;
  page: number;
  pageSize: number;
  ranges: {
    year: { min: number | null; max: number | null };
    value: { min: number | null; max: number | null };
  };
  filters: ExplorerFilters;
  highlights: string[];
};

export type ExplorerDetail = {
  summary: ExplorerRow & {
    address: string | null;
    email: string | null;
    tel: string | null;
    short_description: string | null;
    tpa: string | null;
    allocation_to_alternatives_usd_mn: number | null;
    allocation_to_alternatives_pct: number | null;
  };
  contacts: Array<{
    contact_id: string | null;
    name: string | null;
    role: string | null;
    job_title: string | null;
    email: string | null;
    tel: string | null;
    city: string | null;
    country: string | null;
  }>;
  allocationBreakdown: Array<{
    assetClass: string;
    investing: string | null;
    currentAllocationMn: number | null;
    currentAllocationPct: number | null;
    targetAllocationMn: number | null;
    targetAllocationPct: number | null;
  }>;
  contactsSummaryNote: string | null;
  highlights: string[];
};

export type ExplorerQuery = {
  search: string;
  region: string;
  country: string;
  firmType: string;
  assetClass: string;
  strategy: string;
  minYear: number | null;
  maxYear: number | null;
  minValue: number | null;
  maxValue: number | null;
  page: number;
  pageSize: number;
  sortBy?: string;
  sortDirection: SortDirection;
};

export type MatchmakerGpOption = {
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
  total_staff: number | null;
  investment_team_staff: number | null;
  asset_classes_json: string | null;
  strategy_tags_json: string | null;
  geography_focus_json: string | null;
  short_description: string | null;
};

export type MatchmakerGpFilters = {
  search: string;
  region: string;
  country: string;
  strategy: string;
  minAum: number | null;
  maxAum: number | null;
};

export type MatchmakerGpDiscoveryPayload = {
  options: MatchmakerGpOption[];
  filters: {
    regions: string[];
    countries: string[];
    strategies: string[];
  };
  ranges: {
    aum: {
      min: number | null;
      max: number | null;
    };
  };
};

export type MatchmakerWeightKey =
  | "geography"
  | "assetClass"
  | "strategy"
  | "investorProfile"
  | "emergingManager";

export type MatchmakerWeights = Record<MatchmakerWeightKey, number>;

export type MatchmakerBreakdown = {
  key: MatchmakerWeightKey;
  label: string;
  score: number;
  maxScore: number;
  detail: string;
};

export type MatchmakerContact = {
  contact_id: string | null;
  name: string | null;
  role: string | null;
  job_title: string | null;
  email: string | null;
  tel: string | null;
  city: string | null;
  country: string | null;
};

export type MatchmakerRow = {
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
  total_score: number;
  breakdown: MatchmakerBreakdown[];
  reasons: string[];
  contacts: MatchmakerContact[];
};

export type MatchmakerPayload = {
  gp: {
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
    total_staff: number | null;
    investment_team_staff: number | null;
    asset_classes_json: string | null;
    strategy_tags_json: string | null;
    geography_focus_json: string | null;
    short_description: string | null;
  };
  weights: MatchmakerWeights;
  matches: MatchmakerRow[];
};
