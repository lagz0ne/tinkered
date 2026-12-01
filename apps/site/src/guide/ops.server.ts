import { operation, resource } from "@tinkered/core";
import { z } from "zod/mini";

import { guideApi } from "./contract";
import type { Entry, Part } from "./contract";
import { readme, sources } from "./pages.server";

// The server's work for the guide. The book is read once per scope: each page's title is its
// `# ` line, its summary its first paragraph, its HTML from Bun's markdown. People read the
// HTML over rpc; agents read the markdown over plain GET (llmstxt.org).

type Page = Entry & { text: string; html: string };

export const book = resource({
  label: "guide.book",
  factory: (): readonly Page[] =>
    sources.map(({ slug, text }) => {
      const [head = "", ...rest] = text.split("\n\n");
      return {
        slug,
        title: head.replace(/^# /, "").trim(),
        summary: (rest[0] ?? "").replaceAll("\n", " ").replaceAll("`", "").trim(),
        text,
        html: Bun.markdown.html(text),
      };
    }),
});

/** The README parts the home shows, by their `## ` heading. */
const homeParts = ["Capsule patterns", "tinker CLI", "Performance"];

/** The README's links are relative to the repo root; on the site they point at GitHub. */
const repoLink = /\]\((?!https?:|#|\/)([^)\s]+)\)/g;

/** The home's parts, read once per scope: each `## ` part of the README the home names, in the
 * README's order, as HTML from Bun's markdown. One source: the site cannot drift from the README. */
export const home = resource({
  label: "guide.home",
  factory: (): readonly Part[] =>
    readme
      .split("\n## ")
      .slice(1)
      .map((part) => {
        const [title = "", ...body] = part.split("\n");
        return { title, body: body.join("\n") };
      })
      .filter(({ title }) => homeParts.includes(title))
      .map(({ title, body }) => ({
        title,
        html: Bun.markdown.html(
          body.replaceAll(repoLink, "](https://github.com/lagz0ne/tinkered/blob/main/$1)"),
        ),
      })),
});

export const readHome = operation({
  label: "guide.home.do",
  input: guideApi["guide.home"].input,
  depends: { home },
  run: ({ home }) => [...home],
});

export const listPages = operation({
  label: "guide.list.do",
  input: guideApi["guide.list"].input,
  depends: { book },
  run: ({ book }) => book.map(({ slug, title, summary }) => ({ slug, title, summary })),
});

export const readPage = operation({
  label: "guide.page.do",
  input: guideApi["guide.page"].input,
  depends: { book },
  run: ({ book }, { input }) => {
    const at = book.findIndex((page) => page.slug === input.slug);

    const page = book[at];
    if (!page) return { kind: "gone" as const };
    const [prev, next] = [book[at - 1], book[at + 1]].map((near) =>
      near ? { slug: near.slug, title: near.title, summary: near.summary } : null,
    );
    const { slug, title, html } = page;
    return { kind: "found" as const, slug, title, html, prev: prev ?? null, next: next ?? null };
  },
});

/** `GET /llms.txt`: the index an agent reads first (llmstxt.org). */
export const llmsIndex = operation({
  label: "guide.llms",
  depends: { book },
  run: ({ book }) =>
    new Response(
      [
        "# Tinker",
        "",
        "> A TypeScript library for apps: operations, data, resources and capsules,",
        "> with rpc and remote data between a server scope and a client scope.",
        "",
        "## Guide",
        "",
        ...book.map((page) => `- [${page.title}](/llms/${page.slug}.md): ${page.summary}`),
        "",
        "## Optional",
        "",
        "- [Every page](/llms-full.txt): the whole guide in one file",
        "",
      ].join("\n"),
      { headers: { "content-type": "text/plain; charset=utf-8" } },
    ),
});

/** `GET /llms-full.txt`: every page, in reading order. */
export const llmsFull = operation({
  label: "guide.llms.full",
  depends: { book },
  run: ({ book }) =>
    new Response(book.map((page) => page.text).join("\n\n"), {
      headers: { "content-type": "text/plain; charset=utf-8" },
    }),
});

/** `GET /llms/{slug}.md`: one page as written. */
export const pageText = operation({
  label: "guide.markdown",
  input: z.object({ slug: z.string() }),
  depends: { book },
  run: ({ book }, { input }) => {
    const page = book.find((p) => p.slug === input.slug);
    if (!page) return new Response("Not found\n", { status: 404 });
    return new Response(page.text, { headers: { "content-type": "text/markdown; charset=utf-8" } });
  },
});

/** The server's side of `guide.api`, by address: `guide.api({ implement: guideOps })`. */
export const guideOps = {
  "guide.list": listPages,
  "guide.home": readHome,
  "guide.page": readPage,
} as const;

/** The guide's plain GET rows, for the cmd's route table. */
export const guideRoutes = {
  "GET /llms.txt": llmsIndex,
  "GET /llms-full.txt": llmsFull,
  "GET /llms/{slug}.md": pageText,
} as const;

/** The Bun paths those rows need: `serve({ paths })`. */
export const guidePaths = ["/llms.txt", "/llms-full.txt", "/llms/*"];
