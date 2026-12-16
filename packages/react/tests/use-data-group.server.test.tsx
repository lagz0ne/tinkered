import { createScope, data } from "@tinkered/core";
import { renderToString } from "react-dom/server";
import { expect, expectTypeOf, test } from "vite-plus/test";

import { ScopeProvider, useData } from "@/index";

const price = data({ label: "price", initial: 3 });
const currency = data({ label: "currency", initial: "USD" });

test("a server group reads both values in the session", async () => {
  const scope = createScope();
  const session = scope.createSession();
  session.controller(currency).set("EUR");

  function Quote(): React.ReactElement {
    const text = useData([price, currency], ([n, unit]) => n.toFixed() + unit);
    return <p>{text}</p>;
  }

  const html = renderToString(
    <ScopeProvider scope={session}>
      <Quote />
    </ScopeProvider>,
  );

  expect(html).toContain("3EUR");
  await session.close();
  await scope.close();
});

test("the group infers each position and rejects variable lengths and keeps the value tuple read-only", async () => {
  function Quote(): null {
    const values = useData([price, currency]);
    expectTypeOf(values).toEqualTypeOf<readonly [number, string]>();
    return null;
  }

  const scope = createScope();
  renderToString(
    <ScopeProvider scope={scope}>
      <Quote />
    </ScopeProvider>,
  );

  await scope.close();

  type Pair = readonly [typeof price, typeof currency];
  type Open = readonly [...Pair, ...(typeof price)[]];
  expectTypeOf(useData<Pair>).toExtend<(cells: Pair) => readonly [number, string]>();
  expectTypeOf(useData<Open>).not.toExtend<(cells: Open) => unknown>();
  expectTypeOf(useData<Pair>).not.toExtend<(cells: Pair) => [number, string]>();
});
