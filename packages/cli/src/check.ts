import { globSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";

import { findBarrel } from "./barrel";
import { configName } from "./config";
import { raise } from "./errors";
import { appCode } from "./exits";
import { applyGaps } from "./gaps";
import { findLink } from "./link";
import { findModule } from "./module";
import { findPage } from "./page";
import { findPlain, readFiles } from "./plain";
import type { own } from "./rules";
import { withTypes } from "./typed";
import type { Typed } from "./typed";

export declare namespace Check {
  /** A rule id, as the skills name it (ADR 0143 decision 4). */
  type Rule = (typeof own)[number];
  /** One file of the app: its path from the app root, with `/`, and its text. */
  type Source = { path: string; text: string };
  /** One broken rule at one line. `what` names the thing found there. */
  type Finding = { path: string; line: number; rule: Rule; what: string };
  /**
   * Functions that may stay plain, by file and then by name. Each value is the reason: an
   * entry contract runs before any scope exists, so it cannot be an operation.
   */
  type Entries = Readonly<Record<string, Readonly<Record<string, string>>>>;
  /**
   * A graph rule (ADR 0167, amended): each operation that writes a cell `writes` matches, or
   * uses a resource `uses` matches, must reach `calls` through its calls, directly or through
   * the ops it calls. A rule has one of the two. In a pattern, a `*` part stands for one label
   * part or more. `except` maps an operation to its reason.
   */
  type GraphRule = ({ writes: string } | { uses: string }) & {
    calls: string;
    except?: Readonly<Record<string, string>>;
  };
  /** The app's `tinker.json`. Every key may be absent. */
  type Config = {
    plain?: { entries?: Entries };
    /**
     * `files` are the globs of the page's files (default: all of `src/`, less `.server.`
     * files). `skip` takes files out again: a glob, and the reason as its value.
     */
    page?: { files?: readonly string[]; skip?: Readonly<Record<string, string>> };
    /**
     * The app's gaps doc, from the root. A finding marked `// tinker-gap: G<n>` on the line
     * above is allowed while row `G<n>` of that doc is open and within its count.
     */
    gaps?: string;
    /**
     * The command that runs the app's tests, as a shell line. With it, the tests are a stage of
     * the check, and each exit an operation declares must be reached by a test (ADR 0159).
     */
    tests?: string;
    /**
     * `rules` are what the `graph` stage tests the code's graph against (ADR 0167). `pure` names
     * the packages whose calls only make a value, each with its reason: without it, an answer
     * that ran a package is not kept (ADR 0218). `states: false` leaves the state and lock lines
     * out of `tinker.graph`, and saves the time they take (ADR 0238).
     */
    graph?: {
      rules?: readonly GraphRule[];
      pure?: Readonly<Record<string, string>>;
      states?: boolean;
    };
    /**
     * The stages from outside (ADR 0179): each name is a command in `node_modules/.bin`. The
     * check starts them in this order, once each of its own stages is clean.
     */
    stages?: readonly string[];
    /**
     * The types engine (ADR 0190): `tsc` (the default) or `tsrs`. `tsrs` swaps all three
     * type users: the `types` stage runs the app's `tsrs` bin, lint runs its `tsrs-lint`,
     * and the graph reads the app's `tsrs/sync`. Each gives the same findings.
     */
    types?: Types;
    /**
     * Lets the types engine run the content mappers `tsconfig.json` lists (ADR 0216), such as
     * Reylo's for `.sql` files: the `types` stage passes `--runExternalCode`, and the graph
     * opens TS 7 with `runExternalCode`. A mapper is a program the app installs, so the app
     * turns this on in its own file; the check never infers it from `tsconfig.json`.
     */
    runExternalCode?: boolean;
    /**
     * What `tinker build` makes (ADR 0220): `server` is the server's entry, then its workers;
     * `page` is the page's `.html`, left out when there is no page; `plugins` are files with the
     * app's own Bun plugins, each its default export. `aot`: the server is machine code (ADR 0236).
     */
    build?: {
      server: readonly string[];
      page?: string;
      plugins?: readonly string[];
      aot?: boolean;
    };
    /**
     * The files that start the app, as globs from the root: its commands, its page and its workers.
     * With them, the check warns about a unit that none of them reaches (ADR 0237).
     */
    entries?: readonly string[];
    /** The file that opens the app for `tinker walk` (ADR 0231). */
    walk?: string;
    /**
     * The start-size budgets (ADR 0183): an entry file from the root, its limit as `"<n> KB"`,
     * and the reason for that number. An `.html` entry is a page, a `.ts` one a cmd.
     */
    budgets?: Readonly<Record<string, Budget>>;
    /** The limits the check warns over (ADR 0223). A warning never fails it. */
    limits?: Limits;
  };
  /**
   * `complexity` is the most an operation's own complexity may be (default 15). `copies` is the
   * most operations that may have the same part of a tree (default 2). `repeats` is the most
   * operations that may ask for the same work in one call (default 2).
   */
  type Limits = {
    complexity?: { max: number };
    copies?: { max: number };
    repeats?: { max: number };
  };
  /** The tool of the `types` stage (ADR 0190). */
  type Types = "tsc" | "tsrs";
  /** One entry's limit, as `"170 KB"`, and why the app holds it there. */
  type Budget = { limit: string; reason: string };
  /** One row of the gaps doc: its id, whether it is open, its count, and its marked lines. */
  type Gap = { gap: string; open: boolean; lines: number; marked: number };
  /** `files` counts every file read. Findings are in path order, then line order. */
  type Report = { files: number; findings: Finding[]; gaps: Gap[] };
}

/** The app code the plain-function check reads. */
const appFiles = "{src,cmds,tinker}/**/*.{ts,tsx,mts,cts}";

/** A declaration file holds no code. */
const appFile = /(?<!\.d)\.[mc]?tsx?$/;

/** Where a page's files are when the app's config does not say. */
const pageFiles = ["src/**"];

/** A page file by its ending; a `.server.` file never reaches the page. */
const pageFile = /(?<!\.server|\.d)\.[mc]?[jt]sx?$/;

/** The files a glob names that `keep` accepts: a glob may also name a folder. */
function sourcesOf(root: string, pattern: string, keep: RegExp): Check.Source[] {
  return globSync(pattern, { cwd: root })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => keep.test(path) && !path.includes("node_modules/"))
    .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
}

function pageSources(root: string, { files = pageFiles, skip = {} }: Check.Config["page"] & {}) {
  const skips = Object.keys(skip);
  const paths = new Map<string, Check.Source>();

  for (const source of files.flatMap((glob) => sourcesOf(root, glob, pageFile))) {
    if (skips.some((glob) => matchesGlob(source.path, glob))) continue;
    paths.set(source.path, source);
  }
  return [...paths.values()];
}

/** The gaps doc the config names; a missing doc stops the run like a bad config. */
function gapsDoc(root: string, path: string): Check.Source {
  if (!globSync(path, { cwd: root }).length) {
    return raise("BadConfig", { path: configName, reason: `the gaps doc ${path} does not exist` });
  }
  return { path, text: readFileSync(join(root, path), "utf8") };
}

/**
 * The app's files and what Tinker's rules find in them, before the gap rule allows any. `doc`
 * is the gaps doc, when the config names one. `files` are the parsed code files, for the
 * budget's facts (ADR 0199).
 *
 * @throws `BadConfig` when the gaps doc `tinker.json` names does not exist.
 */
export function readApp(app: Typed.App) {
  const { root, config } = app;
  const code = sourcesOf(root, appFiles, appFile);
  const page = pageSources(root, config.page ?? {});
  const files = readFiles(app, code, config.plain?.entries ?? {});

  const found = [
    ...findPlain(files),
    ...findModule(files),
    ...page.flatMap((source) => findPage(app, source)),
    ...page.filter(({ path }) => path.endsWith("x")).flatMap((source) => findLink(app, source)),
    ...code.filter(({ path }) => appCode.test(path)).flatMap((source) => findBarrel(app, source)),
  ];
  const sources = [...new Map([...code, ...page].map((source) => [source.path, source])).values()];
  return {
    sources,
    files,
    found,
    ...(config.gaps ? { doc: gapsDoc(root, config.gaps) } : {}),
    ...(config.tests ? { tests: config.tests } : {}),
    graphRules: config.graph?.rules ?? [],
    outside: config.stages,
    typesTool: config.types,
    budgets: config.budgets,
    limits: config.limits,
  };
}

/**
 * Read the app at `root` and answer every broken rule. It runs no app code. It reads types
 * through the engine's own process (TS 7, or the app's `tsrs`), which it starts and closes. A
 * `tinker.json` at the root holds the app's own exceptions.
 *
 * @throws `BadConfig` when that file is not the shape `Check.Config` names.
 * @throws `MissingTool` when that file names `tsrs` and the app has no `tsrs`.
 * @throws `NeedsNode` under Bun on Windows, before any work (ADR 0220).
 */
export function check(root: string): Check.Report {
  const { sources, found, doc } = withTypes(root, readApp);
  const { findings, gaps } = doc ? applyGaps(found, sources, doc) : { findings: found, gaps: [] };

  findings.sort(
    (a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.rule.localeCompare(b.rule),
  );
  return { files: sources.length, findings, gaps };
}
