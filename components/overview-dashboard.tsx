"use client";

import { formatCompactNumber } from "@/lib/utils";
import type { OverviewData } from "@/lib/types";

export function OverviewDashboard({ data }: { data: OverviewData }) {
  const topCountry = data.countryRows[0];

  return (
    <div className="space-y-6">
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.kpis.map((item) => (
          <div key={item.label} className="glass-card rounded-[1.75rem] p-5">
            <p className="text-sm text-[var(--muted)]">{item.label}</p>
            <div className="mt-4 flex items-end justify-between gap-3">
              <h2 className="text-3xl font-semibold tracking-tight">
                {item.formattedValue}
              </h2>
              <span className="pill">{item.helper}</span>
            </div>
          </div>
        ))}
      </section>

      <section className="glass-card rounded-[2rem] p-5 md:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
              Country intelligence
            </p>
            <h2 className="mt-2 text-3xl font-semibold">
              Compare GP and LP activity by country
            </h2>
            <p className="mt-3 max-w-3xl text-sm text-[var(--muted)]">
              The overview now focuses on where firms are actually concentrated.
              Each country row compares manager presence, allocator presence,
              dry powder, and AUM side by side.
            </p>
          </div>
          {topCountry ? (
            <div className="data-card rounded-[1.5rem] px-5 py-4 lg:min-w-80">
              <p className="text-xs uppercase tracking-[0.25em] text-[var(--muted)]">
                Most active country
              </p>
              <h3 className="mt-2 text-2xl font-semibold">{topCountry.country}</h3>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <Snapshot label="GP firms" value={topCountry.gpFirmCount.toLocaleString()} />
                <Snapshot label="LP firms" value={topCountry.lpFirmCount.toLocaleString()} />
                <Snapshot
                  label="GP dry powder"
                  value={formatCompactNumber(topCountry.gpDryPowderUsdMn)}
                />
                <Snapshot
                  label="LP AUM"
                  value={formatCompactNumber(topCountry.lpAumUsdMn)}
                />
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-6 space-y-4">
          {data.countryRows.map((row, index) => (
            <div
              key={row.country}
              className="data-card rounded-[1.5rem] px-4 py-4 md:px-5"
            >
              <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-center">
                <div>
                  <p className="text-xs uppercase tracking-[0.25em] text-[var(--muted)]">
                    Rank {index + 1}
                  </p>
                  <h3 className="mt-2 text-xl font-semibold">{row.country}</h3>
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    {row.totalFirmCount.toLocaleString()} combined GP and LP firms
                  </p>
                </div>

                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <CountryMetric
                    label="GP firms"
                    value={row.gpFirmCount.toLocaleString()}
                    tone="teal"
                  />
                  <CountryMetric
                    label="LP firms"
                    value={row.lpFirmCount.toLocaleString()}
                    tone="amber"
                  />
                  <CountryMetric
                    label="GP dry powder"
                    value={`${formatCompactNumber(row.gpDryPowderUsdMn)} USD mn`}
                    tone="teal"
                  />
                  <CountryMetric
                    label="LP AUM"
                    value={`${formatCompactNumber(row.lpAumUsdMn)} USD mn`}
                    tone="amber"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Snapshot({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-1 text-base font-semibold">{value}</p>
    </div>
  );
}

function CountryMetric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "teal" | "amber";
}) {
  const toneClasses =
    tone === "teal"
      ? "border-emerald-200/70 bg-emerald-50/70 text-emerald-950"
      : "border-amber-200/70 bg-amber-50/70 text-amber-950";

  return (
    <div className={`rounded-[1.2rem] border px-4 py-3 ${toneClasses}`}>
      <p className="text-xs uppercase tracking-[0.2em] opacity-70">{label}</p>
      <p className="mt-2 text-lg font-semibold">{value}</p>
    </div>
  );
}
