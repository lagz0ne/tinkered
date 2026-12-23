import { createScope, data, operation, resource } from "@tinkered/core";
import { expect, test } from "vitest";

import { ScopeProvider, useData, useResource, useRun } from "@/index";

import { deferred } from "./support/deferred";
import { renderText } from "./support/text-root";

const count = data({ label: "count", initial: 0 });

const bump = operation({
  label: "bump",
  depends: { count: count.controller },
  run: ({ count }) => {
    count.set(count.get() + 1);

    return count.get();
  },
});

test("a renderer with no document draws again when an operation writes a cell", async () => {
  const scope = createScope();
  const Count = () => String(useData(count));
  const view = renderText(
    <ScopeProvider scope={scope}>
      <Count />
    </ScopeProvider>,
  );
  await expect.poll(view.text).toBe("0");

  scope.run(bump);

  await expect.poll(view.text).toBe("1");
  view.unmount();
  await scope.close();
});

test("a renderer with no document shows the state of a run", async () => {
  const scope = createScope();
  let press = (): void => undefined;
  const Bump = () => {
    const run = useRun(bump);
    press = run.run;
    return `${run.status}:${run.data}`;
  };
  const view = renderText(
    <ScopeProvider scope={scope}>
      <Bump />
    </ScopeProvider>,
  );
  await expect.poll(view.text).toBe("idle:undefined");

  press();

  await expect.poll(view.text).toBe("success:1");
  view.unmount();
  await scope.close();
});

test("a renderer with no document shows a local resource read when its build settles", async () => {
  const gate = deferred<string>();
  const slow = resource({ label: "slow", factory: () => gate.promise });
  const scope = createScope();
  const Local = () => {
    const query = useResource(slow, { suspense: false });
    return `${query.status}:${query.data}`;
  };
  const view = renderText(
    <ScopeProvider scope={scope}>
      <Local />
    </ScopeProvider>,
  );
  await expect.poll(view.text).toBe("pending:undefined");

  gate.resolve("ready");

  await expect.poll(view.text).toBe("success:ready");
  view.unmount();
  await scope.close();
});
