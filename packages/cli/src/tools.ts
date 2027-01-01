import { spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Named } from "@tinkered/core/linked";
import { getLeadingCommentRanges, getTrailingCommentRanges } from "typescript-api/ast";
import type { CommentRange, Node, SourceFile, SwitchStatement } from "typescript-api/ast";
import {
  isArrowFunction,
  isFunctionDeclaration,
  isFunctionExpression,
  isMethodDeclaration,
  isSwitchStatement,
} from "typescript-api/ast/is";

import type { Check } from "./check";
import { raise } from "./errors";
import { pageExits, unreached } from "./exits";
import type { Exits } from "./exits";
import { isRecord } from "./record";
import type { Room } from "./room";
import { gates, taught } from "./rules";
import type { Kept } from "./test";
import { keepTrace, now, treeOf } from "./test-trace";
import { started } from "./thread";
import type { Thread } from "./thread";
import { inNodeModules, sourceOf, tsrsWhy } from "./typed";
import type { Typed } from "./typed";

export declare namespace Tools {
  /**
   * A stage of `tinker check`: `types` runs first, `rules` only once it is clean, `graph` only
   * once the rules are, `exits` only once the app's tests pass, and `effects` once the exits are
   * clean. `budget` runs once the graph is clean, before the tests (ADR 0183).
   */
  type Stage = "types" | "rules" | "graph" | "budget" | "exits" | "effects" | "kept";
  /**
   * The start size of one entry: `bytes` of its start code, and each package's raw bytes in
   * it, biggest first. The app's own files are `(app)`; `own` names those in the start code,
   * from the root. `importers` names, for each package, the start modules outside it that
   * import it at the top, from the root. `lazy` is each package in a chunk that only an
   * `import()` reaches, biggest first (ADR 0199).
   */
  type Size = {
    bytes: number;
    most: [name: string, bytes: number][];
    own: string[];
    importers: Record<string, string[]>;
    lazy: Lazy[];
  };
  /** A package in the lazy chunks: its raw bytes there, and each `import()` that reaches it. */
  type Lazy = { name: string; bytes: number; by: Edge[] };
  /**
   * One `import()` that reaches a lazy chunk: `from` is the module that holds it, `to` the
   * module it loads, each a path from the app's root.
   */
  type Edge = { from: string; to: string };
  /**
   * A run of the app's tests: its exit status, all it said, the exits no test reached, and the
   * lines the `exits` capsule wrote of each run's exit and write set. `reads` are the lines
   * of `reads.tsv` (ADR 0176), as `effects` are of `effects.tsv`.
   */
  type Tested = {
    status: number | null;
    output: string;
    unreached: Found[];
    effects: string[];
    reads: string[];
    kept: string[];
  };
  /**
   * One error from the app's own tools. `rule` is a Tinker rule id, a `TS` code, or a lint
   * rule as `<plugin>/<rule>`. `help` is the tool's own hint, when it gives one.
   */
  type Found = { path: string; line: number; rule: string; what: string; help?: string };
  /** What each stage got from the tools, and the tools that ran or were skipped. */
  type Report = { types: Found[]; rules: Found[]; ran: string[]; skipped: string[] };
}

/** Where a lint diagnostic points. */
type Span = { offset: number; length: number; line: number };

/** One lint error, as `vp lint --format json` prints it. A file-wide one has no span. */
type Diagnostic = { code: string; message: string; help?: string; filename: string; span?: Span };

const tscLine = /^(?:(.+)\((\d+),\d+\): )?error (TS\d+): (.*)$/;

const viteConfig = "vite.config.{ts,mts,js,mjs}";

/** All that a program said, and why it did not start or did not end by itself. */
export const saidBy = ({ error, stdout, stderr }: SpawnSyncReturns<string>) =>
  `${error ? `${error.message}\n` : ""}${stdout ?? ""}${stderr ?? ""}`;

/** Run a tool in the app's folder, and wait for it. */
function run(root: string, bin: string, args: readonly string[]): Thread.Ran {
  const done = spawnSync(bin, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const error = done.error ? `${done.error.message}\n` : "";
  const stdout = done.stdout ?? "";
  return { status: done.status, stdout, output: `${error}${stdout}${done.stderr ?? ""}` };
}

function needed(root: string, name: string, why: string) {
  return (
    inNodeModules(root, join(".bin", name)) ?? raise("MissingTool", { tool: name, reason: why })
  );
}

/** How each types tool is named in the report. */
const typesName = { bun: "bun check", tsc: "tsc", tsrs: "tsrs" } satisfies Record<
  Check.Types,
  string
>;

/** Why the app needs the tool the `types` stage runs. */
const typesWhy = {
  tsc: '`types` in tinker.json is "tsc"; add typescript',
  tsrs: tsrsWhy,
};

/** The first Bun with `bun check`. */
const bunLine = [1, 5] as const;

/**
 * The Bun that runs `bun check`: the app's own from `node_modules/.bin`, else the one on the
 * `PATH`. An older Bun would take `check` for a script of the app, so its version is read first.
 * The check never falls back to another tool by itself: `tinker.json` names it (ADR 0241).
 *
 * @throws `MissingTool` when there is no Bun, or an older one.
 */
function bunAt(root: string) {
  const bin = inNodeModules(root, join(".bin", "bun")) ?? "bun";
  const { stdout } = run(root, bin, ["--version"]);
  const [, major, minor] = /^(\d+)\.(\d+)\./.exec(stdout) ?? [];
  const isNew =
    Number(major) > bunLine[0] || (Number(major) === bunLine[0] && Number(minor) >= bunLine[1]);
  if (isNew) return bin;

  const found = major === undefined ? "there is no Bun here" : `this Bun is ${stdout.trim()}`;
  const reason = `${found}, and the types stage runs \`bun check\`; run \`bun upgrade\`, or set "types": "tsc" in tinker.json`;
  return raise("MissingTool", { tool: `Bun ${bunLine.join(".")}`, reason });
}

/**
 * `bun check` (ADR 0241), or the app's `tsc` or `tsrs` (ADR 0190). All print the same lines.
 * `external` adds `--runExternalCode`, so the engine runs the content mappers the tsconfig lists
 * (ADR 0216). `--no-script`: an app's own `check` script often runs this check. `--all`: Bun
 * groups equal errors when there are many.
 *
 * @throws `BadConfig` for a solution tsconfig with `tsc` or `tsrs`: with `references`, `--noEmit`
 * checks no file. `bun check` follows them.
 */
function typesRun(root: string, name: Check.Types, external: boolean): Thread.Run {
  const mappers = external ? ["--runExternalCode"] : [];
  if (name === "bun") {
    const flags = ["--no-script", "--all", "--noEmit", "--pretty", "false", ...mappers];
    return { root, bin: bunAt(root), args: ["check", ...flags] };
  }

  const bin = needed(root, name, typesWhy[name]);
  if (/"references"\s*:/.test(readFileSync(join(root, "tsconfig.json"), "utf8"))) {
    const reason = `it lists \`references\`, so \`${name} --noEmit\` checks no file; set "types": "bun" in tinker.json, which follows them`;
    raise("BadConfig", { path: "tsconfig.json", reason });
  }
  return { root, bin, args: ["--noEmit", "--pretty", "false", ...mappers] };
}

/** Each error line of the types tool is one finding; a project error lands on its tsconfig. */
function typesIn(tool: string, { status, output }: Thread.Ran) {
  const found = output.split("\n").flatMap((text) => {
    const match = tscLine.exec(text.trimEnd());
    if (!match) return [];
    const [, path = "tsconfig.json", line = "1", rule = "", what = ""] = match;
    return [{ path: path.replaceAll("\\", "/"), line: Number(line), rule, what }];
  });
  if (status !== 0 && !found.length) raise("ToolFailed", { tool, output });
  return found;
}

/** Where a diagnostic points: its first label's span. */
function spanOf(labels: unknown): Span | undefined {
  const label: unknown = Array.isArray(labels) ? labels[0] : undefined;
  const span = isRecord(label) ? label.span : undefined;
  if (!isRecord(span)) return undefined;

  const { offset, length, line } = span;
  const numbers = typeof offset === "number" && typeof length === "number";
  return numbers && typeof line === "number" ? { offset, length, line } : undefined;
}

/** An error diagnostic; a field it lacks reads as unknown, so no error is lost. */
function diagnosticOf(value: unknown): Diagnostic[] {
  if (!isRecord(value) || value.severity !== "error") return [];
  const { code, message, help, filename } = value;
  const span = spanOf(value.labels);

  return [
    {
      code: typeof code === "string" ? code : "lint(unknown)",
      message: typeof message === "string" ? message : "a lint error",
      filename: typeof filename === "string" ? filename : ".",
      ...(span ? { span } : {}),
      ...(typeof help === "string" ? { help } : {}),
    },
  ];
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The lint report's errors. Text that is not the report, or a failed lint with no error in
 * it, means the lint did not run.
 */
function lintReport({ status, stdout, output }: Thread.Ran) {
  const report = parsed(stdout.slice(Math.max(0, stdout.search(/\{\s*"diagnostics"/))));
  const errors =
    isRecord(report) && Array.isArray(report.diagnostics)
      ? report.diagnostics.flatMap(diagnosticOf)
      : undefined;
  if (!errors || (status !== 0 && !errors.length)) raise("ToolFailed", { tool: "vp lint", output });
  return errors ?? [];
}

/** The code a diagnostic points at, on one line and cut short. */
function codeAt(root: string, filename: string, { offset, length }: Span) {
  const text = readFileSync(join(root, filename), "utf8").slice(offset, offset + length);
  const flat = text.replaceAll(/\s+/g, " ").trim();
  return flat.length > 48 ? `${flat.slice(0, 47)}…` : flat;
}

/** What a gate finding says: the kinds with no case, or the cast it found. */
function gateWhat(root: string, rule: string, diagnostic: Diagnostic) {
  const { filename, span } = diagnostic;
  if (rule === "tinker/cast" && span) return `\`${codeAt(root, filename, span)}\` hides the type`;
  const kinds = /Cases not matched: (.+)$/.exec(diagnostic.message)?.[1];
  if (kinds) return `kind ${kinds} has no case`;
  return /default case is unnecessary/.test(diagnostic.message)
    ? "a `default` beside a case for every kind"
    : diagnostic.message;
}

const isOn = (level: unknown): boolean =>
  level === "deny" || level === "error" || (Array.isArray(level) && isOn(level[0]));

/**
 * The gates the app's lint config does not run: a gate rule that is at error nowhere, in its
 * rules or in an override, and `typeAware`, which the kind gate needs.
 */
function offGates({ stdout, output }: Thread.Ran) {
  const config = parsed(stdout.slice(Math.max(0, stdout.search(/^\{\s*$/m))));
  if (!isRecord(config)) return raise("ToolFailed", { tool: "vp lint --print-config", output });

  const overrides = Array.isArray(config.overrides) ? config.overrides : [];
  const sets: unknown[] = [config.rules, ...overrides.map((item) => isRecord(item) && item.rules)];
  const off = Object.keys(gates)
    .map((code) => code.replace(/^(.+)\((.+)\)$/, "$1/$2"))
    .filter((name) => !sets.some((set) => isRecord(set) && isOn(set[name])));
  const aware = isRecord(config.options) && config.options.typeAware === true;
  return aware ? off : ["options.typeAware", ...off];
}

/**
 * The env of the lint run. With `types: "tsrs"`, oxlint's type-aware rules run on the app's
 * `tsrs-lint` in place of `tsgolint`: `OXLINT_TSGOLINT_PATH` is oxlint's own switch for it
 * (ADR 0190 decision 5). The run keeps the rest of the env.
 */
function lintEnv(root: string, tool: Check.Types) {
  if (tool !== "tsrs") return undefined;
  return { ...process.env, OXLINT_TSGOLINT_PATH: needed(root, "tsrs-lint", tsrsWhy) };
}

/**
 * The config `vp lint` runs with, then the lint. They never run at the same time: `vp` writes a
 * file beside its config for a moment, and the other one may see it as a file of the app.
 */
function lintRuns(root: string, tool: Check.Types) {
  const bin = needed(root, "vp", "the app has a vite.config; add vite-plus");
  const env = lintEnv(root, tool);
  return {
    config: { root, bin, args: ["lint", "--print-config"] },
    lint: { root, bin, args: ["lint", "--format", "json"], ...(env ? { env } : {}) },
  };
}

/** A gate's error goes to `types`, every other error to `rules`. */
function lintIn(root: string, ran: Thread.Ran) {
  const types: Tools.Found[] = [];
  const rules: Tools.Found[] = [];

  for (const diagnostic of lintReport(ran)) {
    const { code, message, help, filename: path, span } = diagnostic;
    const line = span?.line ?? 1;

    const gate = gates[code];
    if (gate) {
      types.push({ path, line, rule: gate, what: gateWhat(root, gate, diagnostic) });
      continue;
    }
    const rule = taught[code] ?? code.replace(/^(.+)\((.+)\)$/, "$1/$2");
    rules.push({ path, line, rule, what: message, ...(help ? { help } : {}) });
  }
  return { types, rules };
}

/** A lint comment that turns rules off, and the rules it names (none names every rule). */
const disable = /^(?:\/\/|\/\*)\s*(?:es|ox)lint-disable(?:-next-line|-line)?(?![\w-])([\s\S]*)$/;

/** A gate's rule name with no plugin: oxlint takes `typescript/x`, `@typescript-eslint/x`, `x`. */
const gateNames = Object.keys(gates).map((code) => code.replace(/^.+\((.+)\)$/, "$1"));

/**
 * Each comment of a file, as the parser reads it: a `//` in a string is no comment. It reads
 * around every token, so a comment after a `,` counts too.
 */
function commentsOf(app: Typed.App, { path, text }: Check.Source) {
  const source = sourceOf(app, path, text);
  const ranges = new Map<number, CommentRange>();
  const visit = (node: Node): void => {
    const leading = getLeadingCommentRanges(text, node.pos) ?? [];
    for (const range of [...leading, ...(getTrailingCommentRanges(text, node.end) ?? [])]) {
      ranges.set(range.pos, range);
    }
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);

  return [...ranges.values()].map(({ pos, end }) => ({
    line: source.getLineAndCharacterOfPosition(pos).line + 1,
    text: text.slice(pos, end),
  }));
}

/**
 * A comment in the app's code that turns a gate off. The lint then reports nothing there, so
 * the check reports the comment, once: an exception to a gate is a gap row (ADR 0156).
 */
function turnedOff(app: Typed.App, source: Check.Source): Tools.Found[] {
  if (!/lint-disable/.test(source.text)) return [];
  return commentsOf(app, source).flatMap(({ line, text }) => {
    const match = disable.exec(text);
    if (!match) return [];
    const [list = ""] = (match[1] ?? "").replace(/\*\/$/, "").split("--");
    const named = list.split(",").flatMap((name) => name.trim().split("/").slice(-1));
    const rules = named.filter((name) => name !== "");
    const off = gateNames.filter((gate) => !rules.length || rules.includes(gate));
    if (!off.length) return [];

    const gate = rules.length ? `the gate ${off.join(", ")}` : "every gate";
    const what = `a \`lint-disable\` comment turns off ${gate}`;
    return [{ path: source.path, line, rule: "tinker/gap", what }];
  });
}

/** The `switch` that starts on 1-based `line`, as the parser reads it. */
function switchAt(source: SourceFile, line: number): SwitchStatement | undefined {
  const lineOf = (node: Node) => source.getLineAndCharacterOfPosition(node.getStart()).line;
  const visit = (node: Node): SwitchStatement | undefined =>
    isSwitchStatement(node) && lineOf(node) === line - 1 ? node : node.forEachChild(visit);
  return visit(source);
}

/** A function's body, when the node is a function that has one. */
function bodyOf(node: Node): Node | undefined {
  const isFunction =
    isFunctionDeclaration(node) ||
    isFunctionExpression(node) ||
    isArrowFunction(node) ||
    isMethodDeclaration(node);
  return isFunction ? node.body : undefined;
}

/**
 * The lines from the start of the function around the `switch` on `line` to the start of its
 * body. `tsc` puts TS7030 there: on the name, or on the arrow.
 */
function headOf(app: Typed.App, { path, line }: Tools.Found) {
  const text = readFileSync(join(app.root, path), "utf8");
  const source = sourceOf(app, path, text);
  let node: Node | undefined = switchAt(source, line);
  while (node && !bodyOf(node)) node = node.parent;
  const body = node && bodyOf(node);
  if (!node || !body) return undefined;

  const lineOf = (at: number) => source.getLineAndCharacterOfPosition(at).line + 1;
  return { path, from: lineOf(node.getStart()), to: lineOf(body.getStart()) };
}

/**
 * A kind with no case fails twice: lint names the kind at the `switch`, and `tsc` gives
 * TS7030 (or TS2366, with a return type) at the head of the function around it. Keep the one
 * that names the kind.
 */
function once(app: Typed.App, found: readonly Tools.Found[]) {
  const heads = found
    .filter(({ rule }) => rule === "tinker/kind")
    .flatMap((kind) => {
      const head = headOf(app, kind);
      return head ? [head] : [];
    });
  const isHead = ({ path, line, rule }: Tools.Found) =>
    (rule === "TS7030" || rule === "TS2366") &&
    heads.some((head) => head.path === path && head.from <= line && line <= head.to);

  const seen = new Set<string>();
  return found.filter((item) => {
    const key = `${item.path}:${item.line}:${item.rule}:${item.what}`;
    if (isHead(item) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The app's tools at work. An answer waits for its tool to end; none when the app has no config. */
type Started = {
  tool: Check.Types;
  types: Thread.Started<"types"> | undefined;
  lint: Thread.Started<"config" | "lint"> | undefined;
};

function reportOf(
  app: Typed.App,
  sources: readonly Check.Source[],
  { tool, types: typed, lint: linted }: Started,
): Tools.Report {
  const ran: string[] = [];
  const skipped: string[] = [];
  const types: Tools.Found[] = [];
  const rules: Tools.Found[] = [];

  if (typed) {
    types.push(...typesIn(typesName[tool], typed.answer().types));
    ran.push(typesName[tool]);
  } else skipped.push(`${typesName[tool]} (no tsconfig.json)`);

  if (linted) {
    const { config, lint } = linted.answer();
    const off = offGates(config);
    const found = lintIn(app.root, lint);

    types.push(...found.types, ...sources.flatMap((source) => turnedOff(app, source)));
    rules.push(...found.rules);
    ran.push("lint");
    if (off.length) skipped.push(`gates not at error in the lint config (${off.join(", ")})`);
  } else skipped.push("lint (no vite.config)");

  return { types: once(app, types), rules, ran, skipped };
}

/**
 * Starts the types tool and the app's own lint, each where the app has its config: `tsconfig.json`
 * for the types, a `vite.config` for `vp lint`. The command has no config of its own for either.
 * Nothing starts when one of them is missing. They run side by side only in the order `together`,
 * else the lint starts when the types have ended (ADR 0233). The report waits for both.
 *
 * `sources` are the app files the rules read: a comment there that turns a gate off is a
 * `types` finding. `tool` is the types tool `tinker.json` names, `bun check` when it names none
 * (ADR 0241). With `tsrs`, lint runs on `tsrs-lint` too.
 *
 * @throws `MissingTool` when the config is there but the tool is not installed.
 * @throws `ToolFailed` from the report, when a tool fails and prints no finding.
 */
export function startTools(
  app: Typed.App,
  sources: readonly Check.Source[],
  { tool = "bun", order }: { tool?: Check.Types; order: Room.Order },
): () => Tools.Report {
  const { root, config } = app;
  const typed = existsSync(join(root, "tsconfig.json"))
    ? typesRun(root, tool, config.runExternalCode ?? false)
    : undefined;
  const linted = globSync(viteConfig, { cwd: root }).length ? lintRuns(root, tool) : undefined;

  const types = typed && started({ types: typed });
  const lint = linted && started(linted, order === "together" ? undefined : types);
  return () => reportOf(app, sources, { tool, types, lint });
}

/** A finding line of a stage from outside. A `tinker/` id is never a stage's own. */
const stageLine = /^(\S+):(\d+) (?!tinker\/)([\w-]+\/[\w-]+) (.+)$/;

/**
 * Run one stage from outside (ADR 0179): the command `tinker.json` names, in the app's folder,
 * with no argument. Status 0 is clean, whatever it said. Any other status gives the findings
 * it printed, one per line: `<path>:<line> <rule id> <what>`.
 *
 * @throws `MissingTool` when no `node_modules/.bin` holds the command.
 * @throws `ToolFailed` when it fails and names no finding of its own.
 */
export function runStage(root: string, name: string): Tools.Found[] {
  const bin = needed(root, name, "`stages` in tinker.json names it; add its package");
  const { status, stdout, output } = run(root, bin, []);
  if (status === 0) return [];

  const found = stdout.split("\n").flatMap((text) => {
    const match = stageLine.exec(text.trimEnd());
    if (!match) return [];
    const [, path = "", line = "1", rule = "", what = ""] = match;
    return [{ path, line: Number(line), rule, what }];
  });
  if (!found.length) raise("ToolFailed", { tool: name, output });
  return found;
}

/** The lines of a file the capsule writes: none when no test wrote one. */
const linesIn = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").split("\n") : []);

/**
 * Run the app's tests by its own command, in its folder. `TINKER_EXITS` names a new file: the
 * `exits` capsule of a test scope writes each exit it sees there, and the file goes after the
 * read. `TINKER_EFFECTS` names one beside it, for each run's exit and write set (ADR 0175), and
 * `TINKER_READS` one for each test's call and its reads (ADR 0176). A
 * page test leaves its exits in `pageExits`, which is emptied first, so an old run says
 * nothing. A red run names no exit and no write set: its tests are the finding.
 *
 * In a repo, `TINKER_TRACE` names one for what each test file reached: a green run keeps it for
 * `tinker pins` (ADR 0235).
 *
 * With `named`, what a build keeps, `TINKER_KEPT` names a file with that list: the capsule then
 * writes each answer that a new run did not give again (ADR 0220).
 */
export function runTests(
  root: string,
  command: string,
  declared: Exits.Exit[],
  named?: Named,
): Tools.Tested {
  const folder = mkdtempSync(join(tmpdir(), "tinker-exits-"));
  const file = join(folder, "exits.tsv");
  const written = join(folder, "effects.tsv");
  const read = join(folder, "reads.tsv");
  const wrong = join(folder, "kept.tsv");
  const list = join(folder, "kept.json");
  const trace = join(folder, "trace.tsv");
  const tree = treeOf(root);
  if (named) writeFileSync(list, JSON.stringify({ ...named, to: wrong } satisfies Kept));
  const env = {
    ...process.env,
    TINKER_EXITS: file,
    TINKER_EFFECTS: written,
    TINKER_READS: read,
    TINKER_KEPT: named && list,
    TINKER_TRACE: tree && trace,
  };
  rmSync(join(root, pageExits), { recursive: true, force: true });

  const start = now();
  const done = spawnSync(command, {
    cwd: root,
    env,
    shell: true,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const ms = now() - start;
  const output = saidBy(done);
  const passed = done.status === 0;
  const missed = passed ? unreached(root, file, declared) : [];
  const [effects, reads, kept] = [written, read, wrong].map((path) =>
    passed ? linesIn(path) : [],
  );
  if (passed) keepTrace(root, tree, ms, linesIn(trace));

  rmSync(folder, { recursive: true, force: true });
  return { status: done.status, output, unreached: missed, effects, reads, kept };
}

/** The build that sizes an entry: a plain module the package ships beside `dist`. */
const sizer = fileURLToPath(new URL("../budget/start.mjs", import.meta.url));

function isSize(value: unknown): value is Tools.Size {
  if (!isRecord(value) || typeof value.bytes !== "number") return false;
  const lists = Array.isArray(value.most) && Array.isArray(value.own) && Array.isArray(value.lazy);
  return lists && isRecord(value.importers);
}

/**
 * Build one entry with the app's own Vite config, in the runtime that runs the check, and
 * read its start size (ADR 0183). It writes no file of its own.
 *
 * @throws `MissingTool` when the app has no `vp`.
 * @throws `ToolFailed` when the build fails: its output says why.
 */
export function measure(root: string, entry: string): Tools.Size {
  needed(root, "vp", "tinker.json has a budget, or the app has cmds/index.html; add vite-plus");
  const { status, stdout, output } = run(root, process.execPath, [sizer, root, entry]);

  const size = parsed(stdout.trimEnd().split("\n").at(-1) ?? "");
  if (status !== 0 || !isSize(size)) raise("ToolFailed", { tool: `vite build ${entry}`, output });
  return size;
}
