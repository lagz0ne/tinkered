import { createRootRouteWithContext } from "@tanstack/react-router";
import type { Scope } from "@tinkered/core";

import { Shell } from "@/shell";

export const Route = createRootRouteWithContext<{ scope: Scope.Starting }>()({ component: Shell });
