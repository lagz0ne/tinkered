import { createFileRoute } from "@tanstack/react-router";

import { guide } from "@/guide";
import { GuideHome } from "@/guide/guide";

// The guide: each route loads its page by rpc, so a view only draws. The home asks for the page
// list and the README's parts at once.
export const Route = createFileRoute("/")({
  loader: async ({ context, abortController }) => {
    const { signal } = abortController;
    const [pages, parts] = await Promise.all([
      context.scope.run(guide.api["guide.list"], { input: null, signal }),
      context.scope.run(guide.api["guide.home"], { input: null, signal }),
    ]);
    return { pages, parts };
  },
  component: Home,
});

function Home() {
  return <GuideHome {...Route.useLoaderData()} />;
}
