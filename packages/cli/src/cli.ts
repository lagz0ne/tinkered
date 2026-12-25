#!/usr/bin/env node
import { main } from "./main";

if (import.meta.main) {
  const { fetch, dev, walk, ...now } = main(process.argv.slice(2), process.cwd());
  const { code, out, err } = walk ? await walk() : now;

  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = dev ? await dev() : code;
  fetch?.drop();
}
