import { capsule, createScope, data, operation } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { render } from "vitest-browser-react";

import { ScopeProvider, useData } from "@/index";

const point = data<string | null>({ label: "talk.point", initial: "a" });

const clearPoint = operation({
  label: "talk.clearPoint",
  depends: { point: point.controller },
  run: ({ point }) => point.set(null),
});

const talk = capsule({ label: "talk", exports: { point, clearPoint } });

test("useData reads a capsule's cell export and re-renders when the owner's op writes", async () => {
  const scope = createScope({ capsules: [talk] });

  function Point(): React.ReactElement {
    return <p>point:{useData(talk.point) ?? "none"}</p>;
  }

  function Upper(): React.ReactElement {
    return <p>upper:{useData(talk.point, (v) => v?.toUpperCase() ?? "NONE")}</p>;
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Point />
      <Upper />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("point:a")).toBeVisible();
  await expect.element(screen.getByText("upper:A")).toBeVisible();
  await scope.run(talk.clearPoint);
  await expect.element(screen.getByText("point:none")).toBeVisible();
  await expect.element(screen.getByText("upper:NONE")).toBeVisible();

  await scope.close();
});
