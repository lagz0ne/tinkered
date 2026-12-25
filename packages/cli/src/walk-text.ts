import type { Walk } from "./walk/run";

export declare namespace WalkText {
  /** What a walk found, with no way to ask for more: plain data. */
  type Found = Omit<Walk.Found, "atOnce">;
  /** What two calls at once gave: each cause, and how many pairs ran. */
  type Tried = { causes: string[]; pairs: number };
}

/** What to do about each kind of finding: the word before its first colon says the kind. */
const fixes: Readonly<Record<string, string>> = {
  threw: "refuse that input in the schema, or answer with a `kind`",
  "says no but writes": "put the check and the write in one transaction",
  "touches a row it does not name": "look for a lost `where`, or name the link in `links`",
  "names one row and changes another": "look for a wrong column in the `where`",
  "changes a row of others": "look for a lost `where`",
  "answers another thing beside others": "look for a read with no `where`, or with no `order by`",
  "leaves other rows beside others": "look for a read with no `where`, or with no `order by`",
  always: "fix the last call: after it, the rule does not hold",
  model: "fix the operation, or the model when the model is wrong",
};

const fixesAtOnce: Readonly<Record<string, string>> = {
  mixed: "read with a lock, or put the condition in the `where` of the write",
  threw: "lock the rows first, or answer with a `kind`",
  stuck: "take the locks in one order in both calls",
};

const withFix = (all: Readonly<Record<string, string>>) => (text: string) =>
  `${text}\n  fix: ${all[text.slice(0, text.indexOf(":"))]}\n`;

const counted = (count: number, name: string) =>
  `${count.toLocaleString("en")} ${name}${count === 1 ? "" : "s"}`;

/** The operation of a line of `never`, which also holds an answer it gave. */
const nameOf = (line: string) => line.slice(0, line.indexOf(":"));

/** The findings, then what no rule could see, then the one line that says how it ended. */
export function walkText(
  { broken, never, empty, states, calls }: WalkText.Found,
  tried?: WalkText.Tried,
) {
  const findings = [
    ...broken.map(withFix(fixes)),
    ...(tried?.causes ?? []).map(withFix(fixesAtOnce)),
  ];
  const blind = [
    ...(never.length ? [`changed nothing: ${never.map(nameOf).join(", ")}`] : []),
    ...(empty.length ? [`no row in any state: ${empty.join(", ")}`] : []),
  ];
  const did = [
    counted(states, "state"),
    counted(calls, "call"),
    ...(tried ? [counted(tried.pairs, "pair")] : []),
  ].join(", ");
  const end = findings.length
    ? `${counted(findings.length, "finding")}, ${did}. Fix each, then run it again.\nmore: tinker skill load @tinkered/cli#walk`
    : `OK, ${did}`;
  return [...findings, ...(blind.length ? [...blind, ""] : []), `tinker walk: ${end}`, ""].join(
    "\n",
  );
}
