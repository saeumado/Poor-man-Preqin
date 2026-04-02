import { NextRequest, NextResponse } from "next/server";

import { getExplorerData } from "@/lib/server-data";
import type { ExplorerEntity, SortDirection } from "@/lib/types";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const entity = (searchParams.get("entity") ?? "gp") as ExplorerEntity;
  const data = await getExplorerData(entity, {
    search: searchParams.get("search") ?? "",
    region: searchParams.get("region") ?? "",
    country: searchParams.get("country") ?? "",
    firmType: searchParams.get("firmType") ?? "",
    assetClass: searchParams.get("assetClass") ?? "",
    strategy: searchParams.get("strategy") ?? "",
    minYear: searchParams.get("minYear")
      ? Number(searchParams.get("minYear"))
      : null,
    maxYear: searchParams.get("maxYear")
      ? Number(searchParams.get("maxYear"))
      : null,
    minValue: searchParams.get("minValue")
      ? Number(searchParams.get("minValue"))
      : null,
    maxValue: searchParams.get("maxValue")
      ? Number(searchParams.get("maxValue"))
      : null,
    page: searchParams.get("page") ? Number(searchParams.get("page")) : 1,
    pageSize: searchParams.get("pageSize")
      ? Number(searchParams.get("pageSize"))
      : 25,
    sortBy: searchParams.get("sortBy") ?? undefined,
    sortDirection: (searchParams.get("sortDirection") ??
      "desc") as SortDirection,
  });

  return NextResponse.json(data);
}
