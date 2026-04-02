import { NextResponse } from "next/server";

import { getMatchmakerData, getMatchmakerGpOptions } from "@/lib/server-data";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") ?? "matches";

  if (mode === "options") {
    const payload = await getMatchmakerGpOptions({
      search: searchParams.get("search") ?? "",
      region: searchParams.get("region") ?? "",
      country: searchParams.get("country") ?? "",
      strategy: searchParams.get("strategy") ?? "",
      minAum: toNumberOrNull(searchParams.get("minAum")),
      maxAum: toNumberOrNull(searchParams.get("maxAum")),
    });
    return NextResponse.json(payload);
  }

  const gpFirmId = searchParams.get("gpFirmId");
  if (!gpFirmId) {
    return NextResponse.json(
      { error: "gpFirmId is required." },
      { status: 400 },
    );
  }

  const limit = Number(searchParams.get("limit") ?? "50");
  const payload = await getMatchmakerData(gpFirmId, Number.isFinite(limit) ? limit : 50);
  return NextResponse.json(payload);
}

function toNumberOrNull(value: string | null) {
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
