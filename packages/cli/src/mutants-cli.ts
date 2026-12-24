import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { readMutants, weaveInto } from "./mutants";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    lanes: { type: "string", default: "4" },
    before: { type: "string" },
    each: { type: "string", multiple: true, default: [] },
    sample: { type: "string" },
    only: { type: "string" },
    bail: { type: "boolean", default: false },
    reached: { type: "boolean", default: false },
    controls: { type: "string", default: "0" },
    out: { type: "string", default: "/tmp/tinker-mutants" },
    /** Only write the woven copy of the app here, for a search that wakes the mutants itself. */
    weave: { type: "string" },
    /** Which faults: `logic`, `sql`; both with none named. */
    kind: { type: "string", multiple: true },
  },
});

const kinds = (["logic", "sql"] as const).filter(
  (kind) => !values.kind || values.kind.includes(kind),
);

if (values.weave) {
  const files = weaveInto(resolve(positionals[0] ?? "."), resolve(values.weave), kinds);
  const mutants = files.flatMap(({ mutants }) => mutants);
  writeFileSync(join(resolve(values.weave), "mutants.json"), JSON.stringify(mutants));
  console.log(`${files.length} files, ${mutants.length} mutants`);
  process.exit(0);
}

const results = await readMutants(positionals[0] ?? ".", {
  lanes: Number(values.lanes),
  bail: values.bail,
  out: values.out,
  kinds,
  reached: values.reached,
  controls: Number(values.controls),
  each: Object.fromEntries(
    values.each.map((pair) => [
      pair.slice(0, pair.indexOf("=")),
      pair.slice(pair.indexOf("=") + 1),
    ]),
  ),
  ...(values.before ? { before: values.before } : {}),
  ...(values.sample ? { sample: Number(values.sample) } : {}),
  ...(values.only ? { only: values.only } : {}),
});

const control = results.filter(({ id }) => id < -1);
const count = (end: string) => results.filter((each) => each.id >= 0 && each.end === end).length;

console.log(
  `killed ${count("killed")}, timeout ${count("timeout")}, lives ${count("lives")}, no test ${count("no test")}`,
);

console.log(
  `controls ${control.length}, red ${control.filter(({ end }) => end !== "lives").length}`,
);
