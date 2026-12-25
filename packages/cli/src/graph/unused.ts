import { matchesGlob } from "node:path";

import type { Project } from "typescript-api/sync";

import { configName } from "@/config";
import { raise } from "@/errors";
import { isAppFile } from "@/exits";
import { importsIn, isOwn, resolvedFrom } from "@/files";
import type { Graph } from "@/graph";
import type { Kept } from "@/kept";
import { put } from "@/typed";
import type { Typed } from "@/typed";

import { textsIn } from "./code";
import type { Code } from "./code";
import { unseen } from "./file";
import { askedIn, partsIn, useOfPart } from "./parts";
import type { Parts } from "./parts";

export declare namespace Unused {
  /**
   * A unit of the app that no entry reaches, or a cell that the code of no entry reads: `isWritten`
   * says which. `by` are the others that use it: files outside the app's code, such as a test, and
   * `unused code`.
   */
  type Row = { path: string; line: number; label: string; by: string[]; isWritten: boolean };

  /** What reads the parts of files. */
  type Reader = { code: Code; kept: Kept; checker: Typed.Checker };
}

/** A part, with the file it is in. */
type Part = Parts.Part & { path: string };

/** What uses a part: another part, or an operation in it. */
type User = { part: Part; op?: string };

const unusedCode = "unused code";

/** Each file of the app's program with code, by path from the root: tests and scripts too. */
const ownFiles = ({ root, held }: Typed.App, code: Code) =>
  [...held].filter((file) => isOwn(root, file)).map((file) => code.pathFrom(file));

/** The files that `entries` in `tinker.json` names. */
function entryFiles(entries: readonly string[], files: readonly string[]) {
  return entries.flatMap((entry) => {
    const found = files.filter((path) => matchesGlob(path, entry));
    if (found.length) return found;
    const reason = `\`entries\` names no file of tsconfig.json: ${entry}`;
    return raise("BadConfig", { path: configName, reason });
  });
}

/** Reads the parts of each file that has none from the last run. */
function readParts(
  app: Typed.App,
  project: Project,
  { code, kept, checker }: Unused.Reader,
  paths: readonly string[],
) {
  const files = paths.flatMap((path) => {
    const source = kept.of(path).parts ? undefined : code.sourceAt(path);
    return source ? [{ path, source }] : [];
  });
  const asked = files.flatMap(({ path, source }) =>
    importsIn(source).map((name) => ({ path, name })),
  );
  const found = resolvedFrom(app, project, asked);
  const named = new Map(asked.map(({ path, name }, at) => [useOfPart(path, name), found[at]]));

  checker.askNames(files.map(({ source }) => askedIn(source)));
  for (const file of files) {
    const resolve = (name: string) => {
      const to = named.get(useOfPart(file.path, name));
      return to && isOwn(app.root, to) ? code.pathFrom(to) : undefined;
    };
    const from = new Set([file.path]);
    const own = code.trace.of(from, () => partsIn({ checker, code, resolve }, file));
    kept.of(file.path).parts = { of: own, files: from };
  }
}

/** The file and the name of a use. */
function readUse(use: Parts.Use) {
  const at = use.indexOf("\t");
  return { path: use.slice(0, at), name: use.slice(at + 1) };
}

/** The capsule of a name: `mail` for `mail.send` and for `mail()`. */
const baseOf = (name: string) => name.replace(/[.(].*/, "");

const nothing: { loads: string[]; parts: Part[] } = { loads: [], parts: [] };

const usesOf = ({ uses, ops }: Parts.Part) => [...uses, ...ops.flatMap((op) => op.uses)];

/** Whether a part only gives a unit of its file a name in a capsule: `exports: { send }`. */
const isListing = ({ names, units }: Parts.Part) =>
  !units.length && names.some((name) => name.includes("."));

/** Whether a part is one export of a capsule. */
const isMemberOf = (capsule: string, { names }: Parts.Part) =>
  names.some((name) => name.startsWith(`${capsule}.`));

/** The parts of the app's files, and of each file that they load. */
class Uses {
  private files: ReadonlySet<string>;
  private own = new Map<string, { loads: string[]; parts: Part[] }>();
  private named = new Map<string, Part[]>();
  private users = new Map<Part, User[]>();
  private live = new Set<Part>();
  private loaded = new Set<string>();

  constructor(files: readonly string[]) {
    this.files = new Set(files);
  }

  /** Adds the parts of some files, and gives the files that those use. */
  add(kept: Kept, paths: readonly string[]) {
    const used = paths.flatMap((path) => {
      const { loads, parts } = kept.of(path).parts?.of ?? nothing;
      const own = parts.map((part) => ({ ...part, path }));
      this.own.set(path, { loads, parts: own });
      for (const part of own) {
        for (const name of part.names) put(this.named, useOfPart(path, name), part);
      }
      return [...loads, ...parts.flatMap(usesOf).map((use) => readUse(use).path)];
    });

    return [...new Set(used)]
      .map((path) => this.fileAt(path))
      .filter((path) => path !== undefined)
      .filter((path) => !this.own.has(path));
  }

  /** The file of a path: a worker's name may be the one that its build has. */
  private fileAt(path: string) {
    const from = path.replace(/\.js$/, "");
    return [path, `${from}.ts`, `${from}.tsx`].find((each) => this.files.has(each));
  }

  has(path: string) {
    return this.own.has(path);
  }

  private ownOf(path: string) {
    return this.own.get(path) ?? nothing;
  }

  /** What a use stands for: a capsule and one export of it, or all of it. */
  private partsOf(use: Parts.Use): Part[] {
    const { path, name } = readUse(use);
    const { parts } = this.ownOf(path);
    if (name === "*") return parts;

    const base = baseOf(name);
    const whole = this.partsAt(path, base);
    if (name === `${base}()`) return whole;
    const member = name === base ? [] : this.partsAt(path, name);
    const members = member.length ? member : parts.filter((part) => isMemberOf(base, part));
    return [...whole, ...members];
  }

  private partsAt(path: string, name: string) {
    return this.named.get(useOfPart(path, name)) ?? [];
  }

  /** Follows each use from the entries: what they reach is live. */
  follow(entries: readonly string[]) {
    const parts = entries.flatMap((path) => [...this.runOf(path), ...this.ownOf(path).parts]);
    for (let part = parts.pop(); part; part = parts.pop()) {
      if (this.live.has(part)) continue;
      this.live.add(part);
      for (const use of usesOf(part)) {
        parts.push(...this.runOf(readUse(use).path), ...this.partsOf(use));
      }
    }
  }

  /** What runs when a file is loaded, in it and in the files that it loads: none a second time. */
  private runOf(path: string): Part[] {
    const file = this.fileAt(path);
    if (!file || this.loaded.has(file)) return [];
    this.loaded.add(file);
    const { loads, parts } = this.ownOf(file);
    return [...parts.filter(({ isRun }) => isRun), ...loads.flatMap((each) => this.runOf(each))];
  }

  /** The live parts of the app's own files, and those that nothing live uses. */
  appParts() {
    const all = [...this.own].flatMap(([path, { parts }]) => (isAppFile(path) ? parts : []));
    return {
      live: all.filter((part) => this.live.has(part)),
      dead: all.filter((part) => !this.live.has(part)),
    };
  }

  isLive(part: Part) {
    return this.live.has(part);
  }

  /** Notes what the parts of some files use, once those files are here. */
  index(paths: Iterable<string> = this.own.keys()) {
    for (const part of [...paths].flatMap((path) => this.ownOf(path).parts)) {
      const from = [{ uses: part.uses, user: { part } }].concat(
        part.ops.map(({ label, uses }) => ({ uses, user: { part, op: label } })),
      );
      for (const { uses, user } of from) {
        const used = new Set(uses.flatMap((use) => this.partsOf(use)));
        for (const each of used) put(this.users, each, user);
      }
    }
  }

  /**
   * Who uses a part. A capsule that lists it in its `exports` is no user, but who takes that export
   * is one. A capsule with hooks is one too: they see each write to what it exports.
   */
  usersOf(part: Part): User[] {
    return (this.users.get(part) ?? []).flatMap((user) => {
      if (!isListing(user.part)) return [user];
      const { path, names } = user.part;
      const hooked = names
        .flatMap((name) => this.partsAt(path, baseOf(name)))
        .filter(({ hasHooks }) => hasHooks);
      return [...hooked.map((each) => ({ part: each })), ...this.usersOf(user.part)];
    });
  }

  /** The words that code has to write to use a part, under its own name or an export's. */
  wordsOf(part: Part): string[] {
    const users = (this.users.get(part) ?? []).map((user) => user.part);
    return [part, ...users].flatMap(({ names }) => names.flatMap((name) => name.split(".")));
  }
}

/** Whether an operation only writes a cell: its line says so. */
function onlyWrites(line: Graph.Line | undefined, cell: string) {
  const isOf = (fact: string) => fact === cell || fact.slice(0, fact.lastIndexOf(".")) === cell;
  if (!line?.writes.some(isOf)) return false;
  return !line.reads.some((read) => read === unseen || isOf(read));
}

/** The files outside the app's code that may use a part: those with one of its words. */
function othersWith(
  words: ReadonlySet<string>,
  { code, kept }: Unused.Reader,
  paths: readonly string[],
) {
  return paths.filter((path) => {
    const source = code.sourceAt(path);
    const names = kept.namesOf(path) ?? (source ? textsIn(source) : []);
    return words.has("default") || names.some((name) => words.has(name));
  });
}

/** Reads the parts of the app's files, and of each file that they load. */
function usesFrom(
  app: Typed.App,
  project: Project,
  reader: Unused.Reader,
  own: readonly string[],
  first: readonly string[],
) {
  const uses = new Uses(own);
  for (let next = [...new Set(first)]; next.length;) {
    readParts(app, project, reader, next);
    next = uses.add(reader.kept, next);
  }
  return uses;
}

/** What can go at once comes first, and what only unused code uses comes last. */
const rankOf = ({ by, isWritten }: Unused.Row) =>
  by.join() === unusedCode ? 2 : Number(isWritten);

const byPlace = (a: Unused.Row, b: Unused.Row) =>
  rankOf(a) - rankOf(b) || a.path.localeCompare(b.path) || a.line - b.line;

/**
 * The units of the app that no entry reaches, and the cells that the code of an entry writes and
 * never reads (ADR 0237). An entry is a file of `entries` in `tinker.json`: with none, nothing is
 * said. A use is a name in code that an entry reaches, so what this gives is sure, and a use that
 * it cannot follow counts as one.
 */
export function unusedOf(
  app: Typed.App,
  project: Project,
  reader: Unused.Reader,
  ops: readonly Graph.Line[],
): Unused.Row[] {
  const { entries } = app.config;
  if (!entries) return [];

  const { code, kept } = reader;
  const own = ownFiles(app, code);
  const started = entryFiles(entries, own);
  const uses = usesFrom(app, project, reader, own, [...kept.paths, ...started]);
  uses.follow(started);
  uses.index();

  const lines = new Map(ops.map((line) => [useOfPart(line.path, line.label), line]));
  const isRead = (cell: string, { part, op }: User) =>
    op === undefined || !onlyWrites(lines.get(useOfPart(part.path, op)), cell);
  const readersOf = (part: Part, cell: string) =>
    uses.usersOf(part).filter((user) => isRead(cell, user));

  const { live, dead } = uses.appParts();
  const written = live.filter((part) => {
    const [cell] = part.units;
    if (cell?.made !== "data" || part.units.length > 1) return false;
    const users = uses.usersOf(part).filter((user) => uses.isLive(user.part));
    return users.length > 0 && !users.some((user) => isRead(cell.label, user));
  });
  const unused = dead.filter(({ units }) => units.length);
  if (!written.length && !unused.length) return [];

  const words = new Set([...written, ...unused].flatMap((part) => uses.wordsOf(part)));
  const others = othersWith(
    words,
    reader,
    own.filter((path) => !uses.has(path)),
  );
  readParts(app, project, reader, others);
  uses.add(kept, others);
  uses.index(others);

  const rowsOf = (part: Part, isWritten: boolean) =>
    part.units.map(({ label, line }) => {
      const users = isWritten ? readersOf(part, label) : uses.usersOf(part);
      const unlive = users.filter((user) => !uses.isLive(user.part));
      const paths = [...new Set(unlive.map((user) => user.part.path))].sort();

      const outside = paths.filter((path) => !isAppFile(path));
      const by = outside.length < paths.length ? [unusedCode, ...outside] : outside;
      return { path: part.path, line, label, by, isWritten };
    });
  return [
    ...unused.flatMap((part) => rowsOf(part, false)),
    ...written.flatMap((part) => rowsOf(part, true)),
  ].sort(byPlace);
}
