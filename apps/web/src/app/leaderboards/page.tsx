import { LeaderboardView } from "@/components/LeaderboardView";
import { StationScene } from "@/components/StationScene";

export default function LeaderboardsPage(): JSX.Element {
  return (
    <StationScene stationBanner="Platform 5 • Railway Zones & Campus Boards">
      <LeaderboardView />
    </StationScene>
  );
}
