import { expect, test } from "vitest";

import * as core from "@/index";

test("the main entry keeps test helpers in the testing entry", () => {
  expect(
    Object.keys(core).filter(
      (name) => name === "makeTestClock" || name === "makeTestRandom" || name === "preset",
    ),
  ).toEqual([]);
});
