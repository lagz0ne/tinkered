import { unseen } from "./file";

export declare namespace Sql {
  /** What one SQL text does to a table: `read`, `put` (an insert), `set` or `drop` (a delete). */
  type Verb = "read" | "put" | "set" | "drop";
  /** One such thing, in the order of the text. */
  type Touch = { verb: Verb; table: string; columns: string[] };
}

/** One piece of SQL text: a word, a name in quotes, a text in quotes, or one other character. */
type Token = { kind: "word" | "name" | "text" | "mark"; text: string };

/** A bracket that is open: what the words in it mean. */
type Group = {
  /** Its `from` names tables: it holds a query, not the arguments of `extract(… from …)`. */
  isQuery: boolean;
  /** A comma here starts one more table. */
  inFrom: boolean;
  /** It started with `with`, so a statement may start after a `)`. */
  hasWith: boolean;
  /** Its `with` is recursive: a name in its own query is that query, not a table. */
  isRecursive: boolean;
  /** The `with` name this bracket is the query of: in it, that name is the real table. */
  own: string | undefined;
};

const pieces =
  /--[^\n]*|\be'(?:[^'\\]|\\.|'')*'|\/\*[\s\S]*?\*\/|\$(\w*)\$[\s\S]*?\$\1\$|[$:@][\p{L}_][\p{L}\p{N}_]*|'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[\w+\]|[\p{L}\p{N}_?]+|\S/giu;

/** A name as the graph spells it: SQL reads `Task` and `task` as one table. */
export const nameOf = (word = "") => word.replaceAll(/["'`[\]]/g, "").toLowerCase();

function tokenOf(text: string): Token[] {
  if (text.startsWith("--") || text.startsWith("/*")) return [];
  if (/^(?:e?'|\$\w*\$)/i.test(text)) return [{ kind: "text", text }];
  if (/^["`[]./.test(text)) return [{ kind: "name", text }];
  return [{ kind: /^[\p{L}\p{N}_?]/u.test(text) ? "word" : "mark", text }];
}

const tokensOf = (sql: string) => [...sql.matchAll(pieces)].flatMap(([text]) => tokenOf(text));

/** The words that end a list of tables: a comma after one of them starts no table. */
const ends = new Set(
  "where group order limit having union intersect except returning set values window for do conflict fetch offset".split(
    " ",
  ),
);

/** How a bracket changes the depth of what follows it. */
const nesting = new Map([
  ["(", 1],
  [")", -1],
]);

/** The words that end the `set` list of an update. */
const endsSet = (word: string) => word === ";" || word === "from" || ends.has(word);

/** The words before a table's name that are no part of it. */
const fillers = new Set(
  "only lateral table if exists into from ignore or replace abort".split(" "),
);

/** Statements that may do anything: the text does not say what. */
const opaque = new Set("call do execute refresh load attach detach".split(" "));

/** The words after which a statement starts, as it does at the start of a text. */
const before = new Set(["", ";", "(", ")", "explain", "analyze"]);

class Reader {
  touches: Sql.Touch[] = [];
  private at = 0;
  private readonly tokens: readonly Token[];
  private readonly names = new Set<string>();
  private groups: Group[] = [];

  constructor(sql: string) {
    this.tokens = tokensOf(sql);
  }

  read() {
    this.open(undefined);
    for (; this.at < this.tokens.length; this.at += 1) this.step(this.word(this.at));
    return this.touches;
  }

  /** The word at a place, in lower case; a name or a text in quotes is no word. */
  private word(at: number) {
    const token = this.tokens[at];
    return token && token.kind !== "name" && token.kind !== "text" ? token.text.toLowerCase() : "";
  }

  private get group() {
    return this.groups[this.groups.length - 1]!;
  }

  private open(own: string | undefined, isQuery = true) {
    this.groups.push({ isQuery, inFrom: false, hasWith: false, isRecursive: false, own });
  }

  /** What a word or a mark does, where one does a thing of its own. */
  private readonly steps = new Map<string, () => void>([
    ["(", () => this.bracket()],
    [")", () => this.close()],
    [";", () => this.restart()],
    ["with", () => this.withNames()],
    [",", () => this.group.inFrom && this.table("read")],
    ["join", () => this.table("read")],
    ["using", () => this.nameAt(this.at + 1) && this.list()],
    ["from", () => this.isTableFrom() && this.list()],
  ]);

  private step(word: string) {
    const own = this.steps.get(word);
    if (own) return own();
    if (ends.has(word)) this.group.inFrom = false;
    if (this.isStart()) this.statement(word);
  }

  private close() {
    if (this.groups.length > 1) this.groups.pop();
  }

  private restart() {
    this.names.clear();
    this.groups = [];
    this.open(undefined);
  }

  /** Whether a statement may start here: after `with … (…)` too, but after no other bracket. */
  private isStart() {
    const last = this.at ? this.word(this.at - 1) || "name" : "";
    return before.has(last) && (last !== ")" || this.group.hasWith);
  }

  private bracket() {
    const first = this.word(this.at + 1);
    const isQuery = /^(?:select|with|values|insert|update|delete|table|\()$/.test(first);
    const isList = this.group.inFrom && /^(?:from|join|,|lateral)$/.test(this.word(this.at - 1));
    this.open(this.namedHere(), isQuery || isList);
    if (isList && !isQuery) this.list();
  }

  /** The `with` name whose query opens here: `name (a, b) as not materialized (`. */
  private namedHere() {
    if (!this.group.hasWith) return undefined;
    let at = this.at - 1;
    while (/^(?:not|materialized)$/.test(this.word(at))) at -= 1;
    if (this.word(at) !== "as") return undefined;

    const name = nameOf(this.tokens[this.beforeBracket(at - 1)]?.text);
    this.names.add(name);
    return this.group.isRecursive ? undefined : name;
  }

  /** The place before `(a, b)` when a bracket ends at a place, else the place. */
  private beforeBracket(end: number) {
    if (this.word(end) !== ")") return end;
    let at = end;
    while (at > 0 && this.word(at) !== "(") at -= 1;
    return at - 1;
  }

  private withNames() {
    const isRecursive = this.word(this.at + 1) === "recursive";
    const after = this.word(this.at + (isRecursive ? 3 : 2));
    if (after !== "as" && after !== "(") return;
    this.group.hasWith = true;
    this.group.isRecursive = isRecursive;
  }

  /** `is distinct from b` compares; `extract(year from at)` takes a part. */
  private isTableFrom() {
    const isCompare =
      this.word(this.at - 1) === "distinct" && /^(?:is|not)$/.test(this.word(this.at - 2));
    return this.group.isQuery && !isCompare;
  }

  private list() {
    this.group.inFrom = true;
    this.table("read");
  }

  /** The name at a place, the last part of `public.teams`, and where it ends. */
  private nameAt(from: number) {
    let at = from;
    while (fillers.has(this.word(at))) at += 1;
    if (!this.isName(at)) return undefined;
    while (this.word(at + 1) === "." && this.isName(at + 2)) at += 2;
    return { name: nameOf(this.tokens[at]!.text), at };
  }

  private isName(at: number) {
    const token = this.tokens[at];
    return token !== undefined && token.kind !== "mark";
  }

  /**
   * The table named next, and what is done to it. A name with a bracket after it is a function. A
   * name `with` makes is read as what it makes; a write is always of the table.
   */
  private table(verb: Sql.Verb, columns: string[] = []) {
    const found = this.nameAt(this.at + 1);
    if (!found) return;

    const isCall = verb === "read" && this.word(found.at + 1) === "(";
    const { name } = found;
    const isMade = this.names.has(name) && !this.groups.some(({ own }) => own === name);
    this.at = found.at;
    if (!isCall && !(verb === "read" && isMade)) this.touches.push({ verb, table: name, columns });
  }

  /** The statements that may be a part of another one. */
  private readonly changes = new Map<string, () => void>([
    ["insert", () => this.into(["put"])],
    ["replace", () => this.into(["put"])],
    ["merge", () => this.into(["put", "set", "drop"])],
    ["delete", () => this.table("drop")],
    ["update", () => this.table("set", this.columns())],
    ["table", () => this.table("read")],
  ]);

  /** The statements that stand alone. */
  private readonly alone = new Map<string, () => void>([
    ["alter", () => this.word(this.at + 1) === "table" && this.table("set")],
    ["drop", () => this.word(this.at + 1) === "table" && this.drops()],
    ["truncate", () => this.drops()],
    ["copy", () => this.copies()],
  ]);

  private statement(word: string) {
    const change = this.changes.get(word);
    if (change) return change();
    if (this.groups.length > 1 || this.group.hasWith) return;
    if (opaque.has(word)) this.any();
    else this.alone.get(word)?.();
  }

  private drops() {
    this.table("drop");
    while (this.word(this.at + 1) === ",") {
      this.at += 1;
      this.table("drop");
    }
  }

  /** `copy teams from 'file'`: its `from` names no table. */
  private copies() {
    this.group.isQuery = false;
    this.table("put");
  }

  private any() {
    for (const verb of ["read", "put"] as const) {
      this.touches.push({ verb, table: unseen, columns: [] });
    }
  }

  /** `insert or replace into t`: the name after `into`; a function `replace(…)` has none. */
  private into(verbs: readonly Sql.Verb[]) {
    const at = [1, 2, 3].find((next) => this.word(this.at + next) === "into");
    if (at === undefined) return;
    const start = this.at + at;
    for (const verb of verbs) {
      this.at = start;
      this.table(verb);
    }
  }

  /**
   * The columns an `update … set` writes. None, so the whole table, when one side is a list of
   * columns: `set (a, b) = (…)`.
   */
  private columns() {
    const items = this.setItems();
    if (items.some((at) => this.word(at) === "(")) return [];
    return items.map((at) => this.nameAt(at)?.name ?? unseen);
  }

  /** The place of the left side of each `=` in a `set` list. */
  private setItems() {
    const found: number[] = [];
    for (const at of this.unnested()) {
      const word = this.word(at);
      if (found.length && endsSet(word)) break;
      if (word === "set" || (word === "," && found.length)) found.push(at + 1);
    }
    return found;
  }

  /** The places after this one that are in no bracket, up to the end of the one it is in. */
  private *unnested() {
    let depth = 0;
    for (let at = this.at + 1; at < this.tokens.length && depth >= 0; at += 1) {
      if (depth === 0) yield at;
      depth += nesting.get(this.word(at)) ?? 0;
    }
  }
}

/** What a SQL text does to tables. Text that is no query, such as a `pragma`, does nothing. */
export const touchesOf = (sql: string): Sql.Touch[] => new Reader(sql).read();

const clocks = /^(?:now|clock_timestamp|statement_timestamp|transaction_timestamp|timeofday)$/;

/** SQLite's date functions: with no argument, they read the clock. */
const dates = /^(?:date|time|datetime|julianday|unixepoch)$/;

const instants = /^(?:current_(?:date|time|timestamp)|local(?:time|timestamp)|sysdate|getdate)$/;

const chances = /^(?:random|randomblob|gen_random_uuid|uuid_generate_v\d|newid|nextval|rand)$/;

/** What one word of SQL reads beside tables, by what follows it: a call, and one with no input. */
function changeOf(word: string, isCall: boolean, isEmpty: boolean) {
  if (instants.test(word)) return "sql.now";
  if (isCall && chances.test(word)) return "sql.random";
  return (isCall && clocks.test(word)) || (isEmpty && dates.test(word)) ? "sql.now" : undefined;
}

/** What makes one SQL text answer in another way each time: `sql.now` or `sql.random`. */
export function changesIn(sql: string) {
  const tokens = tokensOf(sql);
  return tokens.flatMap(({ kind, text }, at): string[] => {
    if (kind === "text") return text.toLowerCase() === "'now'" ? ["sql.now"] : [];
    if (kind !== "word") return [];

    const isCall = tokens[at + 1]?.text === "(";
    const isEmpty = isCall && tokens[at + 2]?.text === ")";
    const change = changeOf(text.toLowerCase(), isCall, isEmpty);
    return change ? [change] : [];
  });
}
