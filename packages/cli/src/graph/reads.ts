import type { Expression, Node } from "typescript-api/ast";
import {
  isCallExpression,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
} from "typescript-api/ast/is";

import { memberName } from "@/typed";
import type { Typed } from "@/typed";

import { doesAt } from "./database";
import { unseen } from "./file";
import { valueIn } from "./names";
import type { Names } from "./names";
import { nameOf } from "./sql";
import { chainOf, statementOf } from "./syntax";
import { tableAt } from "./tables";
import type { Tables } from "./tables";
import { keyText } from "./units";
import { unseenValue } from "./words";
import type { Words } from "./words";

/** Whether a step is a call of drizzle, as `from(pr)`, and no part of an SQL text. */
const isBuilt = ({ at }: Tables.Step) => statementOf(at) === at;

/** The calls that add the rows of another query, which may be of another table. */
const adding = ["union", "unionAll", "intersect", "intersectAll", "except", "exceptAll"];

/** The fields a query picks: of `select({ … }).from(t)`, or of `returning({ … })`. */
function pickedIn(at: Node): Expression | undefined {
  const [returned] = chainOf(at).calls.get("returning") ?? [];
  if (returned || !isCallExpression(at) || !isPropertyAccessExpression(at.expression)) {
    return returned;
  }

  const on = at.expression.expression;
  if (!isCallExpression(on) || !/\.select\w*$/.test(on.expression.getText())) return undefined;
  const [fields] = on.arguments;
  return fields;
}

/** The tables of the rows a statement gives: of its calls, or else the one table of its text. */
function tablesIn(built: readonly Tables.Step[], steps: readonly Tables.Step[]) {
  const tables = [...new Set((built.length ? built : steps).map(({ table }) => table))];
  const isKnown = built.length > 0 || tables.length === 1;
  return isKnown && !tables.includes(unseen) ? tables : undefined;
}

const calleeOf = (node: Node) => (isCallExpression(node) ? node.expression.getText() : "");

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
    const isSent = isCallExpression(node) && doesAt(this.checker, node) === "sent";
    return isSent ? { kind: "read", after } : undefined;
  }

  /**
   * `tx.query.pr.findFirst(…)`: its relations name the table, so the table counts only when it
   * has that name too.
   */
  private related(at: Node, after: string[]): Words.Read | undefined {
    const [, name] = /\.query\.(\w+)\.find(?:First|Many)$/.exec(calleeOf(at)) ?? [];
    return name === undefined ? undefined : { kind: "read", tables: [nameOf(name)], after };
  }

  /**
   * The rows of a statement, or the fields it picks from them. A row of an SQL text over two
   * tables does not say which one a column is of.
   */
  rows(steps: readonly Tables.Step[], after: string[]): Words.Value {
    const built = steps.filter(isBuilt);
    const [first] = built;
    const calls = first && chainOf(first.at).calls;
    if (adding.some((method) => calls?.has(method))) return unseenValue;
    const picked = first && pickedIn(first.at);
    if (picked) return this.fields(picked, after);

    const related = first && this.related(first.at, after);
    return related ?? { kind: "read", tables: tablesIn(built, steps), after };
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
