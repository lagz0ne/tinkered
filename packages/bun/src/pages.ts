/** Hashed files never change; the rest is read fresh, so a deploy reaches the next load. */
const immutable = { "cache-control": "public, max-age=31536000, immutable" };
const fresh = { "cache-control": "no-cache" };

/**
 * Each file of a page as a static route for `serve({ pages })`, and `index.html` for every other
 * path (a deep link). `files` maps a URL path to its file on disk, or inside a binary.
 */
export function pagesOf(files: Readonly<Record<string, string>>): Record<string, Response> {
  const pages = Object.entries(files).map(([path, file]) => {
    const headers = path.startsWith("/assets/") ? immutable : fresh;
    return [path, new Response(Bun.file(file), { headers })] as const;
  });
  const index = files["/index.html"];
  const rest: Record<string, Response> = index
    ? { "/*": new Response(Bun.file(index), { headers: fresh }) }
    : {};
  return { ...Object.fromEntries(pages), ...rest };
}

/**
 * The page's files that `tinker build` put in the binary (ADR 0220): give them to
 * `serve({ pages })`. Empty in dev and in tests, where Vite serves the page.
 */
export const pages: Readonly<Record<string, Response>> = pagesOf({});
