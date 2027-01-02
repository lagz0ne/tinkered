import type { Graph } from "@/graph";

/** The app's committed graph, at its root (ADR 0161). */
export const graphFile = "tinker.graph";

/**
 * The line shape `graphText` writes. A change to the shape raises it (as npm's
 * `lockfileVersion`), so a file an older CLI wrote is one finding, not one per line (#68).
 */
export const graphFormat = 8;

/** The first line of `tinker.graph`. A file with none is format 1: before the line, 0.34.12. */
const formatLine = `# ${graphFile} ${graphFormat}`;

/** The mark of a fact the graph could not see: never a guess at the fact. */
export const unseen = "?";

export const sorted = (items: Iterable<string>) => [...items].sort();

/** A part of a line: its name, then its items, already sorted. */
export const listed = (name: string, items: readonly string[]) => `${name}{${items.join(",")}}`;

/** A row as the file holds it: its label, then its parts. */
export const lineText = ({ label, parts }: Pick<Graph.Row, "label" | "parts">) =>
  [label, ...parts].join(" ");

/** The graph as `tinker graph` prints it: one line per row, and an end of line after each. */
export function graphText(rows: Graph.Row[]) {
  return rows.map((row) => `${lineText(row)}\n`).join("");
}

/** The graph as `tinker.graph` holds it: the format line, then the graph. */
export function graphFileText(rows: Graph.Row[]) {
  return `${formatLine}\n${graphText(rows)}`;
}

/** The format a file says on its first line; 1 when it says none. */
export function formatOf(text: string) {
  return Number(/^# tinker\.graph (\d+)/.exec(text)?.[1] ?? 1);
}

/**
 * A name of two words: a view's, a hook's or an address's, `view`, `hook` or `serve` then a
 * `<where>#<name>` word; an outside line's, `outside` then a folder; or a capsule line's,
 * `capsule` then its name. An op may be labelled with one of these words: its second word is a
 * part, with a `{`.
 */
const twoWords = /^(?:(?:view|hook|serve) [^ ]*#|(?:outside|capsule) [^ {]+ )/;

/**
 * A mark line: `mark`, a unit's label, then a `<where>#<name>` word (ADR 0178). The whole line
 * is its label. An op labelled `mark` has `exits{…}` as its second word.
 */
const markLabel = /^mark [^ {]+ [^ {]*#/;

/**
 * A copy line: `copy`, a tree shape, then ops (ADR 0186); a twice line: `twice`, an address, an
 * op, then who calls it; a same line: `same`, a name of the code, then its places (ADR 0245).
 * The whole line is its label. An op labelled `copy`, `twice` or `same` has `exits{…}` as its
 * second word.
 */
const copyLabel = /^(?:copy|twice|same|near) (?!exits\{)/;

/** The words of a line: split at each space outside `{…}`, so `tree{if(a b)}` is one word. */
function wordsOf(line: string) {
  const words = [""];
  let depth = 0;
  for (const char of line) {
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (char === " " && depth === 0) words.push("");
    else words[words.length - 1] += char;
  }
  return words;
}

/**
 * Each line of the committed file by its label, and its line number: a view's, a hook's, an
 * address's, a capsule's or an outside line's label is its first two words; a mark's or a copy's is the whole line. A line may end in `\r`: a checkout on Windows can give the file those ends.
 */
export function linesIn(text: string) {
  const rows = text.split("\n").flatMap((row, index) => {
    const clean = row.trim();
    const whole = markLabel.test(clean) || copyLabel.test(clean);
    const words = whole ? [clean] : wordsOf(clean);
    const label = words.splice(0, twoWords.test(clean) ? 2 : 1).join(" ");
    return label && !label.startsWith("#") ? [{ label, line: index + 1, parts: words }] : [];
  });
  return new Map(apart(rows).map(({ label, line, parts }) => [label, { line, parts }]));
}

/**
 * Each row, but a row whose label shows more than once is labelled by its whole line, with no
 * parts, as a mark or a copy line is. Two capsules may share a written label; the graph cannot
 * see the order of `capsules`, so it cannot give the index Core gives (ADR 0187 As built).
 */
export function apart<Row extends { label: string; parts: string[] }>(rows: Row[]) {
  const count = new Map<string, number>();
  for (const { label } of rows) count.set(label, (count.get(label) ?? 0) + 1);

  return rows.map((row) =>
    count.get(row.label) === 1 ? row : { ...row, label: lineText(row), parts: [] },
  );
}
