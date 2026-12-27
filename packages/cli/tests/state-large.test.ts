import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

/** Functions with one name, each with a call of it that may be of any of them. */
const many = Array.from({ length: 5000 }, (_, at) => [
  `const box${at} = { open(each: { status: string }) { each.status = "a"; } };`,
  `const use${at} = (box: { open(each: { status: string }): void }, each: { status: string }) => box.open(each);`,
]).flat();

const rows: Record<string, Form> = {
  byMany: {
    beside: many.join("\n"),
    go: `use1(box1, row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
};

/** One link for each function and each call was 47 million on a large app (ADR 0233). */
test("thousands of functions with one name are read in seconds", { timeout: 15_000 }, () => {
  expect(linesOf(rows)).toEqual(expected(rows));
});

const fields = Array.from({ length: 9000 }, (_, at) => `f${at}`);

/** One name after the other holds the same object, and the code changes a field of it by each. */
const chained: Record<string, Form> = {
  byChain: {
    beside: [
      `type Wide = { status: string; ${fields.map((field) => `${field}?: string`).join("; ")} };`,
      `const link0: Wide = { status: "a" };`,
      ...fields.map(
        (field, at) => `const link${at + 1} = link${at}; link${at + 1}.${field} = "a";`,
      ),
      `link${fields.length}.status = "c";`,
    ].join("\n"),
    go: `if (row.status !== link0.status) return; await to("b");`,
    lines: ["any>b by"],
  },
};

/** Each name was read again for each change after it: 40 million steps here (ADR 0233). */
test("a change goes through thousands of names in seconds", { timeout: 15_000 }, () => {
  expect(linesOf(chained)).toEqual(expected(chained));
});
