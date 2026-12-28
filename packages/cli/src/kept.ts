import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Project } from "typescript-api/sync";

import { cachePath, writeCache } from "./cache";
import { isAppFile } from "./exits";
import { filesOf, isOwn, plainFiles } from "./files";
import type { Files } from "./files";
import type { Code } from "./graph/code";
import type { HeldState } from "./graph/held-state";
import type { Parts } from "./graph/parts";
import type { Reading } from "./graph/reading";
import { hashOf } from "./hash";
import { once, put } from "./typed";
import type { Trace, Typed } from "./typed";

export declare namespace Kept {
  /**
   * The facts of one file. Those of `own` and of `parts` hang on the file itself, also when they
   * say that there is nothing in it, and on the others they took code from. Those of `names` hang
   * on it with the first answer. An answer of `held` hangs on more, and says on what.
   */
  type Facts = {
    own?: Group<Reading.Own>;
    parts?: Group<Parts.Own>;
    names: Group<Names>;
    held: Map<string, HeldState.Answer>;
  };

  /**
   * The answers about the names in one file, by the text of a name: the tags bound below the scope
   * (`boundTags`), and what each name with that text stands for (`HeldState`).
   */
  type Answers = { bound: string[]; refs: { at: Code.Place; of: Code.Place }[] };

  type Names = { [Kind in keyof Answers]: Map<string, Answers[Kind]> };

  /** Facts that hold together, and the files that they took code from. */
  type Group<Of> = { of: Of; files: Set<string> };

  /** A group as the store has it: it holds while its files are in the same `state`. */
  type Stored<Of> = { of: Of; files: string[]; state: string };

  /** A file of the last run, with its facts. */
  type File = Files.File & {
    own?: Stored<Reading.Own>;
    parts?: Stored<Parts.Own>;
    names: Stored<{ [Kind in keyof Answers]: [string, Answers[Kind]][] }>;
    held: [string, HeldState.Answer][];
  };

  /** Where the store is, and what all facts in it hang on. */
  type Home = { path: string; base: string };

  /** What a run leaves for the next one. All of it holds while `base` is the same. */
  type Store = {
    base: string;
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
function readStore({ path, base }: Kept.Home): Kept.Store {
  const nothing = { base, files: {}, lines: {} };
  if (!existsSync(path)) return nothing;
  try {
    const last: Kept.Store = JSON.parse(readFileSync(path, "utf8"));
    return last.base === base ? last : nothing;
  } catch {
    return nothing;
  }
}

/** The answers about names as this run asks them: by what was asked. */
const answersOf = (last: Kept.Group<Kept.File["names"]["of"]> | undefined) =>
  last && {
    of: { bound: new Map(last.of.bound), refs: new Map(last.of.refs) },
    files: last.files,
  };

/** The files by each name in them, and the other names an import gives one. */
function indexOf(files: ReadonlyMap<string, Files.File>, paths: readonly string[]) {
  const byName = new Map<string, string[]>();
  const renames = new Map<string, Set<string>>();
  const cards = paths.flatMap((path) => {
    const file = files.get(path);
    return file ? [{ path, ...file.card }] : [];
  });

  for (const { path, names } of cards) for (const name of names) put(byName, name, path);
  for (const { from, to } of cards.flatMap((card) => card.renames)) {
    renames.set(from, (renames.get(from) ?? new Set()).add(to));
  }
  return { byName, renames };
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
  private isKept: boolean;
  private trace: Trace;
  private all: Files.All;
  private index: ReturnType<typeof indexOf>;
  private facts = new Map<string, Kept.Facts>();
  private lines: Record<string, number> = {};
  private last: Omit<Kept.Store, "base"> = { files: {}, lines: {} };
  private store?: Kept.Home;

  constructor(app: Typed.App, project: Project, code: Code, isKept: boolean) {
    this.trace = code.trace;
    const path = isKept ? cachePath(app.root, "graph", "json") : undefined;
    this.store = path ? { path, base: baseOf(app, project) } : undefined;
    this.isKept = this.store !== undefined;
    if (this.store) this.last = readStore(this.store);

    this.all = this.isKept ? filesOf(app, project, code, this.last.files) : plainFiles(app, code);
    this.paths = [...this.all].flatMap(([path, { card }]) =>
      card.isCode && isAppFile(path) ? [path] : [],
    );
    this.index = indexOf(this.all, this.paths);
  }

  /** The facts of a file: those of the last run, when they still hold. */
  of(path: string): Kept.Facts {
    const known = this.facts.get(path);
    if (known) return known;

    const last = this.last.files[path];
    const facts = {
      own: this.stillOf(last?.own),
      parts: this.stillOf(last?.parts),
      names: answersOf(this.stillOf(last?.names)) ?? {
        of: { bound: new Map(), refs: new Map() },
        files: new Set(),
      },
      held: new Map(),
    };
    this.facts.set(path, facts);
    return facts;
  }

  /** One answer about the names in a file: the last one, or a new one. */
  ask<Answer>(
    path: string,
    kind: (names: Kept.Names) => Map<string, Answer>,
    asked: string,
    read: () => Answer,
  ) {
    const { of: names, files } = this.of(path).names;
    const answers = kind(names);
    const known = answers.get(asked);
    if (known !== undefined) return known;

    const answer = this.trace.of(files, read);
    answers.set(asked, answer);
    return answer;
  }

  /** The answers of the last run about what a file holds. */
  private lastOf = once((path: string) => new Map(this.last.files[path]?.held));

  /** One answer about the whole app: the last one, while its `state` is the same, or a new one. */
  check(
    path: string,
    asked: string,
    {
      read,
      stateOf,
    }: { read: () => HeldState.Answer; stateOf: (last: HeldState.Answer) => string },
  ) {
    const last = this.lastOf(path).get(asked);
    const answer = last && last.state === stateOf(last) ? last : read();
    this.of(path).held.set(asked, answer);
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
    return hashOf(JSON.stringify(all.map((path) => this.all.get(path)?.state ?? path)));
  }

  /** The names in the code of a file, as the last run or this one read them. */
  namesOf(path: string) {
    return this.all.get(path)?.card.names;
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
    const files = [...this.all].map(([path, file]): [string, Kept.File] => {
      const { own, parts, names, held } = this.of(path);
      return [
        path,
        {
          ...file,
          own: own && { of: own.of, ...on(own) },
          parts: parts && { of: parts.of, ...on(parts) },
          names: { of: { bound: [...names.of.bound], refs: [...names.of.refs] }, ...on(names) },
          held: [...held],
        },
      ];
    });

    const store: Kept.Store = {
      base: this.store.base,
      files: Object.fromEntries(files),
      lines: this.lines,
    };
    writeCache(this.store.path, () => JSON.stringify(store));
  }
}
