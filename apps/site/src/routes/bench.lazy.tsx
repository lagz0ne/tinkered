import { createLazyFileRoute } from "@tanstack/react-router";

import { BenchPage } from "@/bench/page";

export const Route = createLazyFileRoute("/bench")({ component: BenchPage });
