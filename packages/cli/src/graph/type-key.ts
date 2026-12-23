import type { Node, SourceFile } from "typescript-api/ast";
import {
  isClassDeclaration,
  isEnumDeclaration,
  isInterfaceDeclaration,
  isTypeAliasDeclaration,
  isTypeParameterDeclaration,
} from "typescript-api/ast/is";
import { TypeFormatFlags } from "typescript-api/sync";
import type { Type } from "typescript-api/sync";

import type { Files } from "@/files";
import { hashOf } from "@/hash";
import type { Kept } from "@/kept";
import { once } from "@/typed";
import type { Typed } from "@/typed";

import type { Code } from "./code";

export declare namespace TypeKey {
  /**
   * A type as a kept fact names it, by the hash of its full `text`. The types that the text names
   * are of the files `to` and of the packages `names`. One that no module gives, as a type of its
   * own that a file does not export, is of the files `holds`.
   */
  type Of = Files.Start & { text: string; holds: readonly string[] };
}

const namesOf = (source: SourceFile, is: (node: Node) => string | undefined) => {
  const names = new Set<string>();
  const visit = (node: Node): void => {
    const name = is(node);
    if (name) names.add(name);
    node.forEachChild(visit);
  };

  visit(source);
  return names;
};

const typeName = (node: Node) =>
  isTypeAliasDeclaration(node) ||
  isInterfaceDeclaration(node) ||
  isClassDeclaration(node) ||
  isEnumDeclaration(node)
    ? node.name?.text
    : undefined;

/** The names of the types that a file declares, also inside a function. */
export const typeNamesIn = (source: SourceFile) => [...namesOf(source, typeName)];

/** The names that stand for any type in a file: `Row` of `<Row>(rows: Row[])`. */
const looseNamesIn = once(
  (source: SourceFile) =>
    namesOf(source, (node) => (isTypeParameterDeclaration(node) ? node.name.text : undefined)),
  new WeakMap<SourceFile, { answer: Set<string> }>(),
);

const inFull = TypeFormatFlags.NoTruncation | TypeFormatFlags.UseFullyQualifiedType;

/** A module that a full type names, and the member of it: `import("/app/src/rows").Row`. */
const named = /\bimport\("([^"]+)"\)(?:\.[\w$]+)*/g;

/** The keys of some types that the code of a file has, asked in one round. */
export function typeKeysOf(
  checker: Typed.Checker,
  { code, kept }: { code: Code; kept: Kept },
  path: string,
  types: readonly Type[],
): TypeKey.Of[] {
  const source = code.sourceAt(path);
  const loose = source && looseNamesIn(source);
  const texts = checker.inRounds(types, (api, type) =>
    api.typeToString.gen(type, undefined, inFull),
  );

  return texts.map((text) => {
    const modules = [...new Set([...text.matchAll(named)].map(([, name = ""]) => name))];
    const own = modules.filter((name) => name.startsWith("/") && !name.includes("/node_modules/"));
    const found = own.map((name) => kept.fileAt(code.pathFrom(name)));

    const words = new Set(text.replaceAll(named, "").match(/[A-Za-z_$][\w$]*/g));
    const isOpen = found.includes(undefined) || [...words].some((word) => loose?.has(word));
    return {
      text: hashOf(text),
      to: found.filter((each) => each !== undefined),
      names: modules.flatMap((name) => (own.includes(name) ? [] : [moduleOf(name)])),
      holds: [...(isOpen ? [path] : []), ...kept.filesWithType(words)],
    };
  });
}

/** The name of a module by the full path of its file in a package. */
const moduleOf = (name: string) =>
  name.slice(name.lastIndexOf("/node_modules/") + 1).replace("node_modules/", "");
