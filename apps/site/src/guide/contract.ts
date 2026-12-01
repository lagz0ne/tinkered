import { rpc } from "@tinkered/core";
import { z } from "zod/mini";

// The guide's contract: both sides import it. The server holds the pages; a page asks for the
// list and for one page. The same pages go to agents as markdown (`/llms.txt`, `/llms/*.md`).
// The home asks for its parts: three parts of the repo's README, as HTML.

const entry = z.object({ slug: z.string(), title: z.string(), summary: z.string() });

export type Entry = z.infer<typeof entry>;

const part = z.object({ title: z.string(), html: z.string() });

export type Part = z.infer<typeof part>;

export const guideApi = rpc({
  "guide.list": { input: z.null(), output: z.array(entry) },
  "guide.home": { input: z.null(), output: z.array(part) },
  "guide.page": {
    input: z.object({ slug: z.string().check(z.regex(/^[a-z][a-z-]{0,40}$/)) }),
    output: z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("found"),
        slug: z.string(),
        title: z.string(),
        html: z.string(),
        prev: z.nullable(entry),
        next: z.nullable(entry),
      }),
      z.object({ kind: z.literal("gone") }),
    ]),
  },
});
