import { join, relative } from "node:path";

import type { MemberName, Node, SourceFile } from "typescript-api/ast";
import { isIdentifier, isPrivateIdentifier } from "typescript-api/ast/is";
import type { Project } from "typescript-api/sync";

import { codeIn, once } from "@/typed";
import type { Trace, Typed } from "@/typed";

export declare namespace Code {
  /**
   * A node of the app's code as a text: its file from the root, where it starts and ends, and its
   * kind. A kept fact names a node this way: a node itself is gone when the run ends.
   */
  type Place = string;
}

/** The file of a place. */
export const fileOf = (place: Code.Place) => place.slice(0, place.lastIndexOf(":"));

const isNameNode = (node: Node): node is MemberName =>
  isIdentifier(node) || isPrivateIdentifier(node);

/** The names in a file, by their text. */
const namesIn = once((source: SourceFile) => {
  const names = new Map<string, MemberName[]>();
  for (const node of codeIn(source).filter(isNameNode)) {
    const known = names.get(node.text);
    if (known) known.push(node);
    else names.set(node.text, [node]);
  }
  return names;
}, new WeakMap<SourceFile, { answer: Map<string, MemberName[]> }>());

/** The texts of the names in a file, each once. */
export const textsIn = (source: SourceFile) => [...namesIn(source).keys()];

/** The code of an app's program, by path: a file is read only when a question needs it. */
export class Code {
  readonly trace: Trace;
  private root: string;
  /** The nodes that have a place in this run: the way back to one is short. */
  private nodes = new Map<Code.Place, { answer: Node | undefined }>();
  private pathOf = once(({ fileName }: SourceFile) => this.pathFrom(fileName));

  /** A file of the program, by its path from the root. */
  readonly sourceAt: (path: string) => SourceFile | undefined;

  constructor({ root }: Typed.App, { program }: Project, trace: Trace) {
    this.trace = trace;
    this.root = root;
    this.sourceAt = once((path: string) => program.getSourceFile(join(root, path)));
  }

  readonly pathFrom = once((file: string) => relative(this.root, file).replaceAll("\\", "/"));

  readonly placeOf = once((node: Node): Code.Place => {
    const place = `${this.pathOf(node.getSourceFile())}:${node.pos}-${node.end}-${node.kind}`;
    if (!this.nodes.has(place)) this.nodes.set(place, { answer: node });
    return place;
  });

  /** The node at a place. The reader that asks has code of its file. */
  nodeAt(place: Code.Place) {
    this.trace.add(fileOf(place));
    return this.found(place);
  }

  /** The way down to a node goes by the children that hold it. */
  private readonly found = once((place: Code.Place): Node | undefined => {
    const [pos = 0, end = 0, kind = 0] = place
      .slice(place.lastIndexOf(":") + 1)
      .split("-")
      .map(Number);
    const find = (node: Node): Node | undefined => {
      if (node.pos === pos && node.end === end && node.kind === kind) return node;
      return node.forEachChild((child) =>
        child.pos <= pos && child.end >= end ? find(child) : undefined,
      );
    };
    const source = this.sourceAt(fileOf(place));
    return source && find(source);
  }, this.nodes);

  /** The names in a file that have a text. */
  named(path: string, text: string): readonly MemberName[] {
    this.trace.add(path);
    const source = this.sourceAt(path);
    return (source && namesIn(source).get(text)) ?? [];
  }
}
