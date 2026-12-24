import { createFileRoute } from "@tanstack/react-router";

import { BenchFrame } from "@/bench/frame";

export const Route = createFileRoute("/bench")({ component: BenchFrame });
