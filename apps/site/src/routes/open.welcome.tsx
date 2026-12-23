import { createFileRoute } from "@tanstack/react-router";

import { stackblitz } from "@/open";

// StackBlitz: the loader sends the welcome mail example there, and this tab goes with it. Only a
// browser can go there, so the server does not run it.
export const Route = createFileRoute("/open/welcome")({
  ssr: false,
  loader: ({ context }) => context.scope.run(stackblitz.open),
  component: Opening,
});

function Opening() {
  return (
    <main className="home">
      <p className="lede">Opening the welcome mail on StackBlitz…</p>
    </main>
  );
}
