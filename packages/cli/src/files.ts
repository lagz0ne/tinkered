import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join } from "node:path";

import type { Node, SourceFile } from "typescript-api/ast";
import { isExportSpecifier, isImportSpecifier, isStringLiteral } from "typescript-api/ast/is";
import { ModuleKind } from "typescript-api/sync";
import type { Project } from "typescript-api/sync";

import { isAppFile } from "./exits";
import { textsIn } from "./graph/code";
import type { Code } from "./graph/code";
import { typeNamesIn } from "./graph/type-key";
import { hashOf } from "./hash";
import { codeIn } from "./typed";
import type { Typed } from "./typed";

export declare namespace Files {
  /**
   * What the text of one file says by itself. `imports` are the modules it names, and `renames` the
   * names it imports or exports as another one. What a file `adds` counts in files that do not
   * import it: in each that meets a type of these packages, or in all for `everywhere`.
   */
  type Card = {
    text: string;
    imports: string[];
    adds: string[];
    isCode: boolean;
    names: string[];
    renames: { from: string; to: string }[];
    /** The names of the types that it declares. */
    types: readonly string[];
  };

  /**
   * What other files see of a file: its declarations as `tsc` prints them, with each type that the
   * code does not write. `names` are the modules that this text names: a type of those is seen too.
   * With no `names`, the text is the code's own, and its imports count.
   */
  type Shape = { text: string; names?: string[] };

  /**
   * One file of the app as it is now. `state` says when it is another file: by its text, by what
   * its imports name, or by the shape of a file that it sees.
   */
  type File = { card: Card; shape?: Shape; state: string };

  /** What the last run knew of each file. */
  type Last = Readonly<Record<string, File>>;

  /** Where types come from: some files of the app, and the names of modules, also of packages. */
  type Start = { to: readonly string[]; names: readonly string[] };

  /** All files of an app, and what they say together. */
  type All = {
    files: ReadonlyMap<string, File>;
    /** What all types are that are in reach from some files and packages. */
    typesFrom(start: Start): string;
    /** The file that a path with no end names. */
    fileAt(path: string): string | undefined;
  };
}

type Cards = ReadonlyMap<string, Files.Card>;

/** The file that each import of a file names, by path from the root: `""` for one of a package. */
type Imports = ReadonlyMap<string, readonly string[]>;

/** What a file adds types to when it is a script, or has a `declare global`. */
const everywhere = "*";

/**
 * The package that a module's name starts with, as the code that imports it writes it: the types of
 * `@words/inner` may be in `@types/words__inner`, and a full type names that one.
 */
function packageIn(name: string) {
  const [folder = name] = /^(?:@[^/]+\/)?[^/]+/.exec(name) ?? [];
  return folder.startsWith("@types/") ? folder.slice(7).replace(/^(.+)__/, "@$1/") : folder;
}

/** What a file adds types to: the packages of `declare module "x"`, or everywhere. */
function addsOf(source: SourceFile, path: string) {
  if (path.endsWith(".json")) return [];
  const isScript = source.externalModuleIndicator === undefined;
  if (isScript || source.referencedFiles.length > 0) return [everywhere];
  return source.moduleAugmentations.map((name) =>
    isStringLiteral(name) && !/^[.@~#]\/|^\./.test(name.text) ? packageIn(name.text) : everywhere,
  );
}

const renamedAt = (node: Node) =>
  (isImportSpecifier(node) || isExportSpecifier(node)) && node.propertyName
    ? [{ from: node.propertyName.text, to: node.name.text }]
    : [];

/** Whether a file is the app's own, and no package's. */
export const isOwn = (root: string, file: string) =>
  file.startsWith(`${root}/`) && !file.includes("/node_modules/");

/** The modules that a file names, each once. */
export const importsIn = (source: SourceFile) => [
  ...new Set(source.imports.filter(isStringLiteral).map((each) => each.text)),
];

const cardOf = (source: SourceFile, path: string, text: string): Files.Card => ({
  text,
  imports: importsIn(source),
  adds: addsOf(source, path),
  isCode: !source.isDeclarationFile,
  names: textsIn(source),
  renames: codeIn(source).flatMap(renamedAt),
  types: typeNamesIn(source),
});

/** The ways a module is looked for: by an `import`, and by a `require`. */
const modes = [ModuleKind.ESNext, ModuleKind.CommonJS];

/** The file that each of some imports names, by its full path. */
export function resolvedFrom(
  { api, root }: Typed.App,
  { program }: Project,
  asked: readonly { path: string; name: string }[],
) {
  if (!asked.length) return [];
  const found = modes.map((mode) =>
    api.batch(
      ...asked.map(({ path, name }) => program.getResolvedModule.gen(join(root, path), name, mode)),
    ),
  );
  return asked.map((_, at) => found.flatMap((each) => each[at]?.resolvedFileName ?? [])[0]);
}

/** The file that each import of the app's files names. */
function importsOf(app: Typed.App, project: Project, code: Code, cards: Cards) {
  const asked = [...cards].flatMap(([path, card]) => card.imports.map((name) => ({ path, name })));
  const found = resolvedFrom(app, project, asked);

  const files = new Map([...cards.keys()].map((path) => [path, new Array<string>()]));
  asked.forEach(({ path }, at) => {
    const file = found[at];
    const from = file && code.pathFrom(file);
    files.get(path)?.push(from && cards.has(from) ? from : "");
  });
  return files;
}

/** The modules that a text of declarations names: `from "./rows"`, or `import("./rows").Row`. */
const modulesIn = (text: string) => [
  ...new Set(
    [...text.matchAll(/\b(?:from|import|require)\s*\(?\s*["']([^"'\n]+)["']/g)].map(
      ([, name = ""]) => name,
    ),
  ),
];

/** The ends of the file that a module's name may leave out. */
const ends = ["", ".ts", ".tsx", ".d.ts", ".mts", ".cts", "/index.ts", "/index.tsx", "/index.d.ts"];

/** The packages that one says it uses. */
function usedBy(folder: string) {
  const { dependencies, peerDependencies, optionalDependencies } = JSON.parse(
    readFileSync(join(folder, "package.json"), "utf8"),
  );
  return Object.keys({ ...dependencies, ...peerDependencies, ...optionalDependencies });
}

/** The packages that the program has files of, each with those it uses. */
function packagesIn(held: ReadonlySet<string>) {
  const folders = [...held].flatMap((file) => {
    const [folder, name] = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)(?=\/)/.exec(file) ?? [];
    return folder && name ? [[folder, name] as const] : [];
  });

  const packages = new Map<string, Set<string>>();
  for (const [folder, name] of new Map(folders)) {
    const uses = packages.get(packageIn(name)) ?? new Set();
    for (const each of usedBy(folder)) uses.add(packageIn(each));
    packages.set(packageIn(name), uses);
  }
  return packages;
}

/**
 * The types that each file sees. The declarations of a file name other files, so what it sees goes
 * on from there, and not to each file that the code behind them imports.
 */
class Types {
  private cards: Cards;
  private imports: Imports;
  private packages: ReturnType<typeof packagesIn>;
  /** What a name that is no path means: it means the same in each file. */
  private known: ReadonlyMap<string, string>;
  /** The files that add types to others, by what they add them to. */
  private adding = new Map<string, string[]>();
  /** The declarations of each file, as far as they are printed. */
  readonly shapes = new Map<string, Files.Shape>();

  constructor({ held }: Typed.App, cards: Cards, imports: Imports, last: Files.Last) {
    this.cards = cards;
    this.imports = imports;
    this.packages = packagesIn(held);
    this.known = new Map(
      [...cards].flatMap(([path, card]) =>
        card.imports.flatMap((name, at): [string, string][] =>
          name.startsWith(".") ? [] : [[name, imports.get(path)?.[at] ?? ""]],
        ),
      ),
    );
    for (const [path, { adds }] of cards) {
      for (const to of adds) this.adding.set(to, [...(this.adding.get(to) ?? []), path]);
      const shape = last[path]?.shape;
      if (shape) this.shapes.set(path, shape);
    }
  }

  /** What all types are that are in reach from some files and packages, as one text. */
  from(start: Files.Start) {
    const seen = [...this.filesFrom(start)].map((path) => `${path} ${this.shapes.get(path)?.text}`);
    return seen.sort().join("\n");
  }

  private filesFrom({ names, to }: Files.Start) {
    const seen = new Set([...to, ...(this.adding.get(everywhere) ?? [])]);
    const packages = new Set(names.map(packageIn));
    const meet = () => {
      for (const each of packages) {
        for (const next of this.packages.get(each) ?? []) packages.add(next);
        for (const file of this.adding.get(each) ?? []) seen.add(file);
      }
    };

    meet();
    for (const each of seen) {
      const next = this.next(each);
      for (const file of next.to) seen.add(file);
      const { size } = packages;
      for (const name of next.names) packages.add(packageIn(name));
      if (packages.size > size) meet();
    }
    seen.delete("");
    return seen;
  }

  /** Where the code of a file has types from. */
  ownOf(path: string): Files.Start {
    return { names: this.cards.get(path)?.imports ?? [], to: this.imports.get(path) ?? [] };
  }

  /** What the declarations of a file name. One it cannot find may be each file that it imports. */
  private next(path: string): Files.Start {
    const own = this.ownOf(path);
    const names = this.shapes.get(path)?.names;
    const to = names?.flatMap((name) => this.fileFor(path, name) ?? []);
    const isFound = names && to?.length === names.length;
    return isFound ? { names, to } : { to: own.to, names: [...own.names, ...(names ?? [])] };
  }

  private fileFor(path: string, name: string) {
    const at = this.cards.get(path)?.imports.indexOf(name) ?? -1;
    if (at >= 0) return this.imports.get(path)?.[at];
    if (name.startsWith(".")) return this.fileAt(join(dirname(path), name));
    return this.known.get(name) ?? this.shippedAs(name);
  }

  private shippedAs(name: string) {
    return isBuiltin(name) || this.packages.has(packageIn(name)) ? "" : undefined;
  }

  /** The file that a path with no end names. */
  fileAt(path: string) {
    const from = path.replace(/\.[cm]?js$/, "");
    return ends.map((end) => `${from}${end}`).find((each) => this.cards.has(each));
  }
}

/**
 * The declarations of some files, as `tsc` prints them. For a file whose types it cannot print,
 * its own text counts.
 */
function printed({ root }: Typed.App, { program }: Project, cards: Cards, paths: string[]) {
  const code = paths.filter((path) => cards.get(path)?.isCode && !path.endsWith(".json"));
  const { outputFiles, diagnostics } = program.getDeclarationEmit(
    code.map((path) => join(root, path)),
  );
  const broken = new Set<string | undefined>(diagnostics.map(({ fileName }) => fileName));
  const texts = new Map<string | undefined, string>(
    [...outputFiles.values()].map(({ sourceFileName, text }) => [sourceFileName, text]),
  );

  return paths.map((path): [string, Files.Shape] => {
    const file = join(root, path);
    const text = broken.has(file) ? undefined : texts.get(file);
    if (text !== undefined) return [path, { text: hashOf(text), names: modulesIn(text) }];
    return [path, { text: cards.get(path)?.text ?? "" }];
  });
}

/**
 * The state of each file. As in `tsc --incremental`, declarations are printed again only for a file
 * that is in another state: with another text, or when it sees another type. So an edit inside a
 * function changes one file, and the files that import it stay as they are.
 */
function statesOf(app: Typed.App, project: Project, cards: Cards, types: Types, last: Files.Last) {
  const stateOf = (path: string) => {
    const own = types.ownOf(path);
    return hashOf([path, cards.get(path)?.text, ...own.to, types.from(own)].join("\n"));
  };

  const done = new Set<string>();
  for (;;) {
    const states = new Map([...cards.keys()].map((path) => [path, stateOf(path)]));
    const open = [...states].flatMap(([path, state]) =>
      done.has(path) || state === last[path]?.state ? [] : [path],
    );
    if (!open.length) return states;

    for (const [path, shape] of printed(app, project, cards, open)) {
      done.add(path);
      types.shapes.set(path, shape);
    }
  }
}

/** Each of the app's files as it is now, by path from the root, in the order of the program. */
export function filesOf(app: Typed.App, project: Project, code: Code, last: Files.Last): Files.All {
  const { root, held } = app;
  const cardAt = (file: string): [string, Files.Card][] => {
    const path = code.pathFrom(file);
    const text = hashOf(readFileSync(file, "utf8"));
    const known = last[path]?.card;
    if (known?.text === text) return [[path, known]];

    const source = code.sourceAt(path);
    return source ? [[path, cardOf(source, path, text)]] : [];
  };
  const cards = new Map([...held].filter((file) => isOwn(root, file)).flatMap(cardAt));

  const types = new Types(app, cards, importsOf(app, project, code, cards), last);
  const states = statesOf(app, project, cards, types, last);
  const files = [...cards].map(([path, card]): [string, Files.File] => [
    path,
    { card, shape: types.shapes.get(path), state: states.get(path) ?? "" },
  ]);
  return {
    files: new Map(files),
    typesFrom: (start) => types.from(start),
    fileAt: (path) => types.fileAt(path),
  };
}

/** The files that the graph reads, when no fact of them is kept: only their names are asked. */
export function plainFiles({ root, held }: Typed.App, code: Code): Files.All {
  const own = [...held].filter((file) => isOwn(root, file)).map((file) => code.pathFrom(file));
  const files = own.filter(isAppFile).flatMap((path): [string, Files.File][] => {
    const source = code.sourceAt(path);
    return source ? [[path, { card: cardOf(source, path, ""), state: "" }]] : [];
  });
  return { files: new Map(files), typesFrom: () => "", fileAt: () => undefined };
}
