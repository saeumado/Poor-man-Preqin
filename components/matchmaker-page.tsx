"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { formatCompactNumber, parseJsonArray } from "@/lib/utils";
import type {
  MatchmakerGpDiscoveryPayload,
  MatchmakerPayload,
} from "@/lib/types";

const MATCH_LIMIT = 50;
const AUM_RANGE_OPTIONS = [
  { value: "", label: "All" },
  { value: "0-1000", label: "0-1K USD mn" },
  { value: "1000-50000", label: "1K-50K USD mn" },
  { value: "50000-100000", label: "50K-100K USD mn" },
  { value: "100000+", label: "100K+ USD mn" },
] as const;

const EMPTY_GP_DISCOVERY: MatchmakerGpDiscoveryPayload = {
  options: [],
  filters: {
    regions: [],
    countries: [],
    strategies: [],
  },
  ranges: {
    aum: {
      min: null,
      max: null,
    },
  },
};

export function MatchmakerPage() {
  const [gpFilters, setGpFilters] = useState<{
    search: string;
    region: string;
    country: string;
    strategy: string;
    aumRange: string;
  }>({
    search: "",
    region: "",
    country: "",
    strategy: "",
    aumRange: "",
  });
  const deferredSearch = useDeferredValue(gpFilters.search);
  const [gpDiscovery, setGpDiscovery] =
    useState<MatchmakerGpDiscoveryPayload>(EMPTY_GP_DISCOVERY);
  const [selectedGpId, setSelectedGpId] = useState<string>("");
  const [payload, setPayload] = useState<MatchmakerPayload | null>(null);
  const [selectedLpMatchId, setSelectedLpMatchId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      mode: "options",
      search: deferredSearch,
      region: gpFilters.region,
      country: gpFilters.country,
      strategy: gpFilters.strategy,
    });

    const { minAum, maxAum } = getAumRangeBounds(gpFilters.aumRange);
    if (minAum !== null) {
      params.set("minAum", String(minAum));
    }
    if (maxAum !== null) {
      params.set("maxAum", String(maxAum));
    }

    fetch(`/api/matchmaker?${params.toString()}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: MatchmakerGpDiscoveryPayload) => {
        setGpDiscovery(data);
        setSelectedGpId((current) =>
          current && data.options.some((item) => item.firm_id === current)
            ? current
            : (data.options[0]?.firm_id ?? ""),
        );
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") {
          console.error(error);
        }
      });

    return () => controller.abort();
  }, [
    deferredSearch,
    gpFilters.region,
    gpFilters.country,
    gpFilters.strategy,
    gpFilters.aumRange,
  ]);

  useEffect(() => {
    if (!selectedGpId) {
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({
      gpFirmId: selectedGpId,
      limit: String(MATCH_LIMIT),
    });

    fetch(`/api/matchmaker?${params.toString()}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: MatchmakerPayload) => {
        setPayload(data);
        setSelectedLpMatchId((current) =>
          current && data.matches.some((item) => item.firm_id === current)
            ? current
            : (data.matches[0]?.firm_id ?? null),
        );
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") {
          console.error(error);
        }
      });

    return () => controller.abort();
  }, [selectedGpId]);

  const activePayload = selectedGpId ? payload : null;
  const selectedMatch = useMemo(
    () =>
      activePayload?.matches.find((item) => item.firm_id === selectedLpMatchId) ??
      null,
    [activePayload, selectedLpMatchId],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
        <section className="glass-card min-w-0 rounded-[2rem] p-4 md:p-5 lg:basis-[65%] lg:flex-[0_1_65%] lg:max-w-[930px]">
          <div className="min-w-0 space-y-4">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
                Matchmaker
              </p>
              <h2 className="mt-2 break-words text-[1.5rem] font-semibold leading-[1.12] md:text-[1.7rem]">
                Find the right GP first
              </h2>
              <p className="mt-3 max-w-[40ch] break-words text-[15px] leading-[1.55] text-[var(--muted)]">
                Narrow the GP universe with structured filters, select one manager,
                then review ranked LP targets and fit logic.
              </p>
            </div>

            <div className="grid min-w-0 gap-x-3 gap-y-3 sm:grid-cols-2">
              <SelectField
                label="Region"
                value={gpFilters.region}
                options={gpDiscovery.filters.regions}
                onChange={(value) => updateFilter("region", value)}
              />
              <SelectField
                label="Country"
                value={gpFilters.country}
                options={gpDiscovery.filters.countries}
                onChange={(value) => updateFilter("country", value)}
              />
              <SelectField
                label="Strategy"
                value={gpFilters.strategy}
                options={gpDiscovery.filters.strategies}
                onChange={(value) => updateFilter("strategy", value)}
              />
              <SelectField
                label="AUM"
                value={gpFilters.aumRange}
                options={AUM_RANGE_OPTIONS.map((option) => option.value)}
                onChange={(value) => updateFilter("aumRange", value)}
                labels={Object.fromEntries(
                  AUM_RANGE_OPTIONS.map((option) => [option.value, option.label]),
                )}
              />
              <SelectField
                label="GP candidate"
                value={selectedGpId}
                options={gpDiscovery.options.map((option) => option.firm_id)}
                onChange={setSelectedGpId}
                labels={Object.fromEntries(
                  gpDiscovery.options.map((option) => [option.firm_id, option.firm_name]),
                )}
              />
              <Field label="Search GP">
                <input
                  className="h-[3.75rem] w-full min-w-0 rounded-[1rem] border border-[var(--line)] bg-white/80 px-4 py-3 text-[16px] leading-[1.25] outline-none focus:border-[var(--accent)]"
                  placeholder="Name, country, strategy"
                  value={gpFilters.search}
                  onChange={(event) => updateFilter("search", event.target.value)}
                />
              </Field>
            </div>

            {activePayload ? (
              <div className="min-w-0 pt-1">
                <Link
                  className="inline-flex max-w-full items-center justify-center rounded-full bg-[var(--accent)] px-5 py-3 text-[15px] font-semibold leading-none text-white"
                  href={`/api/matchmaker/export?gpFirmId=${activePayload.gp.firm_id}&limit=100`}
                >
                  Export top matches CSV
                </Link>
              </div>
            ) : null}
          </div>
        </section>

        <aside className="glass-card min-w-0 rounded-[2rem] p-4 md:p-5 lg:basis-[35%] lg:flex-[0_1_35%] lg:self-start">
          <div className="min-w-0 space-y-2.5">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
                GP profile
              </p>
              {activePayload ? (
                <>
                  <h3 className="mt-4 break-words text-[1.7rem] font-semibold leading-[1.15]">
                    {activePayload.gp.firm_name}
                  </h3>
                  <p className="mt-3 break-words text-[15px] leading-[1.45] text-[var(--muted)]">
                    {[activePayload.gp.firm_type, activePayload.gp.country, activePayload.gp.region]
                      .filter(Boolean)
                      .join(" • ")}
                  </p>
                </>
              ) : null}
            </div>

            {activePayload ? (
              <div className="grid min-w-0 auto-rows-fr gap-2.5 sm:grid-cols-2">
                <CompactMetric
                  label="AUM"
                  value={withUsdMn(activePayload.gp.aum_usd_mn)}
                  variant="profile"
                />
                <CompactMetric
                  label="Funds raised (10Y)"
                  value={withUsdMn(activePayload.gp.funds_raised_last_10y_usd_mn)}
                  variant="profile"
                />
                <CompactMetric
                  label="Funds"
                  value={activePayload.gp.funds_count?.toLocaleString() ?? "--"}
                  variant="profile"
                />
                <CompactMetric
                  label="Country"
                  value={activePayload.gp.country ?? "--"}
                  variant="profile"
                />
                <CompactMetric
                  label="Total staff"
                  value={activePayload.gp.total_staff?.toLocaleString() ?? "--"}
                  variant="profile"
                />
                <CompactMetric
                  label="Investment staff"
                  value={
                    activePayload.gp.investment_team_staff?.toLocaleString() ?? "--"
                  }
                  variant="profile"
                />
              </div>
            ) : (
              <EmptyPanel
                title="Choose a GP"
                body="Use the GP candidate dropdown and filters on the left to load the GP profile."
              />
            )}
          </div>
        </aside>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.8fr)] lg:items-start">
        <section className="glass-card min-w-0 rounded-[2rem] p-4 md:p-5">
          <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
                Possible LP targets
              </p>
              <h2 className="mt-2 text-2xl font-semibold">
                {activePayload ? activePayload.matches.length.toLocaleString() : "..."} LP matches
              </h2>
              <p className="mt-2 text-sm text-[var(--muted)]">
                Ranked for the currently selected GP.
              </p>
            </div>
            {activePayload ? (
              <div className="flex min-w-0 flex-wrap gap-2">
                <span className="pill">{activePayload.gp.firm_name}</span>
                <span className="pill">
                  AUM: {withUsdMn(activePayload.gp.aum_usd_mn)}
                </span>
                <span className="pill">
                  Raised 10Y: {withUsdMn(activePayload.gp.funds_raised_last_10y_usd_mn)}
                </span>
              </div>
            ) : null}
          </div>

          <div className="mt-4 overflow-x-auto rounded-[1.5rem] border border-[var(--line)] bg-white/80">
            <table className="min-w-[980px] text-sm">
              <thead className="border-b border-[var(--line)] bg-white/70 text-left text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">LP firm</th>
                  <th className="px-4 py-3 font-medium">Location</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Asset class</th>
                  <th className="px-4 py-3 font-medium">Preferences</th>
                  <th className="px-4 py-3 font-medium">AUM</th>
                  <th className="px-4 py-3 font-medium">Score</th>
                </tr>
              </thead>
              <tbody>
                {activePayload?.matches.map((match) => (
                  <tr
                    key={match.firm_id}
                    className={`cursor-pointer border-b border-[var(--line)] last:border-b-0 hover:bg-[var(--accent-soft)]/40 ${
                      selectedLpMatchId === match.firm_id
                        ? "bg-[var(--accent-soft)]/50"
                        : ""
                    }`}
                    onClick={() => setSelectedLpMatchId(match.firm_id)}
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="font-semibold text-slate-900">{match.firm_name}</div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      {formatMatchLocation(match)}
                    </td>
                    <td className="px-4 py-3 align-top">{match.firm_type ?? "--"}</td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap gap-2">
                        {parseJsonArray(match.asset_classes_json)
                          .slice(0, 3)
                          .map((item) => (
                            <span key={item} className="pill">
                              {item}
                            </span>
                          ))}
                        {parseJsonArray(match.asset_classes_json).length === 0 ? (
                          <span className="text-[var(--muted)]">--</span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap gap-2">
                        {parseJsonArray(match.strategy_preferences_json)
                          .slice(0, 3)
                          .map((item) => (
                            <span key={item} className="pill">
                              {item}
                            </span>
                          ))}
                        {parseJsonArray(match.strategy_preferences_json).length === 0 ? (
                          <span className="text-[var(--muted)]">--</span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      {withUsdMn(match.aum_usd_mn)}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="text-lg font-semibold">
                        {match.total_score.toFixed(1)}
                      </div>
                      <div className="text-xs text-[var(--muted)]">out of 100</div>
                    </td>
                  </tr>
                ))}
                {activePayload && activePayload.matches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[var(--muted)]">
                      No LP matches available for the selected GP.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="glass-card min-w-0 rounded-[2rem] p-4 md:p-5">
          {selectedMatch ? (
            <div className="space-y-4">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
                  Why this is a good fit
                </p>
                <h3 className="mt-2 break-words text-2xl font-semibold">
                  {selectedMatch.firm_name}
                </h3>
                <p className="mt-2 break-words text-sm text-[var(--muted)]">
                  {[selectedMatch.firm_type, selectedMatch.country]
                    .filter(Boolean)
                    .join(" • ")}
                </p>
              </div>

              <div className="data-card rounded-[1.5rem] p-4">
                <p className="text-sm text-[var(--muted)]">Total match score</p>
                <p className="mt-2 text-4xl font-semibold">
                  {selectedMatch.total_score.toFixed(1)}
                </p>
              </div>

              <div className="data-card rounded-[1.5rem] p-4">
                <h4 className="text-base font-semibold">Score breakdown</h4>
                <div className="mt-3 space-y-2.5">
                  {selectedMatch.breakdown.map((item) => (
                    <div key={item.key}>
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium">{item.label}</p>
                        <p className="text-sm">
                          {item.score.toFixed(1)} / {item.maxScore}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-[var(--muted)]">{item.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="data-card rounded-[1.5rem] p-4">
                <h4 className="text-base font-semibold">Why this LP matches</h4>
                <ul className="mt-3 space-y-1.5 text-sm text-[var(--muted)]">
                  {selectedMatch.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>

              <div className="data-card rounded-[1.5rem] p-4">
                <h4 className="text-base font-semibold">Top LP contacts</h4>
                <div className="mt-3 space-y-2.5">
                  {selectedMatch.contacts.length > 0 ? (
                    selectedMatch.contacts.map((contact) => {
                      const heading =
                        contact.name?.trim() ||
                        contact.job_title?.trim() ||
                        contact.role?.trim() ||
                        "Name not available";
                      return (
                        <div
                          key={contact.contact_id || `${heading}-${contact.email}`}
                          className="rounded-2xl border border-[var(--line)] bg-white/70 px-4 py-3"
                        >
                          <p className="font-medium">{heading}</p>
                          <p className="mt-1 text-sm text-[var(--muted)]">
                            {[contact.job_title, contact.role]
                              .filter(Boolean)
                              .join(" | ") || "--"}
                          </p>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {[contact.city, contact.country]
                              .filter(Boolean)
                              .join(", ") || "--"}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--muted)]">
                            {contact.email ? <span>{contact.email}</span> : null}
                            {contact.tel ? <span>{contact.tel}</span> : null}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-sm text-[var(--muted)]">
                      No LP contacts available for this match.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <EmptyPanel
              title="Choose an LP match"
              body="Use the top filter bar to choose a GP, then click an LP target to inspect the fit logic."
            />
          )}
        </aside>
      </div>
    </div>
  );

  function updateFilter(key: keyof typeof gpFilters, value: string) {
    setGpFilters((current) => ({ ...current, [key]: value }));
  }
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block break-words text-[13px] font-medium leading-[1.3] text-slate-800">
        {label}
      </span>
      {children}
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
  labels,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  labels?: Record<string, string>;
}) {
  return (
    <Field label={label}>
      <select
        className="h-[3.75rem] w-full min-w-0 rounded-[1rem] border border-[var(--line)] bg-white/80 px-4 py-3 text-[16px] leading-[1.25] outline-none focus:border-[var(--accent)]"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {labels?.[option] ?? option}
          </option>
        ))}
      </select>
    </Field>
  );
}

function CompactMetric({
  label,
  value,
  variant = "default",
}: {
  label: string;
  value: string;
  variant?: "default" | "profile";
}) {
  const cardClasses =
    variant === "profile"
      ? "flex min-h-[106px] flex-col justify-between rounded-[1rem] px-4 py-3.5"
      : "rounded-[1.2rem] px-4 py-3";
  const labelClasses =
    variant === "profile"
      ? "text-[10.5px] leading-[1.4] tracking-[0.22em]"
      : "text-xs tracking-[0.2em]";
  const valueClasses =
    variant === "profile"
      ? "text-[1rem] leading-[1.35] font-semibold"
      : "text-base font-semibold";

  return (
    <div
      className={`min-w-0 overflow-hidden border border-[var(--line)] bg-white/70 ${cardClasses}`}
    >
      <p className={`break-words uppercase text-[var(--muted)] ${labelClasses}`}>
        {label}
      </p>
      <p className={`mt-3 break-words ${valueClasses}`}>{value}</p>
    </div>
  );
}

function EmptyPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-[1.5rem] border border-dashed border-[var(--line)] bg-white/45 px-6 py-14 text-center">
      <h3 className="break-words text-2xl font-semibold">{title}</h3>
      <p className="mt-2 break-words text-sm text-[var(--muted)]">{body}</p>
    </div>
  );
}

function withUsdMn(value: number | null | undefined) {
  return value !== null && value !== undefined
    ? `${formatCompactNumber(value)} USD mn`
    : "--";
}

function getAumRangeBounds(value: string) {
  switch (value) {
    case "0-1000":
      return { minAum: 0, maxAum: 1000 };
    case "1000-50000":
      return { minAum: 1000, maxAum: 50000 };
    case "50000-100000":
      return { minAum: 50000, maxAum: 100000 };
    case "100000+":
      return { minAum: 100000, maxAum: null };
    default:
      return { minAum: null, maxAum: null };
  }
}

function formatMatchLocation(match: MatchmakerPayload["matches"][number]) {
  const primary = [match.city, match.country].filter(Boolean).join(", ");
  if (primary && match.region) {
    return `${primary} | ${match.region}`;
  }
  return primary || match.region || "--";
}
