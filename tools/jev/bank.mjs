// The Jev lint + guide bank (plan: docs/roadmap/jev-loop/PLAN.md, "lint + guide").
//
// Shape borrowed from ESLint: a deterministic selector finds one node (here: one declared
// unit or one top-level function), each rule asks one narrow question about it, and code
// applies the threshold and prints. Jev supplies only the yes/no or the pick; it never
// locates, counts, or gates. Every question ships with a bad/clean fixture pair in
// evals/fixtures/lint.mjs and stays in the bank only while evals/lint.mjs shows >= 30 points
// of separation. Advisory: pnpm run check / tests / mutate / the lead still decide.

import { parseSync } from "oxc-parser";

// ---------- slicer (deterministic: Jev never locates or counts) ----------
// On a real parser since 2026-09-21 (`extract.mjs`, oxc-parser); these keep the old names.
import { docs as extractDocs, units as extractUnits, tests as extractTests } from "./extract.mjs";
import { JUDGES } from "./lib.mjs";

/** Classes go only to fast-code judges; builder/arrow records keep their existing wrapper scope. */
export function slice(src, file = "a.ts") {
  const classes = parseSync(file, src)
    .program.body.map((node) => node.declaration ?? node)
    .filter((node) => node.type === "ClassDeclaration" && !node.declare)
    .map((node) => ({
      kind: "function",
      name: node.id?.name ?? "default",
      source: src.slice(node.start, node.end),
      line: src.slice(0, node.start).split("\n").length,
      fastCodeOnly: true,
    }));
  return [...extractUnits(src, file), ...classes].sort((a, b) => a.line - b.line);
}

/** The fields the decision depends on — nothing else rides into the state. */
export const forJev = ({ kind, name, source, uses }) =>
  uses?.length ? { kind, name, source, uses } : { kind, name, source };

// ---------- lint: anti-goal judges (one boolean per rule grep cannot see) ----------
// `applies` is the kind filter the code enforces; `threshold` is per question (Jev
// probabilities are not comparable across questions). Rule numbers: docs/best-practices.md.
export const LINT = {
  wrapsCallersStep: {
    applies: ["function"],
    fix: "Declare the operation once at module level with its own label and depends; callers run it with useRun or scope.run. A builder function never creates an operation.",
    unitBuilders: true,
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "First distinguish a caller-provided callback from an already-declared operation. If a request handler in an extension or driver uses an inline session.run({ depends: { op }, run: ({ op }) => op.run(...) }) to invoke an already-declared op, answer FALSE: it is only routing that op, even with logging, error mapping or a new request label. Otherwise, does this function build a NEW declared operation({ depends, run }) around an existing operation (including a frame's turn and text, a module's op, or a lazy-loaded op), so the caller cannot give the wrapper its own label and depends? Answer TRUE for that command-builder shape, even when the run body also parses arguments, formats output, or handles errors; returning a route whose entry names this newly built op is still a wrapper. Also TRUE for an inline run whose body executes a caller-provided callback. A frame factory making its own units from plain config is false.",
      criteria: {
        true: "a new declared operation wraps an existing operation or callback as the step, or an inline run wraps the caller's callback as its step",
        false:
          "a driver or extension uses an inline run only to route an already-declared operation per request, it makes its own units from plain config, or it creates no operation",
      },
    },
  },
  runForwardsToClosure: {
    fix: "Write the multi-step work in run itself; helpers take plain values or a dep listed in depends.",
    applies: ["operation"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Is this operation's run body a pass-through — a single call that hands the work to a function, method, or closure that is NOT listed in the operation's depends?",
      criteria: {
        true: "the whole run is one call to an outside function, method, or closure missing from depends, usually receiving ctx or ctx.input",
        false:
          "run has its own multi-step body, or its only outside call is to a dep listed in depends; helpers take plain values or a dep delivered by depends",
      },
    },
  },
  effectWithoutDefer: {
    fix: "Start it in a resource factory and stop it from ctx.defer.",
    applies: ["resource", "operation", "function", "hook"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this start something that keeps running after it returns — a timer, interval, watch, listener, subscription, poll, socket, stream, or connection — and stop it by hand (a returned close method, a finally block, a manual flag) instead of a ctx.defer hook? A function whose body only opens a session, wires one abort listener for it, and closes it in its own finally is the session owner itself, not a missed defer.",
      criteria: {
        true: "a timer, watch, listener, subscription, or stream is started and its stop is manual or missing",
        false:
          "every started thing is stopped from a ctx.defer hook, nothing keeps running, or the function's own body is the open-and-close of one session",
      },
    },
  },
  stateOutsideCell: {
    fix: "Keep that state in a data cell; operations write it and views read it with useData.",
    applies: ["resource", "function", "hook"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Is state that other code reads over time — a selection, a filter, a draft, a status, a list — kept in a closure variable, module variable, object field, or ref with hand-made listeners, instead of a data cell?",
      criteria: {
        true: "shared, watched state lives in a variable, field, or ref with its own listener set",
        false:
          "shared state lives in data cells, or the variables are private bookkeeping behind this unit's methods",
      },
    },
  },
  configNotTag: {
    fix: "Declare a tag, list it in depends, and bind its value at the root.",
    applies: ["resource", "operation"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this unit read a setting that changes per environment — a URL, host, port, file path, credential, or feature switch — from process.env, a hard-coded value, or a parameter, instead of a tag in its depends?",
      criteria: {
        true: "an environment setting (URL, host, port, path, key, flag) is read from process.env or written as a literal or argument",
        false:
          "no environment setting is used; labels, error kinds, UI text, ids, limits, and other app rules are not environment settings",
      },
    },
  },
  handRolledLifetime: {
    fix: "Let the scope own the order: a resource with defer, ctx.signal, or scope.ready.",
    applies: ["resource", "operation", "function", "hook"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this keep a hand-rolled pending queue — a variable holding a promise that each new caller appends to with .then, so calls run one at a time in arrival order — where the scope should own the ordering instead (a resource factory with defer, ctx.signal, scope.ready, or a declared save queue)? The signature alone can name it: a helper that takes a scope handle and returns queued save and detail callers keeps a pending queue. A plain value registry (a Map whose entries are added and removed by key), a reconnecting transport's per-attempt promises and per-wire listener sets, and library or driver internals (the scope, the test clock, a stream or session adapter) are not a pending queue.",
      criteria: {
        true: "the source keeps a pending queue: a promise tail with chained .then, or a helper returning queued save and detail callers off a scope handle",
        false:
          "no pending queue appears: ordering goes through the scope, or the source only keeps a keyed registry, a transport retry, or driver internals",
      },
    },
  },
  stopOnlyInDefer: {
    fix: "Watch ctx.signal (or call throwIfAborted) inside the running work so close can end it.",
    applies: ["resource", "operation"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Is running work stopped only from inside a ctx.defer hook, with ctx.signal ignored, so a forced close waits on work that only defer would stop?",
      criteria: {
        true: "the only stop for in-flight work is set from defer; the signal is never consulted",
        false:
          "in-flight work watches ctx.signal or calls throwIfAborted so close can end it, or there is no in-flight work",
      },
    },
  },
  ignoresAbortAfterAwait: {
    fix: "Call signal.throwIfAborted() after each await, before starting new work.",
    applies: ["resource"],
    threshold: 0.7,
    q: {
      type: "boolean",
      instructions:
        "Look at each await in this factory. Is any await followed by a call that starts new work — a query, a subscribe, a send, a build — with no signal.throwIfAborted() or signal.aborted check between the await and that call?",
      criteria: {
        true: "at least one await is followed by new work and no signal check sits between them",
        false:
          "every await that is followed by new work has a signal check first, or no work follows any await",
      },
    },
  },
};

// React judges (rules 9 and 10 + the @tinkered/react README): grep owns useState/useRef/useEffect
// and Scope.Handle props; Jev gets the five things grep cannot see.
Object.assign(LINT, {
  readsMoreThanRendered: {
    fix: "Pass useData a selector that picks the one item you render.",
    applies: ["component"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this component read a whole list or collection from a cell with useData, and then use only one item of it — found by id, key, or index — with no selector argument?",
      criteria: {
        true: "useData(cell) returns a whole list and the component picks one item out of it by id, key, or index",
        false:
          "useData gets a selector for the item, the component renders the list it reads, or the cell holds a single record or form draft whose fields are rendered",
      },
    },
  },
  subscribesToWriteOnly: {
    fix: "Run an operation for the write; do not read a cell you never render.",
    applies: ["component"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this component subscribe to a cell it only writes — useData, or useData with writable — where the read value never appears in the output?",
      criteria: {
        true: "a cell is read with useData but only its setter is used; the value is never rendered",
        false: "every value read is rendered, or write-only access goes through useController",
      },
    },
  },
  runDuringRender: {
    fix: "Move the call into an event handler or callback.",
    applies: ["component"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this component call run, runAsync, set, or update directly in its render body — outside any event handler, callback, or effect?",
      criteria: {
        true: "a run or a cell write sits in the function body and executes on every render",
        false: "every run or write is inside an onClick, onChange, onSubmit, or other callback",
      },
    },
  },
  domainLogicInRender: {
    fix: "Pass the raw input to an operation with useRun; the operation parses, checks, and sets the notice; the view renders the notice.",
    applies: ["component"],
    // 0.6 from 45 labeled trial cases (2026-09-23): 1 of 42 clean hit, all 3 real bad cases hit.
    threshold: 0.6,
    q: {
      type: "boolean",
      instructions:
        "Does this component decide an app rule itself — parse or validate user input and pick an error, detect a conflict, merge, or check against saved data — instead of passing the raw input to an operation and rendering the notice the operation writes?",
      criteria: {
        true: "the component parses or validates input and chooses an error or blocks the action, or compares saved and draft data to decide what happens",
        false:
          "the component passes raw input to operations with useRun and only formats values for display (labels, sorting for display, disabled while pending, empty-text checks)",
      },
    },
  },
  effectOwnedByComponent: {
    fix: "Move it into a resource or an operation; the view runs it with useRun.",
    applies: ["component"],
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this component itself start a fetch, timer, listener, socket, or stream — in its body or in a handler — instead of running an operation with useRun or reading a resource?",
      criteria: {
        true: "fetch, setInterval, setTimeout, addEventListener, EventSource, or a websocket is created in the component",
        false: "the component only runs operations with useRun and reads cells or resources",
      },
    },
  },
});

// Input and guard-order judges (ADR 0068): found by the writer trials in three domains, where
// the lead or a browser probe caught them and Jev did not. Worded with no domain nouns.
Object.assign(LINT, {
  inputDefaultMasks: {
    applies: ["operation", "function"],
    fix: "Raise the task's error for the bad value where you read it, before any other work. Keep the task's error payload types exactly; never widen a type to carry the raw value.",
    // 0.85 kept (2026-09-23), with same-file `uses`: 0.8 caught 18 of 19 true on 58 labeled cases
    // but blocked 5 clean units in the 20 accepted trial apps (optional-date defaults, raw-field
    // readers whose callers live in another file); 0.85 blocks 1. `uses` still clears a helper
    // that only fills a thrown error's payload (ballot-01 idText 0.84 → 0.36).
    // Third wording (2026-09-25): a default only for an absent field, with a present bad value
    // still raising, reads clean (grow-01 withDefaultDate 0.94 -> 0.78; the booking task
    // mandates an omitted-date default). At 0.85: clean 0/61 (was 1), true 28/32 (unchanged).
    threshold: 0.85,
    q: {
      type: "boolean",
      instructions:
        "Look only at values that come from the user or the caller — form text, ctx.input, a raw input field. When such a value is missing, blank, the wrong type, or cannot be parsed, is there ANY path where this code keeps going with a made-up value instead of raising an error? Count an if-branch that returns or assigns a default for blank input, a ternary that picks a default, `??` or `||` on the input, String(x), or Number(x) without a check. When `uses` is given, it lists the lines in this file that call this helper: judge what happens to the returned value there. A default for a field the caller left out entirely, where a present but bad value still raises, is not masking.",
      criteria: {
        true: 'some path turns a missing, blank, wrong-typed, or unparseable user or caller value into a default ("", 0, 1, today, the first option, "undefined") and continues without an error',
        false:
          "every path that meets a bad user or caller value raises an error, or the only defaults are for internal values (sort ranks, lookups in the app's own maps, display fallbacks, error names), or for optional settings, or `uses` shows the made-up value only goes into a thrown error's payload and no work continues with it, or the default applies only when the field is absent from the input (the key is missing) while a present bad value still raises",
      },
    },
  },
  noOpRejected: {
    fix: "Check 'already so' first and return the saved record with no change and no undo step; run status, lock, and limit guards only for a request that changes something.",
    applies: ["operation", "function"],
    // 0.66 since 2026-09-24 (first wording + one line: a create or a remove has no already-so
    // state). Averaged over two runs on 45 labeled cases, 3 planted proof bugs, and 2 locker
    // reference units: true min 0.70, clean max 0.61. locker-01 receiveParcel 0.69 -> 0.32;
    // kitchen-01 cancelTicket -> 0.54. A wider rewording dropped the locker plant to 0.54.
    threshold: 0.66,
    q: {
      type: "boolean",
      instructions:
        "Can this code reject a request that would change nothing — the record is already in the requested state (the link already exists, the item is already done, the value is already set) — because a guard such as a status, lock, or limit check runs BEFORE the check for 'already so'? Code that only creates a new record, or only removes one, has no 'already so' state, so its guards cannot reject a no-op.",
      criteria: {
        true: "a guard that throws or fails comes before the already-so check, so repeating an already-applied request fails",
        false:
          "the already-so check runs first and returns without change, or no repeat-of-current-state path exists, or the code only creates a new record or only removes one",
      },
    },
  },
});

// ---------- guide: which unit should this be? (the one-law table as criteria) ----------
Object.assign(LINT, {
  madeEveryCall: {
    applies: ["operation", "resource", "function", "hook", "component"],
    unitBuilders: true,
    fastCode: true,
    threshold: 0.5,
    fix: "Keep the helper in a module constant or a resource; make call-owned values only when used.",
    q: {
      type: "boolean",
      instructions:
        "Look at setup paid on each library or app operation, request, render, message, or flush. Does it repeatedly make a TextEncoder, client, regex, schema, copy of process.env, parsed settings, telemetry scope, or helper function that could be shared or made only when first read? Count a fresh TextEncoder per record, a telemetry root and env copy per server render, handle methods recreated as closures instead of shared prototype methods, and a context's eagerly created defer callback that many runs never read. A shared resource factory, a module constant, a callback kept after its first read, and a value computed from this call's input are false.",
      criteria: {
        true: "a repeated call creates the same reusable helper or eagerly creates a helper that could be made on first use",
        false:
          "the helper is kept across calls or made on first use, or each new value belongs to this call's input, result, or isolated state",
      },
    },
  },
  awaitsSyncWork: {
    applies: ["operation", "resource", "function", "hook"],
    unitBuilders: true,
    fastCode: true,
    threshold: 0.5,
    fix: "Finish plain values in this call; await or chain only the branch that returns a promise.",
    q: {
      type: "boolean",
      instructions:
        "In this library or app run body, factory, or close path, follow the case where the work returns a plain value or undefined. Does that case still execute await or enter a .then reaction? Count await pending when pending is void | PromiseLike<void> and the void case is not checked first. Count an async close loop awaiting each synchronous defer and an empty close awaiting async helpers that have no pending work. A branch that returns synchronously for plain values and awaits only an actual promise is false. Real I/O or a required scheduling boundary is false.",
      criteria: {
        true: "a synchronous path awaits a plain value or schedules a promise reaction just to do synchronous work",
        false:
          "every wait needs a promise or a required scheduling boundary, and plain values finish synchronously",
      },
    },
  },
  waitsOnSideWork: {
    applies: ["operation", "resource", "function", "hook", "component"],
    unitBuilders: true,
    fastCode: true,
    threshold: 0.5,
    fix: "Give telemetry, logs, mail, or queue delivery to a process-wide resource so the answer can finish first.",
    q: {
      type: "boolean",
      instructions:
        "In this library or app request handler, render, or request-owned close, does await hold up the answer for telemetry, logs, mail, or queue delivery? A tools scope made with telemetry.extensions per render is telemetry side work: aborting its stop signal and awaiting its closed promise on each request counts. The answer does not use the send result. A server that keeps the telemetry scope shared and skips that tools close is false. Process shutdown, an operation requested to send mail or logs, and cleanup of the request's own transaction or connection are false.",
      criteria: {
        true: "the request or render cannot finish until side work finishes, even though its answer does not need the side work's result",
        false:
          "side work has a process-wide owner, or the wait is the requested work or required request cleanup",
      },
    },
  },
  recomputesSameValue: {
    applies: ["operation", "resource", "function", "hook", "component"],
    unitBuilders: true,
    fastCode: true,
    threshold: 0.5,
    fix: "Keep the first JSON string, byte size, hash, snapshot, or read and share it for that unchanged input.",
    q: {
      type: "boolean",
      instructions:
        "In this library or app code, is a JSON string, byte size, hash, snapshot, or database read recomputed for the same unchanged input? Count serializing a retained telemetry record at ingest and again at flush or queue accounting, serializing one log separately for stdout and the queue, rebuilding a snapshot for unchanged account and cursors, and subscribers at the same cursor repeating the same read at one wake. Reading saved record.bytes, passing the first JSON string to the queue, caching a snapshot by revision, and sharing one read per cursor per wake are false. Changed input or a read that must see fresh state is false.",
      criteria: {
        true: "the same unchanged input is serialized, sized, hashed, snapshotted, or read more than once and the first result is discarded",
        false:
          "the first result is kept and shared, or each computation has changed input or must read fresh state",
      },
    },
  },
  shapeGrowsPerCall: {
    applies: ["operation", "resource", "function", "hook", "component"],
    unitBuilders: true,
    fastCode: true,
    threshold: 0.5,
    fix: "Set every field when the object is created, in the same order; store varying keys in a Map.",
    q: {
      type: "boolean",
      instructions:
        "In library or app code used per call, is a field first created on an object after its constructor or object literal finishes, or are varying keys written with obj[key] = value? A TypeScript declare field creates no property: check the constructor assignments. For a frame closed after a run, closed, aborted, and closing must already be initialized in its constructor; setting them for the first time at close counts. Updating fields already initialized in the constructor or literal is false. Map.set is false.",
      criteria: {
        true: "a repeated path adds a previously absent field or writes varying keys onto an object",
        false:
          "all fields exist at creation in a fixed order, later writes only update those fields, or varying keys are stored in a Map",
      },
    },
  },
});

export const GUIDE = {
  unit: {
    minConfidence: 0.6,
    q: {
      type: "choice",
      instructions: "Which @tinkered/core unit fits this code or description?",
      criteria: {
        data: "a piece of state kept and read over time — a form field, a draft, a filter, a selection, a notice, a list — written by operations or a driver",
        resource:
          "something that subscribes, listens, polls, connects, opens, or streams; built once per owner; needs cleanup",
        operation:
          "something a user, request, CLI, or tool asks for; runs once per call with typed input; may have effects",
        tag: "an environment choice — a URL, path, flag, or setting — bound at the root and rebound in tests",
        glue: "a plain function that takes values in and returns a value, keeps no state and starts no effect; or wiring at the composition root",
        view: "a React component: reads cells with useData, runs operations with useRun, renders; owns no state and no effect",
      },
    },
  },
  target: {
    minConfidence: 0.6,
    q: {
      type: "choice",
      instructions: "For a resource: one instance for the whole scope, or one per session?",
      criteria: {
        scope: "one shared instance for the process: a database, a server, a cache, a pool, a wire",
        session:
          "one per request, tab, call, or turn: a transaction, a request context, per-call state",
      },
    },
  },
  needsDefer: {
    threshold: 0.5,
    q: {
      type: "boolean",
      instructions:
        "Does this start or hold something that must be stopped, closed, or rolled back when its owner closes?",
      criteria: {
        true: "a connection, timer, listener, transaction, or buffer must be released at close",
        false: "it computes or reads values only; nothing to release",
      },
    },
  },
};

/** The target shape per unit, from the one-law table in docs/best-practices.md. */
export const SHAPE = {
  data: 'const x = data({ label: "x", initial }); // written by an operation or a driver; read with watch / useData',
  resource:
    'const x = resource({ label: "x", target, depends, factory: (deps, { defer, signal }) => { …; defer(() => stop()); return api; } })',
  operation:
    'const x = operation({ label: "x", input: shape.parse, depends, run: async (deps, ctx) => { … } })',
  tag: 'const x = tag<Config>({ label: "x" }); // bound at the root: createScope({ tags: [x(value)] })',
  glue: "a helper over plain values only — never a scope, session, controller, or tx — or delete it",
  view: "function X() { const v = useData(cell, select?); const op = useRun(operation); return <… onClick={() => op.run({ input })} />; }",
};

// ---------- tests: the convention's "over-testing is a defect" rules a grep cannot see ----------
// State per test: { title, body }. Pairwise state: { a: { title, body }, b: { title, body } }.
// Rule text: .agents/skills/coding-convention/SKILL.md "Tests".
// Retired 2026-09-23 by ADR 0054 rule 1: `titleVague` was noisy on 120 labeled tests
// (sep 27, ordered 60% on trial code) and a second wording stayed noisy (sep 19, ordered 68%).
// Its cases stay in cases.jsonl. A new test judge enters only with a crisp `true`.
export const TESTS = {};

/** Each `test("…", …)` / `it("…", …)` call: title, body, line, and its causes/asserts/narrows. */
export function sliceTests(src, file = "a.test.ts") {
  return extractTests(src, file);
}

// ---------- survivors: one anti-goal judge per surviving mutant (survivors.mjs) ----------
export const SURVIVORS = {
  survivorMatters: {
    // 0.7 from the first 10 labels (2026-09-21): false cases reached 76%, true cases start at 81%.
    threshold: 0.7,
    q: {
      type: "boolean",
      instructions:
        "This mutant survived every test: inside the unit shown, the code `before` became `after` and no test failed. Would a user of this package observe a wrong result, a missed error, a wrong count, or a leak if this change shipped?",
      criteria: {
        true: "the change alters a value, a branch, an error code, an ordering, or a cleanup a caller can observe — a boundary, a returned field, a thrown code, a defer, a limit",
        false:
          "the change touches only a message or label string, a log line, an expression with the same result, unreachable or dead code, or a speed-only path with the same outcome",
      },
    },
  },
};

const isSurvivor = (m) => m.status === "Survived" || m.status === "NoCoverage";

/** The original text a mutant replaced: `source` sliced from start to end (1-based lines and columns). */
function spanText(source, start, end) {
  const lines = source.split("\n");
  const at = (line, from = 0, to) => (lines[line - 1] ?? "").slice(from, to);
  if (start.line === end.line) return at(start.line, start.column - 1, end.column - 1);

  const out = [at(start.line, start.column - 1)];
  for (let line = start.line + 1; line < end.line; line++) out.push(lines[line - 1] ?? "");
  out.push(at(end.line, 0, end.column - 1));
  return out.join("\n");
}

/** The unit enclosing the mutant span, or a ±15-line window named `module#<file>`. */
function enclosingUnit(units, file, source, startLine, endLine) {
  for (const u of units) {
    const end = u.line + u.source.split("\n").length - 1;
    if (u.line <= startLine && startLine <= end) {
      return { unit: { kind: u.kind, name: u.name }, source: u.source };
    }
  }
  const lines = source.split("\n");
  const from = Math.max(1, startLine - 15);
  const to = Math.min(lines.length, endLine + 15);
  return { unit: { kind: "module", name: file }, source: lines.slice(from - 1, to).join("\n") };
}

/** One file's survivors, in report order. */
function sliceFile(key, entry, pkgDir) {
  const file = pkgDir ? `${pkgDir}/${key}` : key;
  const source = entry.source ?? "";
  const units = extractUnits(source, key);
  return (entry.mutants ?? []).filter(isSurvivor).map((m) => {
    const enclosed = enclosingUnit(units, key, source, m.location.start.line, m.location.end.line);
    return {
      id: `${file}#${m.id}`,
      file,
      line: m.location.start.line,
      column: m.location.start.column,
      mutator: m.mutatorName,
      status: m.status,
      before: spanText(source, m.location.start, m.location.end),
      after: m.replacement ?? "",
      unit: enclosed.unit,
      source: enclosed.source,
    };
  });
}

/** Every survivor in a Stryker JSON report: the fields the judge depends on, nothing else. */
export function sliceSurvivors(report, pkgDir = "") {
  return Object.entries(report.files ?? {}).flatMap(([key, entry]) =>
    sliceFile(key, entry, pkgDir),
  );
}

/** The fields the decision depends on — not `id`, not `status`. */
export const forSurvivorJev = ({ file, unit, line, mutator, before, after, source }) => ({
  file,
  unit: `${unit.kind}#${unit.name}`,
  line,
  mutator,
  before,
  after,
  source,
});

// ---------- docs: coding-convention rule 10, one judge per TSDoc block (docs.mjs) ----------
// The plain half (S26 in plain.mjs) checks the doc is well-formed; a judge here would ask what it says.
// State per doc: { doc, declaration } — the doc's words and the source it sits on.
// Retired 2026-09-28 by ADR 0054 rule 1: `docRestatesCode` was noisy on 392 labeled docs
// (sep 7, ordered 65%). One reword, restatement only ("could a reader who sees only the
// declaration write every sentence?"), stayed noisy (sep 13, ordered 68%). Its cases stay in
// cases.jsonl. A doc that contradicts its code is a separate question, not asked here.
export const DOCS = {};

/** One doc block's slice for its judge; a doc sitting on no declaration gets an empty one. */
export function sliceDocs(src, file = "a.ts") {
  return extractDocs(src, file).map((d) => ({
    line: d.line,
    endLine: d.endLine,
    declarationLine: d.declaration?.line,
    name: d.declaration?.name ?? "",
    doc: d.doc,
    declaration: d.declaration?.source ?? "",
  }));
}

/** The fields the decision depends on — not the line, not the name. */
export const forDocJev = ({ doc, declaration }) => ({ doc, declaration });

// ---------- every bank in one place ----------
/** The judge banks by name. `label.mjs`, `calibrate.mjs`, and the evals look a judge up here, so a new bank
 *  is one entry, not one more `??` in each lookup. `JUDGES` (file judges) lives in lib.mjs. */
export const BANKS = { JUDGES, LINT, TESTS, SURVIVORS, DOCS };

/** The judge with this id from whichever bank holds it, or undefined. */
export function judgeOf(id) {
  for (const bank of Object.values(BANKS)) if (id in bank) return bank[id];
  return undefined;
}

/** Keep existing app judges on their old units; fast-code judges also read small helpers and roots. */
function inOldScope(unit, all) {
  if (unit.fastCodeOnly) return false;
  const helper = ["function", "hook", "component"].includes(unit.kind);
  const root = helper && unit.source.includes("createScope(");
  const small = unit.kind === "function" && unit.source.length < 150;
  return all || !(root || small || ["data", "tag"].includes(unit.kind));
}

function judgeApplies(judge, unit, oldScope) {
  if (!oldScope && !judge.fastCode) return false;
  if (!judge.applies.includes(unit.kind)) return false;
  return !unit.wrapperOnly || judge.unitBuilders;
}

export function lintQuestions(unit, all = false) {
  const oldScope = inOldScope(unit, all);
  const questions = oldScope && !unit.wrapperOnly ? { unit: GUIDE.unit.q } : {};
  for (const [id, judge] of Object.entries(LINT)) {
    if (judgeApplies(judge, unit, oldScope)) questions[id] = judge.q;
  }
  return questions;
}
