# 0204 The template samples traces by trace id

Date: 2026-12-13. Status: accepted (Duke,
2026-12-13, option B).
Adds: the setting `sampleRatio` of the
template's telemetry.
From: GitHub #124.

## What the user said

- "#124: B, fix the send loop and add
  sampleRatio".

## Context

The template's telemetry makes two records
for each span: the span, and a log line
`core.span`. A queue of 512 records holds
them until a send.

A reporter's app made one span for each
operation in the tab (#124). It had no way
to send a share of them.

One way to send fewer exists: a namespace
with `observe: false` makes a unit silent.
That is all or nothing for the unit.

Core gives each span a `sampled` field. It
holds the hint of a remote caller. Core does
not skip on it, and the template does not
either.

Core has no sampler. This ADR adds none.

## Precedent

- **OpenTelemetry's `ProbabilitySampler`.**
  It takes the place of `TraceIdRatioBased`.
  It reads a random number R from "the 7
  rightmost bytes of the trace ID". The ratio
  gives a threshold T. A span is kept when
  R >= T.
- **Its two promises.** The choice "MUST be
  deterministic", so each span of a trace
  gets the same one, in any process. And a
  higher ratio keeps every trace that a lower
  ratio keeps.
- **Its parent rule.** It "MUST ignore the
  parent `SampledFlag`". Reading that flag is
  a second sampler, `ParentBased`.
- **W3C Trace Context, level 2.** A trace id
  has "at least the right-most 7 bytes"
  random. Core's trace ids are random in
  every byte.
- **Sentry.** `tracesSampleRate` is a number
  from 0 to 1 for traces. Errors have a rate
  of their own. It "defaults to `1`, meaning
  all errors are sent". So a low trace rate
  loses no error.
- **The Collector's `tail_sampling`.** It can
  keep each whole trace that has an error.
  For that it "keeps spans in memory while it
  waits". That is a collector's work, not an
  app's.
- **Where ours is simpler.** One number. No
  sampler type, no `tracestate` key, no
  parent rule.

## Decision

1. The telemetry capsules take
   `sampleRatio`: a number from 0 to 1. The
   default is 1. Then every span is sent, as
   before.
2. The choice comes from the trace id, as in
   `ProbabilitySampler`. R is the 56
   rightmost bits. T is
   `(1 - sampleRatio) * 2 ** 56`. A span is
   kept when R >= T.
3. So each span of one trace gets the same
   choice: in the tab, on the server and in a
   worker, when their ratios are the same.
   With two ratios, the traces of the lower
   one are among those of the higher one.
4. A span that failed is always kept.
5. A span that is not kept makes no record:
   no span, no `core.span` line, no console
   line.
6. Each log line the app writes is kept. The
   log level is the dial for those.
7. The server does not sample what a tab
   sent. The tab chose already.
8. The remote `sampled` hint is not read.
9. A span that is not kept does not count in
   `dropped`. That count is for loss.
10. The setting is a template name: the tag
    `telemetry.sampleRatio`. Core gets no new
    name and no bytes.

```ts
telemetry.server({ ...sends, sampleRatio: 0.1 });
telemetry.browser({ service, sampleRatio: 0.1 });
```

## Options considered

- **A, no sampling.** The lead's pick: the
  reporter gave no span counts. Duke chose B.
- **A sampler in Core.** A new public name
  on `Observe.Config`. It could skip a span's
  own work too, not only its records. The
  rpc entry has 43 B left. It waits for a
  need.
- **Tail sampling in the app.** It would
  keep the whole trace of a failed span. It
  must hold every span until its trace ends,
  and the queue holds 512 records.
- **Reading the remote hint.** Core starts
  each local trace as sampled, and an app
  cannot change that. So the hint cannot
  carry a tab's choice to the server. The
  trace id can.

## Consequences

- With a ratio under 1, a kept failed span
  can stand alone: its parents were not
  kept.
- A span's work still runs. Only its records
  are skipped.
- Core's span history in memory keeps every
  span.
- A count of spans in the store is a count
  of a share. Divide it by the ratio.
- The site gets the setting first, then the
  template.
