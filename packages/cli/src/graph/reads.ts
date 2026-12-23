import type { Expression, Node } from "typescript-api/ast";
import {
  isCallExpression,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
} from "typescript-api/ast/is";

import { ownSymbol } from "@/core-code";
import { packageOf } from "@/place";
import { memberName } from "@/typed";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { valueIn } from "./names";
import type { Names } from "./names";
import { chainOf, statementOf } from "./syntax";
import { tableAt } from "./tables";
import type { Tables } from "./tables";
import { keyText } from "./units";
import { unseenValue } from "./words";
import type { Words } from "./words";

/** The methods of a drizzle database that take a query made before. */
const sending = new Set(["execute", "all", "get", "values"]);

/** Whether a step is a call of drizzle, as `from(pr)`, and no part of an SQL text. */
const isBuilt = ({ at }: Tables.Step) => statementOf(at) === at;

/** The fields a query picks: of `select({ … }).from(t)`, or of `returning({ … })`. */
function pickedIn(at: Node): Expression | undefined {
  const [returned] = chainOf(at).calls.get("returning") ?? [];
  if (returned || !isCallExpression(at) || !isPropertyAccessExpression(at.expression)) {
    return returned;
  }
  const on = at.expression.expression;
  const isSelect = isCallExpression(on) && /\.select\w*$/.test(on.expression.getText());
  return isSelect ? on.arguments[0] : undefined;
}

/** What the statements of one run give. `after` are the tables it had locked by then. */
export class Reads {
  private checker: Typed.Checker;
  private names: Names;

  constructor(checker: Typed.Checker, names: Names) {
    this.checker = checker;
    this.names = names;
  }

  /** `tx.execute(query)`: rows of a query that other code made, so of any table. */
  sent(node: Node, after: string[]): Words.Read | undefined {
    if (!isCallExpression(node) || !node.arguments.length) return undefined;
    const { expression } = node;
    if (!isPropertyAccessExpression(expression) || !sending.has(expression.name.text)) {
      return undefined;
    }

    const symbol = ownSymbol(this.checker, expression.name);
    const isDrizzle = symbol?.declarations.some(({ path }) => packageOf(path) === "drizzle-orm");
    return isDrizzle ? { kind: "read", after } : undefined;
  }

  /**
   * The rows of a statement, or the fields it picks from them. A row of an SQL text over two
   * tables does not say which one a column is of.
   */
  rows(steps: readonly Tables.Step[], after: string[]): Words.Value {
    const built = steps.filter(isBuilt);
    const [first] = built;
    const picked = first && pickedIn(first.at);
    if (picked) return this.fields(picked, after);

    const tables = [...new Set((first ? built : steps).map(({ table }) => table))];
    const isKnown = !tables.includes(unseen) && (first !== undefined || tables.length === 1);
    return { kind: "read", tables: isKnown ? tables : undefined, after };
  }

  /** `select({ id: pr.id, user: users })`: a column in each field, or a table's row. */
  private fields(picked: Expression, after: string[]): Words.Value {
    const node = this.names.codeOf(picked);
    if (!isObjectLiteralExpression(node)) return unseenValue;

    const fields: Record<string, Words.Value> = {};
    for (const each of node.properties) {
      const key = keyText(memberName(each));
      const code = valueIn(each);
      if (key !== undefined && code) fields[key] = this.column(code, after);
    }

    const row: Words.Fields = { kind: "record", fields, rest: unseenValue };
    return { kind: "list", items: [], rest: row };
  }

  private column(code: Expression, after: string[]): Words.Value {
    const whole = tableAt(this.checker, code);
    if (whole !== unseen) return { kind: "read", tables: [whole], after };
    if (!isPropertyAccessExpression(code)) return unseenValue;

    const table = tableAt(this.checker, code.expression);
    if (table === unseen) return unseenValue;
    return { kind: "read", tables: [table], after, column: code.name.text };
  }
}
