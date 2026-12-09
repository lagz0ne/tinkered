# 0184 A reading root starts with given values

Date: 2026-12-01. Status: accepted (lagz0ne,
2026-12-01, "build #106 now; no facade").
Issue: #106.

## What the user said

- The first data of a page goes in its HTML.
- The socket only brings the changes.
- The app reads the JSON from the HTML. It
  gives it at install:
  `board({ read, initial })`.
- remoteData seeds its own cells, keyed parts
  too. No facade over the board.

## Context

A client cell of `remoteData` is a read view
(ADR 0123). Only an answer from the server
fills it. A keyed part is `pending` until its
first answer (ADR 0139).

On a new tab, the socket opens at the first
call. In easel's traces that took 0.9 to 2.5 s.
So the page drew nothing for that long, while
the server had the data when it sent the HTML.

## Precedent

- **TanStack Query `hydrate`.** The server
  writes a snapshot of the cache in the HTML.
  The client starts its cache from it. A query
  then fetches again by its own rules.
- **TanStack Router SSR.** The same, for the
  data of each loader.
- **Next.js `__NEXT_DATA__`, Remix
  `__remixContext`.** The same idea: escaped
  JSON in a script tag.

Ours is simpler: no version, no dehydrate
helper. The app makes the snapshot.

## Decision

1. A reading root takes `initial`, by key.
   A serving root does not.
2. A plain key takes its value. The start sets
   it, and does not wait for that key's first
   push. Its stream opens as before. Its first
   push then sets the server's value.
3. A keyed key takes a list of parts:
   `{ read, part, window?, members }`, the
   shape of an ask and its answer. The start
   puts each part in the cell, as an answer.
4. A given part is `ready` at its first reader,
   not `pending`. Its stream then opens and
   asks, as before (ADR 0137).
5. A given part is ready once. After its last
   reader leaves, the members go as before. A
   new reader waits for an answer.
6. A given value that fails the cell's parse is
   left out, with a warn log line. That key or
   part then works as with no value given.

## Code

```ts
board({
  read: ws.client,
  initial: {
    me: page.me,
    tasks: [
      {
        read: "where",
        part: { project: "p1" },
        members: page.tasks,
      },
    ],
  },
});
```

## Cost

- The rpc chunk grows a little. The no-rpc
  chunk does not change.
- The first push of each key sends the value
  again. A version that skips it can come later.
- The app must escape the JSON in the HTML, and
  send the page with `cache-control: no-store`.

## As built

Built 2026-12-08 (#106). What differs from the
decision text, or what it left open:

- A part's members are checked as one answer.
  One member that fails the parse leaves the
  whole part out, not just that member.
- The warn line is
  `remoteData initial value refused`, with the
  key as `address`. A part adds its `part`; a
  plain value adds the parse's `why`.
- Only a parse failure is left out. Any other
  error still fails the start.
- `part` is typed by the cell's key, as a
  read is: `of` takes a whole key, `where` a
  part of it. A misspelled field does not
  type-check. The members take the cell's
  member type.
- A given part that another part in use holds
  whole takes that part's state, as any rider
  does (ADR 0139). It still uses up its one
  `ready`.
- Given parts go in, in list order, each as an
  answer. A later part that holds an earlier
  part's member, but does not list it, drops it.
- A given part that no one reads is not
  dropped by time.
- When another part's last reader leaves, the
  members an unread given part holds stay.
  For a given window, that is every member of
  its part.
- A server answer that leaves a member out
  drops it, from an unread given part too. Its
  first reader is then `ready` without it: the
  server's answer is newer than the page.
