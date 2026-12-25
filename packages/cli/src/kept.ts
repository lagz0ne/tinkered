import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Project } from "typescript-api/sync";

import { cachePath, writeCache } from "./cache";
import { isAppFile } from "./exits";
import { filesOf, isOwn, plainFiles } from "./files";
import type { Files } from "./files";
import type { Changes } from "./graph/changes";
import type { Code } from "./graph/code";
import { factsFrom, storedFrom } from "./graph/flow";
import type { Flow } from "./graph/flow";
import type { HeldState } from "./graph/held-state";
import type { Parts } from "./graph/parts";
import type { Reading } from "./graph/reading";
import type { TypeKey } from "./graph/type-key";
import { hashOf } from "./hash";
import { once, put } from "./typed";
import type { Trace, Typed } from "./typed";

export declare namespace Kept {
  /** Answers to questions of one kind, by what each asks about. */
  type Answers<Answer> = Map<string, Answer>;

  /**
   * The facts of one file. Those of `own`, of `parts` and of `flow` hang on the file itself, also when they
   * say that there is nothing in it, and on the others they took code from. An answer of `held` or
   * `alone` hangs on more, and says on what.
   */
  type Facts = Whole & {
    own?: Group<Reading.Own>;
    parts?: Group<Parts.Own>;
    flow: Group<Flow.Facts>;
  };

  type Whole = { held: Answers<HeldState.Answer>; alone: Answers<Changes.Answer> };

  /** Facts that hold together, and the files that they took code from. */
  type Group<Of> = { of: Of; files: Set<string> };

  /** A group as the store has it: it holds while its files are in the same `state`. */
  type Stored<Of> = { of: Of; files: string[]; state: string };

  /** A file of the last run, with its facts. */
  type File = Files.File & {
    own?: Stored<Reading.Own>;
    parts?: Stored<Parts.Own>;
    flow: Stored<Flow.Stored>;
    held: [string, HeldState.Answer][];
    alone: [string, Alone][];
  };

  /** An answer with each name in it as its number in the store: most answers share the names. */
  type Alone = Omit<Changes.Answer, "names" | "changes"> & { names: number[]; changes: Change[] };

  type Change = Omit<Changes.Change, "through"> & { through: number[] };

  /** What a run leaves for the next one. All of it holds while `base` is the same. */
  type Store = {
    base: string;
    names: string[];
    files: Record<string, File>;
    lines: Record<string, number>;
  };
}

/**
 * Whether a run may keep facts for the next one. A CI run reads everything new, so a fact that is
 * wrong is found there. What the app's own content mappers say of a file is not in its text.
 */
export const mayKeep = ({ config }: Typed.App) => !process.env.CI && !config.runExternalCode;

/** A file as the disk has it, by what a change of it changes. */
function stampOf(file: string) {
  const stat = statSync(file, { throwIfNoEntry: false });
  return `${file} ${stat?.size} ${stat?.mtimeMs}`;
}

/** The files of the CLI itself: another CLI may read other facts. */
function ownStamps() {
  const folder = dirname(fileURLToPath(import.meta.url));
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .sort()
    .map((file) => stampOf(join(folder, file)));
}

/** What all facts hang on: the CLI, the engine, the config and each file of a package. */
function baseOf({ root, engine, config, held }: Typed.App, { program }: Project) {
  const packages = [...held].filter((file) => !isOwn(root, file)).map(stampOf);
  return hashOf(
    JSON.stringify([ownStamps(), root, engine, config, program.getCompilerOptions(), packages]),
  );
}

/** What the last run left, when it holds: a file that is cut off holds nothing. */
function readStore(path: string, base: string): Kept.Store {
  const nothing = { base, names: [], files: {}, lines: {} };
  if (!existsSync(path)) return nothing;
  try {
    const last: Kept.Store = JSON.parse(readFileSync(path, "utf8"));
    return last.base === base ? last : nothing;
  } catch {
    return nothing;
  }
}

/** Gives each name in some answers its number, in the order they come. */
function numbering() {
  const numbers = new Map<string, number>();
  const numberOf = (name: string) => {
    const number = numbers.get(name) ?? numbers.size;
    numbers.set(name, number);
    return number;
  };

  const numbered = ({ names, changes, ...answer }: Changes.Answer): Kept.Alone => ({
    ...answer,
    names: names.map(numberOf),
    changes: changes.map((change) => ({ ...change, through: change.through.map(numberOf) })),
  });
  return { numbers, numbered };
}

/** The files by each name in them, and the other names an import gives one. */
function indexOf(files: ReadonlyMap<string, Files.File>, paths: readonly string[]) {
  const byName = new Map<string, string[]>();
  const byType = new Map<string, string[]>();
  const renames = new Map<string, Set<string>>();
  const cards = paths.flatMap((path) => {
    const file = files.get(path);
    return file ? [{ path, ...file.card }] : [];
  });

  for (const { path, names } of cards) for (const name of names) put(byName, name, path);
  for (const [path, { card }] of files) for (const name of card.types) put(byType, name, path);
  for (const { from, to } of cards.flatMap((card) => card.renames)) {
    renames.set(from, (renames.get(from) ?? new Set()).add(to));
  }
  return { byName, byType, renames };
}

/**
 * The facts of an app's files, in one run and in the next one (ADR 0224). A fact holds while each
 * file it took code from is in the same state: its text, and the types that it sees. With another
 * CLI, engine, config or package, no fact holds.
 */
export class Kept {
  /** The files that the graph reads, by path from the root, in the order of the program. */
  readonly paths: readonly string[];
  /** Whether the facts are for the next run too; if not, this run reads everything new. */
  readonly isKept: boolean;
  private trace: Trace;
  private all: Files.All;
  private index: ReturnType<typeof indexOf>;
  private facts = new Map<string, Kept.Facts>();
  private lines: Record<string, number> = {};
  private last: Kept.Store = { base: "", names: [], files: {}, lines: {} };
  private store?: string;

  constructor(app: Typed.App, project: Project, code: Code, isKept: boolean) {
    this.trace = code.trace;
    this.store = isKept ? cachePath(app.root, "graph", "json") : undefined;
    this.isKept = this.store !== undefined;
    if (this.store) this.last = readStore(this.store, baseOf(app, project));

    this.all = this.isKept ? filesOf(app, project, code, this.last.files) : plainFiles(app, code);
    this.paths = [...this.all.files].flatMap(([path, { card }]) =>
      card.isCode && isAppFile(path) ? [path] : [],
    );
    this.index = indexOf(this.all.files, this.paths);
  }

  /** The facts of a file: those of the last run, when they still hold. */
  of(path: string): Kept.Facts {
    const known = this.facts.get(path);
    if (known) return known;

    const last = this.last.files[path];
    const flow = this.stillOf(last?.flow);
    const facts = {
      own: this.stillOf(last?.own),
      parts: this.stillOf(last?.parts),
      flow: { of: factsFrom(flow?.of), files: flow?.files ?? new Set([path]) },
      held: new Map(),
      alone: new Map(),
    };
    this.facts.set(path, facts);
    return facts;
  }

  /** One answer of a file about how its code uses values: the last one, or a new one. */
  ask<Answer>(
    path: string,
    kind: (facts: Flow.Facts) => Kept.Answers<Answer>,
    asked: string,
    read: () => Answer,
  ) {
    const { of: facts, files } = this.of(path).flow;
    const answers = kind(facts);
    const known = answers.get(asked);
    if (known !== undefined) return known;

    const answer = this.trace.of(files, read);
    answers.set(asked, answer);
    return answer;
  }

  /** The answers of the last run about the whole app, by the file each is of. */
  private lastOf = once((path: string): Kept.Whole => {
    const { names, files } = this.last;
    const { held, alone = [] } = files[path] ?? {};
    const named = (numbers: number[]) => numbers.flatMap((at) => names[at] ?? []);
    const read = ({ changes, ...last }: Kept.Alone): Changes.Answer => ({
      ...last,
      names: named(last.names),
      changes: changes.map((change) => ({ ...change, through: named(change.through) })),
    });
    return {
      held: new Map(held),
      alone: new Map(alone.map(([asked, last]) => [asked, read(last)])),
    };
  });

  /** One answer about the whole app: the last one, while its `state` is the same, or a new one. */
  check<Answer extends { state: string }>(
    path: string,
    kind: (facts: Kept.Whole) => Kept.Answers<Answer>,
    asked: string,
    { read, stateOf }: { read: () => Answer; stateOf: (last: Answer) => string },
  ) {
    const last = kind(this.lastOf(path)).get(asked);
    const answer = last && last.state === stateOf(last) ? last : read();
    kind(this.of(path)).set(asked, answer);
    return answer;
  }

  private stillOf<Of>(last: Kept.Stored<Of> | undefined): Kept.Group<Of> | undefined {
    const isSame = last !== undefined && last.state === this.stateOf(last.files);
    return isSame ? { of: last.of, files: new Set(last.files) } : undefined;
  }

  /** What some files are, with all that they see: a text that says when one is another file. */
  stateOf(paths: Iterable<string>) {
    if (!this.isKept) return "";
    const all = [...new Set(paths)].sort();
    return hashOf(all.map((path) => this.all.files.get(path)?.state ?? path).join("\n"));
  }

  /** The file that a path with no end names. */
  fileAt(path: string) {
    return this.all.fileAt(path);
  }

  /** The files that the lines of a file hang on. */
  ownFilesOf(path: string): Iterable<string> {
    return this.of(path).own?.files ?? [path];
  }

  /** What a type is, as a text: another text means that it may have other parts. */
  readonly typeOf = once(({ text, holds, ...start }: TypeKey.Of) =>
    [text, this.all.typesFrom(start), this.stateOf(holds)].join("\n"),
  );

  /** The names in the code of a file, as the last run or this one read them. */
  namesOf(path: string) {
    return this.all.files.get(path)?.card.names;
  }

  /** The files that declare a type with one of these names. */
  filesWithType(names: Iterable<string>) {
    return new Set([...names].flatMap((name) => this.index.byType.get(name) ?? []));
  }

  /** The files that have a name with this text. */
  filesWith(text: string): readonly string[] {
    return this.index.byName.get(text) ?? [];
  }

  /** The other names that an import or an export gives a name. */
  renamesOf(text: string): readonly string[] {
    return [...(this.index.renames.get(text) ?? [])];
  }

  /** How many code lines a text has: a text that the last run counted is not read again. */
  linesOf(text: string, count: () => number) {
    const key = hashOf(text);
    const lines = this.last.lines[key] ?? count();
    this.lines[key] = lines;
    return lines;
  }

  /** Leaves the facts for the next run. If they cannot be written, that run reads everything new. */
  save() {
    if (!this.store) return;
    const on = (group: Kept.Group<unknown>) => {
      const files = [...group.files];
      return { files, state: this.stateOf(files) };
    };
    const { numbers, numbered } = numbering();

    const files = [...this.all.files].map(([path, file]): [string, Kept.File] => {
      const { own, parts, flow, held, alone } = this.of(path);
      return [
        path,
        {
          ...file,
          own: own && { of: own.of, ...on(own) },
          parts: parts && { of: parts.of, ...on(parts) },
          flow: { of: storedFrom(flow.of), ...on(flow) },
          held: [...held],
          alone: [...alone].map(([asked, answer]) => [asked, numbered(answer)]),
        },
      ];
    });

    const store: Kept.Store = {
      base: this.last.base,
      names: [...numbers.keys()],
      files: Object.fromEntries(files),
      lines: this.lines,
    };
    writeCache(this.store, () => JSON.stringify(store));
  }
}
