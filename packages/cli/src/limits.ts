import type { Check } from "./check";
import type { Graph } from "./graph";
import type { Unused } from "./graph/unused";

export declare namespace Limits {
  /**
   * A number of the graph over the app's limit (ADR 0223), at its operation: for a copy, the
   * first operation that has it. Or a unit that no entry reaches (ADR 0237). It is no finding, so
   * it changes no exit status.
   */
  type Warning = {
    path: string;
    line: number;
    rule: "tinker/complexity" | "tinker/copy" | "tinker/same" | "tinker/repeat" | "tinker/unused";
    what: string;
  };
}

/** Sonar's bar for one function (rule S3776). */
const complexityMax = 15;

/** The rule of three: two copies may stand, the third is one too many. */
const copiesMax = 2;

/** The same rule for one call: a third operation that asks for the same work. */
const repeatsMax = 2;

/** A long list of old code is noise in each run: `--json` holds every warning. */
const shown = 5;

/** The operations a line names before `<n> more`. */
const shownNames = 3;

const rules: readonly { rule: Limits.Warning["rule"]; fix: string }[] = [
  { rule: "tinker/complexity", fix: "move a part of the run to an operation of its own" },
  { rule: "tinker/copy", fix: "move the shared part to one operation that each of them calls" },
  { rule: "tinker/same", fix: "keep one of them, and use it in each place" },
  { rule: "tinker/repeat", fix: "run it once in the call, and pass its answer on" },
  {
    rule: "tinker/unused",
    fix: "delete it, or name the file that starts it in `entries`",
  },
];

/** An op's own complexity: none when the graph cannot see its `run`. */
const ownOf = ({ parts }: Graph.Line) =>
  parts.flatMap((part) => /^own\{(\d+)\}$/.exec(part)?.[1] ?? []).map(Number);

function complexityOver(ops: readonly Graph.Line[], max: number): Limits.Warning[] {
  return ops
    .flatMap((op) => ownOf(op).map((own) => ({ op, own })))
    .filter(({ own }) => own > max)
    .sort((a, b) => b.own - a.own)
    .map(({ op: { path, line, label }, own }) => ({
      path,
      line,
      rule: "tinker/complexity",
      what: `${label} has complexity ${own}, over ${max}`,
    }));
}

/** A copy line's parts: the shape is one node with its children in `( )`, then come the ops. */
function copyIn(label: string) {
  const end = label.lastIndexOf(") ") + 1;
  return {
    shape: label.slice("copy ".length, end),
    names: [...new Set(label.slice(end + 1).split(" "))],
  };
}

/** Up to 3 names, then how many more: `a, b, c, 2 more`. */
function namesText(names: readonly string[]) {
  const more = names.length - shownNames;
  return [...names.slice(0, shownNames), ...(more > 0 ? [`${more} more`] : [])].join(", ");
}

/** The copies in more than `max` operations. One op twice is one operation. */
function copiesOver(
  { ops, copies }: Pick<Graph.Of, "ops" | "copies">,
  max: number,
): Limits.Warning[] {
  return copies
    .map(({ label }) => copyIn(label))
    .filter(({ names }) => names.length > max)
    .sort((a, b) => b.names.length - a.names.length)
    .flatMap(({ shape, names }) =>
      ops
        .filter(({ label }) => label === names[0])
        .map(({ path, line }) => ({
          path,
          line,
          rule: "tinker/copy" as const,
          what: `${names.length} operations have ${shape}, over ${max}: ${namesText(names)}`,
        })),
    );
}

/** The functions in more than `max` places: the biggest first. */
function sameOver({ same }: Pick<Graph.Of, "same">, max: number): Limits.Warning[] {
  return same
    .filter(({ places }) => places.length > max)
    .sort((a, b) => b.size - a.size)
    .map(({ path, line, places }) => ({
      path,
      line,
      rule: "tinker/same",
      what: `${places.length} functions have the same code, over ${max}: ${namesText(places)}`,
    }));
}

/** A twice line's parts: `twice`, the address, the operation, then `by{…}`, who calls it. */
function repeatIn(label: string) {
  const [, address = "", name = "", by = ""] = label.split(" ");
  return { address, name, callers: by.slice("by{".length, -1).split(",") };
}

/** The work that more than `max` operations below one address ask for. */
function repeatsOver(
  { ops, twice }: Pick<Graph.Of, "ops" | "twice">,
  max: number,
): Limits.Warning[] {
  return twice
    .map(({ label }) => repeatIn(label))
    .filter(({ callers }) => callers.length > max)
    .sort((a, b) => b.callers.length - a.callers.length)
    .flatMap(({ address, name, callers }) =>
      ops
        .filter(({ label }) => label === name)
        .map(({ path, line }) => ({
          path,
          line,
          rule: "tinker/repeat" as const,
          what: `a call of ${address} may run ${name} from ${callers.length} operations, over ${max}: ${namesText(callers)}`,
        })),
    );
}

/** Who uses a unit that no entry reaches: `nothing`, or `only tests/doors.test.ts`. */
function unusedText({ label, by, isWritten }: Unused.Row) {
  const who = by.length ? `only ${namesText(by)}` : "nothing";
  const verb = isWritten ? "read" : "use";
  return `${label}: ${isWritten ? "written, and " : ""}${who} ${verb}${by.length > 1 ? "" : "s"} it`;
}

/** What the graph holds over the app's limits, each rule's biggest first (ADR 0223). */
export function warningsOf(
  graph: Pick<Graph.Of, "ops" | "copies" | "same" | "twice" | "unused">,
  { complexity, copies, repeats }: Check.Limits = {},
): Limits.Warning[] {
  const most = copies?.max ?? copiesMax;

  return [
    ...complexityOver(graph.ops, complexity?.max ?? complexityMax),
    ...copiesOver(graph, most),
    ...sameOver(graph, most),
    ...repeatsOver(graph, repeats?.max ?? repeatsMax),
    ...graph.unused.map((row) => ({
      path: row.path,
      line: row.line,
      rule: "tinker/unused" as const,
      what: unusedText(row),
    })),
  ];
}

/** The warnings as the check prints them: each rule's biggest, how many more, and its fix. */
export function warningsText(warnings: readonly Limits.Warning[]): string[] {
  if (!warnings.length) return [];
  const blocks = rules.flatMap(({ rule, fix }) => {
    const over = warnings.filter((warning) => warning.rule === rule);
    const more = over.length - shown;
    if (!over.length) return [];
    return [
      ...over.slice(0, shown).map(({ path, line, what }) => `${path}:${line} ${rule} ${what}`),
      ...(more > 0 ? [`  ${more} more: \`tinker check --json\` lists them`] : []),
      `  fix: ${fix}`,
    ];
  });
  return [`warnings: ${warnings.length} (they do not fail the check)`, ...blocks];
}
