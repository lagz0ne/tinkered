import type { Node } from "typescript-api/ast";
import { isCallExpression } from "typescript-api/ast/is";
import type { Project, Symbol as TsSymbol } from "typescript-api/sync";

import { readOperations } from "@/exits";
import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import type { Kept } from "@/kept";
import { marksIn } from "@/marks";
import { findModuleState } from "@/module-state";
import { findSpreads } from "@/spread";
import type { Tools } from "@/tools";
import { checkerOf } from "@/typed";
import type { Typed } from "@/typed";
import { findWatches } from "@/watch";
import type { Weight } from "@/weight";

import { capsuleRowsIn } from "./capsules";
import type { Code } from "./code";
import { sorted } from "./file";
import { hookRowsIn } from "./hooks";
import { needsOf } from "./needs";
import { factsOf, faultsIn, functionOf } from "./reader";
import { serveRowsIn } from "./serves";
import { straysIn } from "./strays";
import { hasKeys, readText, sqlNeeds, tableFacts, tablesOf } from "./tables";
import type { Tables } from "./tables";
import { tagNeeds, tagsMadeIn } from "./tag-needs";
import { dependsOf, usesOf } from "./uses";
import { viewsIn } from "./views";

export declare namespace Reading {
  /** One thing a statement does to a table, with the place of its call. */
  type Step = Omit<Tables.Step, "at"> & { at: Code.Place };

  /**
   * The code of an operation that a walk of its call needs, by its places: its `options`, the
   * function `fn` of its `run`, its calls of others, and its statements. `beside` are the
   * statements of the plain functions it calls: the walk does not follow those.
   */
  type Script = {
    options: Code.Place;
    fn?: Code.Place;
    sites: { at: Code.Place; label: string; isCall: boolean }[];
    steps: Step[];
    beside: Step[];
  };

  /**
   * An operation as its file says it. Two of its needs hang on the whole app: `holds` are the
   * declarations that it takes a value from, a need when one is state, and `tags` the tags that
   * are one when the app binds them below the scope.
   */
  type Operation = Omit<Graph.Line, "parts"> & {
    holds: Code.Place[];
    tags: string[];
    tree?: Weight.Node[];
    script: Script;
  };

  /** What the graph has of one file, by its code and by what it imports. */
  type Own = {
    ops: Operation[];
    views: Graph.Row[];
    capsules: Graph.Row[];
    hooks: Graph.Row[];
    serves: Graph.Row[];
    marks: Graph.Row[];
    strays: Graph.Row[];
    found: Tools.Found[];
    /** The names of the tags that the file makes. */
    tags: string[];
  };
}

/** Reads each file that has no facts from the last run, and gives the checker for what is left. */
export function readFiles(app: Typed.App, project: Project, code: Code, kept: Kept) {
  const files = kept.paths.flatMap((path) => {
    const source = kept.of(path).own ? undefined : code.sourceAt(path);
    return source ? [{ path, source }] : [];
  });
  const checker = checkerOf(
    app,
    project,
    code.trace,
    files.map(({ source }) => source),
  );
  const operations = readOperations(checker, files);
  checker.askTypes(operations.map(({ run }) => run));
  const depends = checker.inRounds(operations, dependsOf);
  const all = operations.map((operation, at) => ({ operation, depends: depends[at] ?? [] }));

  for (const file of files) {
    const here = all.filter(({ operation }) => operation.path === file.path);
    const from = new Set([file.path]);
    const own = code.trace.of(from, () => ({
      ops: here.map((each) => operationOf(checker, code, each.operation, each.depends)),
      strays: straysIn(
        checker,
        file,
        here.map(({ operation }) => operation),
      ),
      ...rowsOf(app, checker, file),
    }));
    kept.of(file.path).own = { of: own, files: from };
  }
  return checker;
}

function rowsOf({ root }: Typed.App, checker: Typed.Checker, file: Exits.File) {
  return {
    views: viewsIn(checker, file),
    capsules: capsuleRowsIn(checker, file),
    hooks: hookRowsIn(checker, file),
    serves: serveRowsIn(checker, file),
    marks: marksIn(checker, root, file),
    found: [findWatches, findSpreads, findModuleState].flatMap((find) => find(checker, [file])),
    tags: tagsMadeIn(file.source),
  };
}

/** Whether a statement is in the code of a run itself, not in a plain function that it calls. */
const isIn = (run: Node, { at }: Tables.Step) =>
  at.getSourceFile() === run.getSourceFile() && at.pos >= run.pos && at.end <= run.end;

function operationOf(
  checker: Typed.Checker,
  code: Code,
  operation: Exits.Operation,
  depends: readonly TsSymbol[],
): Reading.Operation {
  const { options, run, ...at } = operation;
  const { facts, tree, sites } = factsOf(checker, operation, depends);
  const { needs, helpers, holds } = needsOf(checker, operation);
  const steps = tablesOf(checker, operation, helpers);
  const tags = tagNeeds(checker, operation, depends);

  const placed = (some: Tables.Step[]) =>
    some.map((step) => ({ ...step, at: code.placeOf(step.at) }));
  const fn = functionOf(run);
  return {
    ...at,
    faults: faultsIn(facts),
    reads: sorted(facts.reads),
    sql: readText(checker, steps),
    keyed: hasKeys(steps),
    writes: sorted(facts.writes),
    calls: sorted(facts.calls),
    uses: sorted(usesOf(checker, operation, depends)),
    needs: [...needs, ...sqlNeeds(checker, steps), ...tags.sure],
    tables: sorted(tableFacts(steps)),
    holds: holds.map((node) => code.placeOf(node)),
    tags: tags.asked,
    tree,
    script: {
      options: code.placeOf(options),
      fn: fn && code.placeOf(fn),
      sites: [...sites].map(([site, label]) => ({
        at: code.placeOf(site),
        label,
        isCall: isCallExpression(site),
      })),
      steps: placed(steps.filter((step) => isIn(run, step))),
      beside: placed(steps.filter((step) => !isIn(run, step))),
    },
  };
}
