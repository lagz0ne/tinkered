import { createLazyFileRoute } from "@tanstack/react-router";

import { PlayPage } from "@/play/page";

export const Route = createLazyFileRoute("/play")({ component: PlayPage });
