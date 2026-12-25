#!/usr/bin/env node
import { writeSync } from "node:fs";

import { main, ownSelf } from "./main";
import type { Main } from "./main";

const tell: Main.Self["tell"] = (to, text) => void writeSync(to === "out" ? 1 : 2, text);

if (import.meta.main) {
  const { fetch, dev, walk, ...now } = main(process.argv.slice(2), process.cwd(), {
    ...ownSelf(),
    tell,
  });
  const { code, out, err } = walk ? await walk() : now;

  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = dev ? await dev() : code;
  fetch?.drop();
}
