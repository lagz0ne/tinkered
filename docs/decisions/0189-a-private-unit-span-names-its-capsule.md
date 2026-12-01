# 0189 A private unit's span names its capsule

Date: 2026-12-01. Status: accepted (Duke,
13:35 UTC card, option A).
Issue: #79.

## Context

A span carried `attributes.capsule` only when
its unit was an export. A capsule's own units
showed no capsule:

```text
outbox.pump [-]
  outbox.sendOne [-]
    mail.smtp.deliver [mail.smtp]
```

A start hook ran the pump, so the trace could
not say which capsule did the work.

## Precedent

- **OpenTelemetry instrumentation scope.** The
  scope passes down a call chain. A library's
  inner calls report under that library.

## Decision

1. A span of an exported unit keeps its own
   capsule.
2. A span of any other unit takes its parent
   span's `capsule`.
3. A span with no parent takes the capsule
   whose hook runs it.

```text
outbox.pump [outbox]
  outbox.sendOne [outbox]
    mail.smtp.deliver [mail.smtp]
```

## Options not taken

- **B. Parent span only (+26 B).** A unit a
  start hook runs has no parent span, so the
  pump still shows no capsule.
- **C. Keep it.** A reader guesses the
  capsule from the label.

## Cost

No-rpc size cap 23590 to 23633 B (+43 B; the card said +45 B).
V8 slots unchanged.
