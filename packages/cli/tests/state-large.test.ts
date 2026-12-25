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
