import type { Metadata } from "next";
import Link from "next/link";

import "./globals.css";

export const metadata: Metadata = {
  title: "Preqin GP / LP Dashboard",
  description: "Local analytics dashboard for GP and LP Preqin exports.",
};

const navItems = [
  { href: "/", label: "Overview" },
  { href: "/gp", label: "GP Explorer" },
  { href: "/lp", label: "LP Explorer" },
  { href: "/matchmaker", label: "Matchmaker" },
];

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <div className="app-shell bg-grid">
          <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-6 md:px-6">
            <header className="glass-card mb-6 rounded-[2rem] px-5 py-4 md:px-7">
              <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div>
                  <p className="mb-2 text-xs uppercase tracking-[0.35em] text-[var(--muted)]">
                    Preqin Intelligence
                  </p>
                  <h1 className="section-title text-3xl font-semibold tracking-tight md:text-4xl">
                    GP and LP origination dashboard
                  </h1>
                  <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
                    Cleaned from local Excel exports into explorer views, market
                    snapshots, and contact-level drill-down.
                  </p>
                </div>
                <nav className="flex flex-wrap gap-2">
                  {navItems.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="rounded-full border border-[var(--line)] bg-white/70 px-4 py-2 text-sm font-medium transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {item.label}
                    </Link>
                  ))}
                </nav>
              </div>
            </header>
            <main className="flex-1">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
