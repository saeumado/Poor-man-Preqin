import { OverviewDashboard } from "@/components/overview-dashboard";
import { getOverviewData } from "@/lib/server-data";

export default async function HomePage() {
  const overview = await getOverviewData();

  return <OverviewDashboard data={overview} />;
}
