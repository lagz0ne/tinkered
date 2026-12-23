import type { CallExpression, Expression, Identifier, Node } from "typescript-api/ast";
import {
  isCallExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isTypeNode,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";

import { constOf } from "@/core-code";
import type { Trace, Typed } from "@/typed";

import { answersOf } from "./functions";
import { symbolOf } from "./names";
import { isCallback } from "./syntax";

/**
 * The calls of a schema that give back what they are given, or fail. Any other one may change a
 * word, as `transform` and `catch` do.
 */
const keeping = new Set(
  [
    "object strictObject looseObject record array tuple union discriminatedUnion intersection",
    "string number int bigint boolean date enum nativeEnum literal unknown any never custom",
    "nullable nullish optional nonoptional readonly brand describe meta register",
    "extend safeExtend merge pick omit partial required strict strip passthrough loose keyof",
    "refine superRefine check min max length nonempty regex includes startsWith endsWith",
    "email url uuid cuid cuid2 ulid nanoid iso datetime time positive negative nonnegative",
    "nonpositive gt gte lt lte multipleOf finite safe or and element unwrap extract exclude",
  ].flatMap((names) => names.split(" ")),
);

/** The schemas of an app, and whether they give a row back as they got it. */
export class PlainSchemas {
  /** Whether a schema changes no word: each call in it is one the graph knows. */
  readonly has: (schema: Expression) => boolean;
  private checker: Typed.Checker;
  /** The parts of the schema now asked. */
  private known = new Map<Node, boolean>();

  constructor(checker: Typed.Checker, trace: Trace) {
    this.checker = checker;
    this.has = trace.once((schema) => {
      this.known = new Map();
      const isSchema = this.checker.getTypeAtLocation(schema).getProperty("safeParse");
      return isSchema !== undefined && this.isPlain(schema);
    });
  }

  private isPlain(node: Node): boolean {
    const known = this.known.get(node);
    if (known !== undefined) return known;

    this.known.set(node, true);
    const isPlain = this.isKept(node);
    this.known.set(node, isPlain);
    return isPlain;
  }

  private isKept(node: Node): boolean {
    if (isCallback(node)) return !isGetAccessorDeclaration(node) || this.isAnswerPlain(node);
    if (isTypeNode(node)) return true;
    if (isIdentifier(node)) return this.isNamed(node);
    if (isPropertyAccessExpression(node)) return this.isPlain(node.expression);
    return isCallExpression(node) ? this.isCalled(node) : this.isMadeOfPlain(node);
  }

  private isMadeOfPlain(node: Node): boolean {
    if (isPropertyAssignment(node)) return this.isPlain(node.initializer);

    let isPlain = true;
    node.forEachChild((child) => {
      isPlain &&= this.isPlain(child);
    });
    return isPlain;
  }

  /** `z.object({ … })`. Drizzle's `createSelectSchema(pr)` has the columns of its table. */
  private isCalled({ expression, arguments: args }: CallExpression) {
    const name = nameOf(expression);
    if (name === "createSelectSchema") return args.length === 1;
    if (name === "lazy") return args.every((each) => this.isAnswerPlain(each));
    return (
      keeping.has(name) && this.isPlain(expression) && args.every((each) => this.isPlain(each))
    );
  }

  /** Whether a function gives a plain schema: `z.lazy(() => row)`, or `get child() { … }`. */
  private isAnswerPlain(node: Node) {
    const answers = answersOf(node);
    return answers.length > 0 && answers.every((each) => this.isPlain(each));
  }

  /** `z`, or a schema in a `const`. A package's own schema, or a parameter, may do anything. */
  private isNamed(name: Identifier) {
    const symbol = symbolOf(this.checker, name);
    if (!symbol) return false;
    if (symbol.flags & (SymbolFlags.Module | SymbolFlags.Enum)) return true;
    const made = constOf(this.checker, symbol.valueDeclaration)?.initializer;
    return made !== undefined && this.isPlain(made);
  }
}

const nameOf = (callee: Expression) =>
  isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
