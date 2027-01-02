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
import { factsOf, faultsIn } from "./reader";
import { sameIn } from "./same";
import type { Same } from "./same";
import { serveRowsIn } from "./serves";
import { straysIn } from "./strays";
import { hasKeys, readText, tableFacts, tablesOf } from "./tables";
import { tagNeeds, tagsMadeIn } from "./tag-needs";
import { dependsOf, usesOf } from "./uses";
import { viewsIn } from "./views";

export declare namespace Reading {
  /**
   * An operation as its file says it. Two of its needs hang on the whole app: `holds` are the
   * declarations that it takes a value from, a need when one is state, and `tags` the tags that
   * are one when the app binds them below the scope.
   */
  type Operation = Omit<Graph.Line, "parts"> & {
    holds: Code.Place[];
    tags: string[];
    tree?: Weight.Node[];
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
    /** The functions that are big enough to have a copy (ADR 0245). */
    same: Same.Place[];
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
    same: sameIn(file),
    tags: tagsMadeIn(file.source),
  };
}

function operationOf(
  checker: Typed.Checker,
  code: Code,
  operation: Exits.Operation,
  depends: readonly TsSymbol[],
): Reading.Operation {
  const { options: _options, run: _run, ...at } = operation;
  const { facts, tree } = factsOf(checker, operation, depends);
  const { needs, helpers, holds } = needsOf(checker, operation);
  const { steps, needs: ofSql } = tablesOf(checker, operation, helpers);
  const tags = tagNeeds(checker, operation, depends);

  return {
    ...at,
    faults: faultsIn(facts),
    reads: sorted(facts.reads),
    sql: readText(checker, steps),
    keyed: hasKeys(steps),
    writes: sorted(facts.writes),
    calls: sorted(facts.calls),
    uses: sorted(usesOf(checker, operation, depends)),
    needs: [...needs, ...ofSql, ...tags.sure],
    tables: sorted(tableFacts(steps)),
    holds: holds.map((node) => code.placeOf(node)),
    tags: tags.asked,
    tree,
  };
}
