import { expect, test } from "vite-plus/test";

import { createScope, operation } from "@/main";

test("a dep's run handed on by name runs its op (#80)", async () => {
  const flip = operation({ label: "ui.flip", run: () => 7 });
  const later = (work: () => unknown) => work();
  const toggle = operation({
    label: "ui.toggle",
    depends: { flip },
    run: ({ flip }) => later(flip.run),
  });
  const scope = createScope({});
  await scope.ready;

  expect(await scope.run(toggle)).toBe(7);
  await scope.close();
});
