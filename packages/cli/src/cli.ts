#!/usr/bin/env node
import { main } from "./main";

if (import.meta.main) {
  const { code, out, err, fetch, dev } = main(process.argv.slice(2), process.cwd());
  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = dev ? await dev() : code;
  fetch?.drop();
}
