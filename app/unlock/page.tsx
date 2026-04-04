import { isPasscodeConfigured } from "@/lib/passcode-auth";

type UnlockPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getSingleValue(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

export default async function UnlockPage({ searchParams }: UnlockPageProps) {
  const resolvedParams = (await searchParams) ?? {};
  const nextPath = getSingleValue(resolvedParams.next) ?? "/";
  const errorCode = getSingleValue(resolvedParams.error);

  let message: string | null = null;
  if (errorCode === "invalid") {
    message = "That passcode was not recognized. Please try again.";
  } else if (errorCode === "config") {
    message =
      "This site is locked, but SITE_PASSCODE is not configured on the server.";
  }

  const isConfigured = isPasscodeConfigured();

  return (
    <section className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center">
      <div className="glass-card w-full rounded-[2rem] px-6 py-7 md:px-8">
        <p className="text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
          Restricted Access
        </p>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight">
          Enter passcode
        </h2>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
          This dashboard is protected by a shared passcode. Enter it once to
          unlock the site in this browser for 7 days.
        </p>

        {message ? (
          <div className="mt-5 rounded-[1.2rem] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {message}
          </div>
        ) : null}

        <form action="/api/unlock" method="post" className="mt-6 space-y-4">
          <input type="hidden" name="next" value={nextPath} />
          <label className="block">
            <span className="mb-2 block text-sm font-medium">Passcode</span>
            <input
              name="passcode"
              type="password"
              autoComplete="current-password"
              placeholder="Enter shared passcode"
              className="w-full rounded-[1.2rem] border border-[var(--line)] bg-white/85 px-4 py-3 text-base outline-none focus:border-[var(--accent)]"
              required
            />
          </label>
          <button
            type="submit"
            className="w-full rounded-full bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90"
          >
            Unlock dashboard
          </button>
        </form>

        {!isConfigured ? (
          <p className="mt-3 text-xs text-[var(--muted)]">
            Entering a passcode will not unlock the site until
            <code className="mx-1 rounded bg-white/70 px-1.5 py-0.5">
              SITE_PASSCODE
            </code>
            is configured on the server.
          </p>
        ) : null}
      </div>
    </section>
  );
}
