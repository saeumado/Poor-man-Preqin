import { NextRequest, NextResponse } from "next/server";

import { getFirmDetail } from "@/lib/server-data";
import type { ExplorerEntity } from "@/lib/types";

export async function GET(
  _request: NextRequest,
  context: {
    params: Promise<{
      entity: string;
      firmId: string;
    }>;
  },
) {
  const params = await context.params;
  const entity = (params.entity === "lp" ? "lp" : "gp") as ExplorerEntity;
  const data = await getFirmDetail(entity, params.firmId);
  return NextResponse.json(data);
}
