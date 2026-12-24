import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";

/** The report of an earlier run of the lane. It only orders the tests: each verdict is a new one. */
const reportFile = process.env.FIRST_KILL_REPORT;

/** As many tests as are worth a run of their own before the files run whole. */
const most = 4;

/** Each kill of a report: the file and line of the mutant, what it changed, and the first test. */
function killsOf({ files, testFiles = {} }) {
  const names = new Map(
    Object.entries(testFiles).flatMap(([file, { tests }]) =>
      tests.map(({ id, name }) => [id, `${file}#${name}`]),
    ),
  );

  return Object.entries(files).flatMap(([file, { mutants }]) =>
    mutants
      .filter(({ killedBy }) => names.has(killedBy?.[0]))
      .map(({ location, mutatorName, replacement, killedBy }) => ({
        file,
        line: location.start.line,
        change: `${mutatorName} ${replacement}`,
        test: names.get(killedBy[0]),
      })),
  );
}

const reported = () =>
  reportFile && existsSync(reportFile) ? killsOf(JSON.parse(readFileSync(reportFile, "utf8"))) : [];

/** What the kills are kept by: the file from the package, the line, and the change. */
const placeOf = ({ activeMutant, sandboxFileName }) => ({
  file: relative(process.cwd(), sandboxFileName),
  line: activeMutant.location.start.line,
  change: `${activeMutant.mutatorName} ${activeMutant.replacement}`,
});

/** Which test killed which mutant: in an earlier run, then in this one (PIT keeps the same). */
export class Killers {
  constructor(kills = reported()) {
    this.byFile = Map.groupBy(kills, ({ file }) => file);
  }

  add(options, [test]) {
    const place = placeOf(options);
    this.byFile.set(place.file, [...(this.byFile.get(place.file) ?? []), { ...place, test }]);
  }

  /** The likely killers among these tests, the nearest line first, the same change before another. */
  near(options, tests) {
    const { file, line, change } = placeOf(options);
    const far = (kill) => Math.abs(kill.line - line) + (kill.change === change ? 0 : 0.5);
    const able = new Set(tests);
    const kills = (this.byFile.get(file) ?? []).filter(({ test }) => able.has(test));

    return [...new Set(kills.sort((a, b) => far(a) - far(b)).map(({ test }) => test))].slice(
      0,
      most,
    );
  }
}
