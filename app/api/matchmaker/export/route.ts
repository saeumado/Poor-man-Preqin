import { getMatchmakerCsv } from "@/lib/server-data";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const gpFirmId = searchParams.get("gpFirmId");

  if (!gpFirmId) {
    return new Response("gpFirmId is required.", { status: 400 });
  }

  const limit = Number(searchParams.get("limit") ?? "100");
  const csv = await getMatchmakerCsv(gpFirmId, Number.isFinite(limit) ? limit : 100);

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="matchmaker-${gpFirmId}.csv"`,
    },
  });
}
