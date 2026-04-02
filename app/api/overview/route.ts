import { NextResponse } from "next/server";

import { getOverviewData } from "@/lib/server-data";

export async function GET() {
  const data = await getOverviewData();
  return NextResponse.json(data);
}
