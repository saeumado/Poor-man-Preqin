import fs from "node:fs/promises";
import path from "node:path";

const runtimeDir = path.join(process.cwd(), "data", "processed", "runtime");

export type RuntimeRow = Record<string, unknown>;

export type RuntimeOverviewSnapshot = {
  summary: {
    gp_firms: number;
    lp_firms: number;
    gp_contacts: number;
    lp_contacts: number;
    gp_dry_powder: number;
    lp_aum: number;
  };
  countryRows: Array<{
    country: string;
    gpFirmCount: number;
    lpFirmCount: number;
    gpDryPowderUsdMn: number;
    lpAumUsdMn: number;
    totalFirmCount: number;
  }>;
};

type RuntimeSnapshot = {
  overview: RuntimeOverviewSnapshot;
  gpFirms: RuntimeRow[];
  lpFirms: RuntimeRow[];
  gpContacts: RuntimeRow[];
  lpContacts: RuntimeRow[];
};

let snapshotPromise: Promise<RuntimeSnapshot> | null = null;

export function getRuntimeSnapshot() {
  snapshotPromise ??= loadRuntimeSnapshot();
  return snapshotPromise;
}

async function loadRuntimeSnapshot(): Promise<RuntimeSnapshot> {
  const [overview, gpFirms, lpFirms, gpContacts, lpContacts] = await Promise.all([
    readJson<RuntimeOverviewSnapshot>("overview.json"),
    readJson<RuntimeRow[]>("gp-firms.json"),
    readJson<RuntimeRow[]>("lp-firms.json"),
    readJson<RuntimeRow[]>("gp-contacts.json"),
    readJson<RuntimeRow[]>("lp-contacts.json"),
  ]);

  return {
    overview,
    gpFirms,
    lpFirms,
    gpContacts,
    lpContacts,
  };
}

async function readJson<T>(fileName: string): Promise<T> {
  const filePath = path.join(runtimeDir, fileName);
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8")) as T;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown snapshot read error.";
    throw new Error(
      `Runtime data snapshot ${fileName} could not be loaded. Run npm run data:build. ${message}`,
    );
  }
}
