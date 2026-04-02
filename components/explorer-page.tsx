"use client";

import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { formatCompactNumber, parseJsonArray } from "@/lib/utils";
import type {
  ExplorerDetail,
  ExplorerEntity,
  ExplorerPayload,
  ExplorerRow,
} from "@/lib/types";

type Props = {
  entity: ExplorerEntity;
  title: string;
  description: string;
};

const valueColumnLabel: Record<ExplorerEntity, string> = {
  gp: "AUM (USD mn)",
  lp: "AUM (USD mn)",
};

export function ExplorerPage({ entity, title, description }: Props) {
  const [payload, setPayload] = useState<ExplorerPayload | null>(null);
  const [selectedFirmId, setSelectedFirmId] = useState<string | null>(null);
  const [selectedFirm, setSelectedFirm] = useState<ExplorerDetail | null>(null);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [filters, setFilters] = useState({
    region: "",
    country: "",
    firmType: "",
    assetClass: "",
    strategy: "",
    minYear: "",
    maxYear: "",
    minValue: "",
    maxValue: "",
  });
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState(
    "aum_usd_mn",
  );
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const pageSize = 25;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      entity,
      search: deferredSearch,
      page: String(page),
      pageSize: String(pageSize),
      sortBy,
      sortDirection,
    });

    Object.entries(filters).forEach(([key, value]) => {
      if (value) {
        params.set(key, value);
      }
    });

    fetch(`/api/firms?${params.toString()}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: ExplorerPayload) => setPayload(data))
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") {
          console.error(error);
        }
      });

    return () => controller.abort();
  }, [entity, deferredSearch, filters, page, sortBy, sortDirection]);

  useEffect(() => {
    if (!selectedFirmId) {
      setSelectedFirm(null);
      return;
    }

    const controller = new AbortController();
    fetch(`/api/firms/${entity}/${selectedFirmId}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data: ExplorerDetail) => setSelectedFirm(data))
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") {
          console.error(error);
        }
      });

    return () => controller.abort();
  }, [entity, selectedFirmId]);

  const columns = useMemo<ColumnDef<ExplorerRow>[]>(
    () => [
      {
        accessorKey: "firm_name",
        header: "Firm",
        cell: ({ row }) => (
          <button
            className="text-left font-semibold text-slate-900 hover:text-[var(--accent)]"
            onClick={() => setSelectedFirmId(row.original.firm_id)}
            type="button"
          >
            {row.original.firm_name}
          </button>
        ),
      },
      { accessorKey: "city", header: "City" },
      { accessorKey: "region", header: "Region" },
      { accessorKey: "country", header: "Country" },
      { accessorKey: "firm_type", header: "Type" },
      {
        accessorKey: "aum_usd_mn",
        header: valueColumnLabel[entity],
        cell: ({ row }) =>
          formatCompactNumber(row.getValue<number>("aum_usd_mn")),
      },
      ...(entity === "gp"
        ? ([
            {
              accessorKey: "funds_closed_count",
              header: "Funds closed",
              cell: ({ row }) =>
                row.original.funds_closed_count?.toLocaleString() ?? "--",
            },
            {
              accessorKey: "funds_in_market_count",
              header: "Funds in market",
              cell: ({ row }) =>
                row.original.funds_in_market_count?.toLocaleString() ?? "--",
            },
          ] satisfies ColumnDef<ExplorerRow>[])
        : ([
            {
              accessorKey: "funds_count",
              header: "Funds",
              cell: ({ row }) => row.original.funds_count?.toLocaleString() ?? "--",
            },
          ] satisfies ColumnDef<ExplorerRow>[])),
      {
        accessorKey: "year_established",
        header: "Year",
        cell: ({ row }) => row.original.year_established ?? "--",
      },
    ],
    [entity],
  );

  const table = useReactTable({
    data: payload?.rows ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const totalPages = payload ? Math.max(1, Math.ceil(payload.total / pageSize)) : 1;

  return (
    <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="glass-card h-fit rounded-[2rem] p-5">
        <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
          {entity.toUpperCase()} filters
        </p>
        <h2 className="mt-2 text-2xl font-semibold">{title}</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">{description}</p>

        <div className="mt-6 space-y-4">
          <Field label="Search">
            <input
              className="w-full rounded-2xl border border-[var(--line)] bg-white/80 px-4 py-3 outline-none focus:border-[var(--accent)]"
              placeholder="Search firms, strategies, contacts"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </Field>

          <SelectField
            label="Region"
            value={filters.region}
            options={payload?.filters.regions ?? []}
            onChange={(value) => updateFilter("region", value)}
          />
          <SelectField
            label="Country"
            value={filters.country}
            options={payload?.filters.countries ?? []}
            onChange={(value) => updateFilter("country", value)}
          />
          <SelectField
            label="Firm type"
            value={filters.firmType}
            options={payload?.filters.firmTypes ?? []}
            onChange={(value) => updateFilter("firmType", value)}
          />
          <SelectField
            label="Asset class"
            value={filters.assetClass}
            options={payload?.filters.assetClasses ?? []}
            onChange={(value) => updateFilter("assetClass", value)}
          />
          <SelectField
            label="Strategy"
            value={filters.strategy}
            options={payload?.filters.strategies ?? []}
            onChange={(value) => updateFilter("strategy", value)}
          />

          <RangeField
            label="Year established"
            minValue={filters.minYear}
            maxValue={filters.maxYear}
            minPlaceholder={String(payload?.ranges.year.min ?? "Min")}
            maxPlaceholder={String(payload?.ranges.year.max ?? "Max")}
            onMinChange={(value) => updateFilter("minYear", value)}
            onMaxChange={(value) => updateFilter("maxYear", value)}
          />
          <RangeField
            label={valueColumnLabel[entity]}
            minValue={filters.minValue}
            maxValue={filters.maxValue}
            minPlaceholder={String(payload?.ranges.value.min ?? "Min")}
            maxPlaceholder={String(payload?.ranges.value.max ?? "Max")}
            onMinChange={(value) => updateFilter("minValue", value)}
            onMaxChange={(value) => updateFilter("maxValue", value)}
          />
        </div>

        <button
          className="mt-6 w-full rounded-full bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90"
          onClick={() => {
            setFilters({
              region: "",
              country: "",
              firmType: "",
              assetClass: "",
              strategy: "",
              minYear: "",
              maxYear: "",
              minValue: "",
              maxValue: "",
            });
            setSearch("");
            setPage(1);
          }}
          type="button"
        >
          Reset filters
        </button>
      </aside>

      <section className="space-y-6">
        <div className="glass-card rounded-[2rem] p-5 md:p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
                Explorer results
              </p>
              <h2 className="mt-2 text-2xl font-semibold">
                {payload ? payload.total.toLocaleString() : "..."} firms
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {(payload?.highlights ?? []).map((item) => (
                <span key={item} className="pill">
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-5 overflow-hidden rounded-[1.5rem] border border-[var(--line)] bg-white/80">
            <table className="min-w-full text-sm">
              <thead className="border-b border-[var(--line)] bg-white/70 text-left">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const sortKey = String(header.column.id);
                      return (
                        <th
                          key={header.id}
                          className="px-4 py-3 font-medium text-[var(--muted)]"
                        >
                          <button
                            className="inline-flex items-center gap-2"
                            onClick={() => {
                              if (!sortKey) return;
                              if (sortBy === sortKey) {
                                setSortDirection((current) =>
                                  current === "desc" ? "asc" : "desc",
                                );
                              } else {
                                setSortBy(sortKey);
                                setSortDirection("desc");
                              }
                            }}
                            type="button"
                          >
                            <span>
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext(),
                              )}
                            </span>
                            {sortBy === sortKey ? (
                              <span>{sortDirection === "desc" ? "↓" : "↑"}</span>
                            ) : null}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-[var(--line)] last:border-b-0 hover:bg-[var(--accent-soft)]/40"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 align-top">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
                {payload && payload.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length}
                      className="px-4 py-10 text-center text-[var(--muted)]"
                    >
                      No firms matched the current filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <p className="text-sm text-[var(--muted)]">
              Page {page} of {totalPages}
            </p>
            <div className="flex gap-2">
              <button
                className="rounded-full border border-[var(--line)] bg-white px-4 py-2 text-sm disabled:opacity-45"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                type="button"
              >
                Previous
              </button>
              <button
                className="rounded-full border border-[var(--line)] bg-white px-4 py-2 text-sm disabled:opacity-45"
                disabled={page >= totalPages}
                onClick={() =>
                  setPage((current) => Math.min(totalPages, current + 1))
                }
                type="button"
              >
                Next
              </button>
            </div>
          </div>
        </div>

        <div className="glass-card rounded-[2rem] p-5 md:p-6">
          {selectedFirm ? (
            <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="space-y-6">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
                      Detail drawer
                    </p>
                    <span className="pill">
                      {selectedFirm.summary.firm_type || "Firm"}
                    </span>
                  </div>
                  <h3 className="mt-2 text-3xl font-semibold">
                    {selectedFirm.summary.firm_name}
                  </h3>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    {[selectedFirm.summary.city, selectedFirm.summary.country]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>

                <div className="data-card rounded-[1.5rem] p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs uppercase tracking-[0.25em] text-[var(--muted)]">
                        Fund overview
                      </p>
                      <h4 className="mt-2 text-xl font-semibold">
                        Core profile and contact details
                      </h4>
                    </div>
                    {selectedFirm.summary.website ? (
                      <Link
                        className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                        href={selectedFirm.summary.website}
                        target="_blank"
                      >
                        Open website
                      </Link>
                    ) : null}
                  </div>

                  {selectedFirm.summary.short_description ? (
                    <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
                      {selectedFirm.summary.short_description}
                    </p>
                  ) : null}

                  <div className="mt-5 grid gap-3 md:grid-cols-2">
                    <InfoItem
                      label="Address"
                      value={selectedFirm.summary.address}
                    />
                    <InfoItem
                      label="Email"
                      value={selectedFirm.summary.email}
                    />
                    <InfoItem label="Phone" value={selectedFirm.summary.tel} />
                    <InfoItem
                      label="Website"
                      value={selectedFirm.summary.website}
                      href={selectedFirm.summary.website ?? undefined}
                    />
                    {selectedFirm.summary.tpa ? (
                      <InfoItem label="TPA" value={selectedFirm.summary.tpa} />
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  <MetricCard
                    label="AUM"
                    value={withUsdMn(selectedFirm.summary.aum_usd_mn)}
                  />
                  <MetricCard
                    label="Year established"
                    value={selectedFirm.summary.year_established?.toString() ?? "--"}
                  />
                  <MetricCard
                    label="Total staff"
                    value={selectedFirm.summary.total_staff?.toLocaleString() ?? "--"}
                  />
                  <MetricCard
                    label="Investment staff"
                    value={
                      selectedFirm.summary.investment_team_staff?.toLocaleString() ??
                      "--"
                    }
                  />
                  {entity === "gp" ? (
                    <MetricCard
                      label="Funds raised (10Y)"
                      value={withUsdMn(
                        selectedFirm.summary.funds_raised_last_10y_usd_mn ?? null,
                      )}
                    />
                  ) : null}
                  {entity === "gp" ? (
                    <>
                      <MetricCard
                        label="Funds closed"
                        value={
                          selectedFirm.summary.funds_closed_count?.toLocaleString() ??
                          "--"
                        }
                      />
                      <MetricCard
                        label="Funds in market"
                        value={
                          selectedFirm.summary.funds_in_market_count?.toLocaleString() ??
                          "--"
                        }
                      />
                    </>
                  ) : (
                    <MetricCard
                      label="Funds"
                      value={selectedFirm.summary.funds_count?.toLocaleString() ?? "--"}
                    />
                  )}
                  {entity === "lp" ? (
                    <>
                      <MetricCard
                        label="Allocation to alternatives"
                        value={withUsdMn(
                          selectedFirm.summary.allocation_to_alternatives_usd_mn,
                        )}
                      />
                      <MetricCard
                        label="% allocation to alternatives"
                        value={
                          selectedFirm.summary.allocation_to_alternatives_pct !== null
                            ? `${selectedFirm.summary.allocation_to_alternatives_pct.toFixed(2)}%`
                            : "--"
                        }
                      />
                    </>
                  ) : null}
                </div>

                {entity === "lp" && selectedFirm.allocationBreakdown.length > 0 ? (
                  <div className="data-card rounded-[1.5rem] p-5">
                    <p className="text-xs uppercase tracking-[0.25em] text-[var(--muted)]">
                      Full allocation breakdown
                    </p>
                    <h4 className="mt-2 text-xl font-semibold">Allocations</h4>
                    <div className="mt-4 grid gap-3 md:grid-cols-3">
                      <Snapshot
                        label="Assets Under Management"
                        value={withUsdMn(selectedFirm.summary.aum_usd_mn)}
                      />
                      <Snapshot
                        label="Allocation to Alternatives"
                        value={withUsdMn(
                          selectedFirm.summary.allocation_to_alternatives_usd_mn,
                        )}
                      />
                      <Snapshot
                        label="Percentage Allocation to Alternatives"
                        value={
                          selectedFirm.summary.allocation_to_alternatives_pct !== null
                            ? `${selectedFirm.summary.allocation_to_alternatives_pct.toFixed(2)}%`
                            : "--"
                        }
                      />
                    </div>

                    <div className="mt-5 overflow-x-auto rounded-[1.25rem] border border-[var(--line)] bg-white/75">
                      <table className="min-w-full text-sm">
                        <thead className="border-b border-[var(--line)] text-left text-[var(--muted)]">
                          <tr>
                            <th className="px-4 py-3 font-medium">Asset class</th>
                            <th className="px-4 py-3 font-medium">Investing</th>
                            <th className="px-4 py-3 font-medium">
                              Current allocation (mn)
                            </th>
                            <th className="px-4 py-3 font-medium">
                              Current allocation (%)
                            </th>
                            <th className="px-4 py-3 font-medium">
                              Target allocation (mn)
                            </th>
                            <th className="px-4 py-3 font-medium">
                              Target allocation (%)
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedFirm.allocationBreakdown.map((row) => (
                            <tr
                              key={row.assetClass}
                              className="border-b border-[var(--line)] last:border-b-0"
                            >
                              <td className="px-4 py-3 font-medium">
                                {row.assetClass}
                              </td>
                              <td className="px-4 py-3">
                                {row.investing || "--"}
                              </td>
                              <td className="px-4 py-3">
                                {formatMetricValue(row.currentAllocationMn)}
                              </td>
                              <td className="px-4 py-3">
                                {formatPercentValue(row.currentAllocationPct)}
                              </td>
                              <td className="px-4 py-3">
                                {formatMetricValue(row.targetAllocationMn)}
                              </td>
                              <td className="px-4 py-3">
                                {formatPercentValue(row.targetAllocationPct)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}

                <div className="space-y-4">
                  <TextCluster
                    title="Asset classes"
                    items={parseJsonArray(selectedFirm.summary.asset_classes_json)}
                  />
                  <TextCluster
                    title={entity === "gp" ? "Strategies" : "Preferences"}
                    items={parseJsonArray(
                      entity === "gp"
                        ? selectedFirm.summary.strategy_tags_json
                        : selectedFirm.summary.strategy_preferences_json,
                    )}
                  />
                  <TextCluster
                    title="Geographies"
                    items={parseJsonArray(
                      entity === "gp"
                        ? selectedFirm.summary.geography_focus_json
                        : selectedFirm.summary.geographic_preferences_json,
                    )}
                  />
                </div>

                <button
                  className="rounded-full border border-[var(--line)] bg-white px-4 py-2 text-sm"
                  onClick={() => {
                    setSelectedFirmId(null);
                    setSelectedFirm(null);
                  }}
                  type="button"
                >
                  Close detail
                </button>
              </div>

              <div className="space-y-5">
                <div className="data-card rounded-[1.5rem] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-base font-semibold">Top contacts</h4>
                    <span className="pill">
                      {selectedFirm.contacts.length.toLocaleString()} records
                    </span>
                  </div>
                  {selectedFirm.contactsSummaryNote ? (
                    <p className="mt-3 text-xs text-[var(--muted)]">
                      {selectedFirm.contactsSummaryNote}
                    </p>
                  ) : null}
                  <div className="mt-4 space-y-3">
                    {selectedFirm.contacts.length > 0 ? (
                      selectedFirm.contacts.slice(0, 12).map((contact) => {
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
                        No contacts available for this firm.
                      </p>
                    )}
                  </div>
                </div>

                <div className="data-card rounded-[1.5rem] p-4">
                  <h4 className="text-base font-semibold">Signals</h4>
                  <ul className="mt-3 space-y-2 text-sm text-[var(--muted)]">
                    {selectedFirm.highlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-[1.5rem] border border-dashed border-[var(--line)] bg-white/45 px-6 py-14 text-center">
              <p className="text-sm uppercase tracking-[0.3em] text-[var(--muted)]">
                Detail drawer
              </p>
              <h3 className="mt-3 text-2xl font-semibold">
                Select a firm to inspect the full profile
              </h3>
              <p className="mt-2 text-sm text-[var(--muted)]">
                The drawer surfaces profile details, contact coverage, and LP
                allocation data where available.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );

  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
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
    <label className="block">
      <span className="mb-2 block text-sm font-medium">{label}</span>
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
        className="w-full rounded-2xl border border-[var(--line)] bg-white/80 px-4 py-3 outline-none focus:border-[var(--accent)]"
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

function RangeField({
  label,
  minValue,
  maxValue,
  minPlaceholder,
  maxPlaceholder,
  onMinChange,
  onMaxChange,
}: {
  label: string;
  minValue: string;
  maxValue: string;
  minPlaceholder: string;
  maxPlaceholder: string;
  onMinChange: (value: string) => void;
  onMaxChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <div className="grid grid-cols-2 gap-2">
        <input
          className="rounded-2xl border border-[var(--line)] bg-white/80 px-4 py-3 outline-none focus:border-[var(--accent)]"
          inputMode="numeric"
          placeholder={minPlaceholder}
          value={minValue}
          onChange={(event) => onMinChange(event.target.value)}
        />
        <input
          className="rounded-2xl border border-[var(--line)] bg-white/80 px-4 py-3 outline-none focus:border-[var(--accent)]"
          inputMode="numeric"
          placeholder={maxPlaceholder}
          value={maxValue}
          onChange={(event) => onMaxChange(event.target.value)}
        />
      </div>
    </Field>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="data-card rounded-[1.25rem] p-4">
      <p className="text-sm text-[var(--muted)]">{label}</p>
      <p className="mt-2 text-xl font-semibold">{value}</p>
    </div>
  );
}

function TextCluster({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div>
      <p className="text-sm font-medium">{title}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {items.slice(0, 18).map((item) => (
          <span key={item} className="pill">
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

function InfoItem({
  label,
  value,
  href,
}: {
  label: string;
  value: string | null;
  href?: string;
}) {
  if (!value) {
    return null;
  }

  return (
    <div className="rounded-[1.2rem] border border-[var(--line)] bg-white/70 px-4 py-3">
      <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
        {label}
      </p>
      <div className="mt-2 text-sm font-medium">
        {href ? (
          <Link href={href} target="_blank">
            {value}
          </Link>
        ) : (
          value
        )}
      </div>
    </div>
  );
}

function Snapshot({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.2rem] border border-[var(--line)] bg-white/70 px-4 py-3">
      <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
        {label}
      </p>
      <p className="mt-2 text-base font-semibold">{value}</p>
    </div>
  );
}

function withUsdMn(value: number | null | undefined) {
  return value !== null && value !== undefined
    ? `${formatCompactNumber(value)} USD mn`
    : "--";
}

function formatMetricValue(value: number | null) {
  return value !== null ? formatCompactNumber(value) : "--";
}

function formatPercentValue(value: number | null) {
  return value !== null ? `${value.toFixed(2)}%` : "--";
}
