import { expectTypeOf, test } from "vitest";

import { withTrace, type Observe, type Scope } from "@/index";

type RootObserve = NonNullable<Scope.RootOptions["observe"]>;

test("a root takes a tracing config only from withTrace", () => {
  expectTypeOf(withTrace({ history: 10 })).toExtend<RootObserve>();
  expectTypeOf<Observe.Config>().not.toExtend<RootObserve>();
});
