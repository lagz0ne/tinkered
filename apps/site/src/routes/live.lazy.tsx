import { createLazyFileRoute } from "@tanstack/react-router";

import { LivePage } from "@/sea/page";

export const Route = createLazyFileRoute("/live")({ component: Live });

function Live() {
  const { room = "lobby" } = Route.useSearch();
  return <LivePage room={room} />;
}
