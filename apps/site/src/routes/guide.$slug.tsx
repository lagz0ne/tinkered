import { createFileRoute, notFound } from "@tanstack/react-router";

import { guide } from "@/guide";
import { GuidePage } from "@/guide/guide";

export const Route = createFileRoute("/guide/$slug")({
  loader: async ({ context, params, abortController }) => {
    const found = await context.scope.run(guide.api["guide.page"], {
      input: { slug: params.slug },
      signal: abortController.signal,
    });
    if (found.kind === "gone") throw notFound();
    return found;
  },
  component: Page,
});

function Page() {
  return <GuidePage page={Route.useLoaderData()} />;
}
