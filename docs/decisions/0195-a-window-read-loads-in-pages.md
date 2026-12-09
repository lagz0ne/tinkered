# 0195 A window read loads in pages

Date: 2026-12-09. Status: accepted (Duke,
2026-12-09 03:31 UTC, option A: as written).
Issue: #116.
Adds to: ADR 0139 decision 2 ("Load more"
waited for a real case; this is the case).
Later ADRs, not this one: a state token per
read, and a `changes` hook on the store.

## What the user said

Duke, 2026-12-09: "go 116", for a draft of the
paged read only. Then, on the draft:
"#116 paged read: A".

Duke, on #116, 2026-12-07:

- "Some first-class shape for 'one part, read
  in pages'."
- "`load` gets `{ ...part, order, size, after }`
  and returns `{ rows, next, more, total? }`."
- "`next` is opaque, minted by the store; Core
  passes it back as `after`."
- "`more` is `yes | no | fetching`: the store
  may be filling itself from elsewhere."
- "`total` is `{ value, relation: "eq" | "gte" }`,
  as in Elasticsearch."
- "Without it (or on `cannot`), Core falls back
  to today's reload, page by page by cursor."

## Context

- A mail client lists a box of 35,000 mails:
  `where({ box }, { order: "-date", limit: 200 })`
  (`src/mail/inbox.tsx:351` of the mail app).
- Each window is its own read (ADR 0139 2). So
  the only way to show more is a new read with
  a bigger `limit`.
- That read sends every row again, and it
  starts `pending` with no rows.
- The request side works today: the window
  reaches `load` as it is. The answer has no
  place for a cursor, an end, or a count.

## Precedent

- **JMAP Core, `/query` (RFC 8620).** One query
  for any record type, with a position, a
  limit and a total. The model Duke picked.
- **Elasticsearch.** `search_after` cuts by
  value, so new rows on top do not move the
  pages below. `hits.total` has a `relation`.
- **Relay, Stripe, Google AIP-158.** The server
  gives a cursor the client cannot read, and
  says whether there is more.
- **TanStack Query `useInfiniteQuery`.** One
  list over the loaded pages, `fetchNextPage`,
  `hasNextPage`, `isFetchingNextPage`. On
  `invalidateQueries` it loads the pages again
  in order, each with the cursor of the fresh
  page before it.

Ours is simpler: forward only, no `maxPages`,
no page list for the app to flatten.

## Decision

1. **A load can answer a page.** A keyed key's
   `load` answers a list, as today, or a page.

   ```ts
   return {
     rows,
     next: [last.date, last.id],
     more: "yes",
     total: { value: 35015, relation: "eq" },
   };
   ```

   - `rows`: the members, in the store's order.
   - `next`: the cursor of the page after this
     one, or `null`. The store makes it. Core
     does not read it.
   - `more`: `"yes"`, `"no"` or `"fetching"`.
     `"fetching"`: the store has no more rows
     yet and is getting them. It calls
     `invalidate` when they are in.
   - `total`, when the store has it: a count,
     and `"eq"` (exact) or `"gte"` (at least).

2. **No new read.** The read stays
   `where(part, window)`. A window whose answer
   is a page is a paged read. Core still does
   not read the window (ADR 0139 2).

   ```ts
   const read = board.messages.where(
     { box },
     { order: "-date", size: 200 },
   );
   ```

   `order` and `size` are the store's fields.
   The skill names them, so apps agree.

3. **`after` is Core's one field.** For a later
   page, Core gives `load` the part, the
   window, and `after`: the `next` of the page
   before. A window must not use that name.

   ```ts
   // load's input for the second page
   { box, order: "-date", size: 200, after }
   ```

   The server keeps no cursor and no page
   (ADR 0137 1). One ask is one `load`.

4. **One list.** The read's value is the rows
   of its loaded pages, in order. A member that
   comes twice keeps its first place. The
   members go in the one cell, as any window's.

5. **`board.more` loads the next page.** An
   operation, as `invalidate` is. Its input is
   the read.

   ```ts
   await run(board.more, { input: read });
   ```

   - It asks with the last page's `next`.
   - The rows stay while it runs.
   - It does nothing when `next` is `null`,
     when a `more` of that read runs, or when
     no one holds the read.

6. **The status says what the footer needs.**
   `board.status(read)` of a paged read adds
   `page` when it is `ready`.

   ```ts
   {
     status: "ready",
     page: {
       more: "yes",
       total: { value: 35015, relation: "eq" },
       loading: false,
     },
   }
   ```

   - `more` and `total`: from the newest answer
     of the last page.
   - `loading`: a `more` runs.
   - `fault`: the fault of the last `more`, until
     the next `more` or the next reload. The
     part stays `ready`, and the rows stay.

7. **A trigger loads the loaded pages again,
   in order.** A trigger is `invalidate`, a
   signal in the part, or `refetchInterval`.
   - Core asks for the first page with no
     `after`. It asks for each next page with
     the `next` of the fresh page before it.
   - It stops at the number of pages loaded,
     or at a `next` of `null`.
   - The list changes once, when the last
     answer is in. Until then the old rows
     stay.
   - A new trigger starts the reload over. The
     last ask wins (ADR 0137 3).
   - A `more` waits for a reload that runs.

8. **After the last reader leaves**, the pages
   go, as any window's rows do. A new reader
   starts at the first page, `pending`.

## Code

The mail list, with the footer:

```tsx
const win = { order: "-date", size: 200 };
const read = mailBoard.messages.where({ box }, win);
const list = useData(read);
const state = useData(mailBoard.status(read));
const { run } = useRun(mailBoard.more);
const page = state?.page;

return (
  <List
    rows={list}
    count={page?.total?.value}
    onEnd={() => run({ input: read })}
    footer={page?.loading ? "Loading" : page?.more}
  />
);
```

The store:

```ts
const loadMessages = operation({
  input: z.object({
    box: z.string(),
    order: z.literal("-date"),
    size: z.number(),
    after: z.optional(cursor),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const rows = db.page(input);
    const last = rows.at(-1);
    return {
      rows,
      next: last ? [last.date, last.id] : null,
      more: rows.length < input.size ? "no" : "yes",
    };
  },
});
```

## Where this differs from the comments on #116

- **`order`, `size` and `total: true` in the
  request are not Core's.** Core reads only
  the answer, and adds only `after`. So ADR
  0139 2 stands: the store sorts and cuts.
- **The reload is in order, not each page with
  its old cursor.** The first comment bounds
  the head page by value (`until`) once a later
  page is loaded. An insert in the middle needs
  the same bound on every page but the last.
  So the store would cut by two bounds. The
  reload in order needs only `after`, and has
  no row twice and no gap between its pages.
- **The status is `page.more`, `page.loading`
  and `page.fault`.** `more: "no"` is the end;
  there is no `loadingMore` or `end` name.

## Options considered

- **A new read, `pages(part, window)`.**
  TanStack has a second hook for it. Not
  chosen: the value is still a list of members,
  and the answer already says it is a page.
- **Core builds the cursor from the order
  fields.** Not chosen: Core would read the
  order. A cursor only the store reads lets it
  cut by value, by position or by id.
- **Reload each page with its old cursor, side
  by side.** Not chosen, as said above. It is
  faster for many pages. The `changes` ADR
  replaces the reload for a store that can
  tell what changed.
- **One ask for the whole loaded range.** Not
  chosen: Core would change `size`.
- **Back to the first page on a trigger.** Not
  chosen: the list would jump to the top.

## Cost

- **Size, not measured.** The rpc entry has
  416 B of room (35097 of 35513 B). The no-rpc
  entry has 489 B (24195 of 24684 B). The
  first ticket measures both. A need for more
  room stops the card as Blocked, with the
  exact size.
- **A trigger costs one ask per loaded page**,
  one after another. Ten pages of 200 rows send
  2,000 rows. Today's window of 2,000 sends the
  same rows in one ask.
- **A signal that names one member still loads
  every page again**, as for any window (ADR
  0139 2). The `changes` ADR is the way out.
- **A given part (ADR 0184) has no cursor.**
  Its `page` shows after its first answer.

## Not in this decision

- A state token per read, and a `changes` hook
  that turns a reload into a diff.
- Paging backward, and dropping old pages
  (`maxPages`).
- Keeping the rows when the window changes
  (`keepPreviousData`).
- A React hook for it. The page uses `useData`
  and `useRun`.

## Terms

- **page (of a window)** — One answer of a
  paged read: its rows, and what comes after.
- **cursor** — The value a store gives with a
  page so that the next ask starts after it.
  Core does not read it.

## Tickets

1. **core/paged-read** — the wire, the list,
   `board.more`, the status, the reload; one
   test per decision 1 to 8, red without its
   code; both sizes on the card.
2. **skills/paged-read** — `core/data` and
   `core/performance` name `order`, `size`,
   `after` and the page; the glossary rows;
   the changelog.
3. **The mail app** moves its box list, outside
   this repo.
