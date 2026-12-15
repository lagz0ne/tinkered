# 0206 A tab sends telemetry by timer, full batch and hide

Date: 2026-12-14. Status: accepted (Duke,
2026-12-14, option A).
Adds: the setting `hide` of
`telemetry.browser`.
Replaces, for a tab: "two records for each
span" in the context of ADR 0204.
From: GitHub #136.

## What the user said

- "#136: A".

## Context

The template's telemetry queue is one
resource for every side. In a tab it posts
to the app's own route.

A probe on main (`2941fb0b`) showed three
things in a tab:

- A request leaves every second while a
  record waits.
- At 64 records a full batch leaves. Then
  the few records left leave at once, in a
  request of their own.
- On close the queue waits for each answer.
  A page that unloads gets no answer, so
  only the first batch leaves. With four
  batches queued, 72 records were lost.

A tab also made two records for each span:
the span, and a log line `core.span`. The
line holds the trace id, the span id and a
time. The span holds all three. Nothing
reads the lines that come from a tab.

An app made from the template counted about
940 requests in one sweep of a busy page
(#136).

## Precedent

- **OpenTelemetry's batching processor.**
  It exports after `scheduledDelayMillis`,
  5000 by default, or when the queue holds a
  full batch. After an export it goes on at
  once only while a full batch waits.
- **Its browser build.** It flushes on
  `visibilitychange` when the page is
  hidden, and on `pagehide`. A flush starts
  every batch at once.
- **Segment, PostHog, Sentry, Datadog.**
  Each sends what it holds when the page is
  hidden. Segment waits 5000 ms. PostHog
  waits 3000 ms.
- **The Fetch standard.** The bodies of all
  `keepalive` requests in flight may hold
  64 kibibytes together. Segment keeps its
  batch under that.
- **TanStack Query** is not a precedent. It
  fetches, so it stops while the page is
  hidden. It has nothing to send.
- **Where ours is simpler.** No queue size
  setting, no timer setting, and no switch
  to turn the hide flush off.

## Decision

1. In a tab the queue's timer waits 5000 ms.
   Every other side keeps 1000 ms.
2. In a tab a send starts at once when a
   full batch waits: 64 records or 32,000
   bytes. After a send the next one starts
   at once only while a full batch still
   waits. Fewer records wait for the timer.
3. When the page is hidden, the tab sends
   all it holds. Two requests may be in
   flight then, and the second starts with
   no wait for the first answer. Two bodies
   of 32,000 bytes fit the 64 kibibytes.
4. While the page lives, the rest follows as
   the answers come. A second hide starts no
   third request.
5. Hidden means `visibilitychange` with
   `visibilityState` `hidden`, or
   `pagehide`.
6. `telemetry.browser` takes `hide`. It is
   the tag `telemetry.pageHide`: a function
   that takes a listener and a stop signal.
   Its default listens on the page:
   `visibilitychange` on `document`, and
   `pagehide` on `window`, where the browser
   fires it. With no `document` it does
   nothing. A test binds a fake (ADR 0113).
7. A hide during a retry's wait sends
   nothing. Close still makes its last try.
8. A tab's span makes one record: the span.
   A tab queues no `core.span` line. The
   line still shows in the tab's console.
9. The server sides keep their `core.span`
   line, their timer and their loop.
10. The route still takes 64 records in a
    batch.

```ts
telemetry.browser({ service, console });
// a test gives its own hide
telemetry.browser({ service, hide: fake });
```

## Options considered

- **B, the server writes the line.** The
  tab sends the span, and the route adds a
  `core.span` line for it. The logs store
  stays as it is. The lead's first pick. No
  reader of those lines was found, so it
  keeps a second way to see a span for no
  one.
- **C, the tab keeps both records.** Only
  the timing changes. Half of each batch is
  then a copy.
- **No flush on hide.** With a 5 s timer a
  closed tab would lose up to 5 s of
  records, not 1 s.
- **`sendBeacon`,** as PostHog uses. It
  cannot read the answer, and the queue
  retries by the answer.
- **One larger request on hide.** The
  route's cap of 64 records would have to
  grow.
- **A public `flush` on the capsule.** The
  app would call it from its own listener.
  That is a second name, and a test would
  have no seam for the page.

## Consequences

- A record can wait 5 s in a tab. A tab that
  crashes loses up to 5 s of records.
- At unload at most two batches leave: 128
  records or 64,000 bytes. The rest is
  lost. That is the browser's limit.
- A search of the logs store for
  `core.span` finds server spans only. A
  tab's spans are in the trace store.
- A hidden tab that still works sends on its
  timer.
- A page kept in the back-forward cache now
  sends what it holds. Before, it sent
  nothing until it closed.
- The site gets the change first, then the
  template.
