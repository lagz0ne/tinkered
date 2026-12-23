// The warm process: `bun worker.mjs <package> <options>`. It takes one job
// at a time from runner.mjs, over IPC. Each mutant gets a world of its own.
import { forDryRun, forMutants } from "./compile.mjs";
import { Host, World } from "./world.mjs";

const NONE = -1;
/** A kill by a test that forces garbage collection must hold this many times. */
const GC_REPEATS = 3;

const [root, options] = [process.argv[2], JSON.parse(process.argv[3])];
let host;
let hits = 0;
let hitLimit = Infinity;

const beat = (test) => process.send({ beat: test.id });
const fileOf = (id) => id.slice(0, id.indexOf(" "));
const message = (error) => String(error?.message ?? error);

function hit() {
  if (++hits > hitLimit) throw new Error("Hit limit reached");
  return true;
}

process.on("unhandledRejection", (error) => host?.stray?.(error));
process.on("uncaughtException", (error) => host?.stray?.(error));

/** Loads the tests of one file. A stray rejection at load is a failure too. */
async function loadTests(world, file) {
  let stray;
  host.stray = (error) => (stray ??= { error });
  const tests = await world.loadFile(file);
  host.stray = undefined;

  if (stray) throw stray.error;
  return tests;
}

function newWorld(mutant) {
  host.mutant = mutant;
  hits = 0;
  const world = new World(host);
  world.loadCore();
  return world;
}

/** Runs tests in this order, in one world, until one fails. */
async function runAll(mutant, ids, onTest = () => {}) {
  let id;
  try {
    const world = newWorld(mutant);
    for (id of ids) {
      onTest();
      beat({ id });

      const tests = await loadTests(world, fileOf(id));
      const test = tests.find((each) => each.id === id);
      const error = test ? await world.run(test) : new Error("The test is gone");
      if (error !== undefined || hits > hitLimit) return { id, error };
    }
  } catch (error) {
    return { id: id ?? ids[0], error };
  }
}

const forcesGc = (id) => /\bgc\(/.test(host.modules.get(`${root}/${fileOf(id)}`));

/** True when the test fails alone with the mutant, and passes alone without it. */
async function failsAlone(mutant, id) {
  for (let times = forcesGc(id) ? GC_REPEATS : 1; times > 0; times--) {
    if (!(await runAll(mutant, [id]))) return false;
  }
  return !(await runAll(NONE, [id]));
}

/** Tests that fail out of their file's order with no mutant: they run in a world of their own. */
let loners = new Set();

/** Finds the loners: runs every test once more, the fast ones first. */
async function findLoners(tests) {
  let ids = tests.toSorted((a, b) => a.ms - b.ms).map(({ id }) => id);
  while (ids.length > 0) {
    const failure = await runAll(NONE, ids);
    if (failure === undefined) return;
    loners.add(failure.id);
    ids = ids.slice(ids.indexOf(failure.id) + 1);
  }
}

/** The fast pass: the likely killers first. A failure counts when the test alone confirms it.
 * Answers "unsure" when a test failed and did not confirm: the order may be the cause. */
async function fastPass(mutant, ids, onTest) {
  const crowd = ids.filter((id) => !loners.has(id));
  const failure = await runAll(mutant, crowd, onTest);
  if (failure === undefined) return lonersPass(mutant, ids, onTest);
  if (hits > hitLimit || (await failsAlone(mutant, failure.id))) return failure;

  if (!(await runAll(NONE, crowd.slice(0, crowd.indexOf(failure.id) + 1)))) return "unsure";
  loners.add(failure.id);
  return fastPass(mutant, ids, onTest);
}

async function lonersPass(mutant, ids, onTest) {
  for (const id of ids) {
    if (!loners.has(id)) continue;
    onTest();
    const failure = await runAll(mutant, [id]);
    if (failure && !(await runAll(NONE, [id]))) return failure;
  }
}

/** The slow pass, in the order `bun test` runs: the dry run was green in it. */
async function orderedPass(mutant, ids, onTest) {
  const failure = await runAll(mutant, ids, onTest);
  if (failure === undefined || hits > hitLimit) return failure;
  if (forcesGc(failure.id) && !(await failsAlone(mutant, failure.id))) {
    return orderedPass(
      mutant,
      ids.filter((id) => id !== failure.id),
      onTest,
    );
  }
  const before = ids.slice(0, ids.indexOf(failure.id) + 1);
  return (await runAll(NONE, before)) ? undefined : failure;
}

/** `likely` has the test ids with the likely killers first, `ordered` in the order of `bun test`. */
async function runMutant({ mutant, likely, ordered, limit }) {
  let ran = 0;
  const onTest = () => ran++;
  hitLimit = limit ?? Infinity;
  let failure = await fastPass(mutant, likely, onTest);
  if (failure === "unsure") failure = await orderedPass(mutant, ordered, onTest);

  if (failure === undefined) return { status: "survived", nrOfTests: likely.length };
  if (hits > hitLimit) return { status: "timeout", reason: `Hit limit reached (${hits})` };

  const killed = { status: "killed", killedBy: [failure.id], nrOfTests: ran };
  return { ...killed, failureMessage: message(failure.error) };
}

/** The mutants hit since the last call, as `{ id: hits }`. */
function takeHits() {
  const taken = {};
  host.cover.forEach((count, id) => {
    if (count > 0) taken[id] = count;
  });

  host.cover.fill(0);
  return taken;
}

/** Runs every test with no mutant. Answers the hits of Core's load, of each file's load and of each
 * test apart. */
async function dryRun() {
  host.use(forDryRun);
  host.cover = new Uint32Array(mutantCount());
  const world = newWorld(NONE);
  const reach = { core: takeHits(), files: {}, tests: {} };

  const tests = [];
  for (const file of host.testFiles) {
    tests.push(...(await loadTests(world, file)));
    reach.files[file] = takeHits();
  }

  const results = [];
  for (const test of tests) {
    beat(test);
    const start = performance.now();
    const error = await world.run(test);
    const ms = performance.now() - start;

    results.push({ id: test.id, ms, failure: error === undefined ? undefined : message(error) });
    reach.tests[test.id] = takeHits();
  }

  host.use(forMutants);
  await findLoners(results);
  return { tests: results, reach, loners: [...loners] };
}

function mutantCount() {
  let last = 0;
  for (const text of host.modules.values()) {
    for (const [, id] of text.matchAll(/stryMutAct_9fa48\("(\d+)"\)/g)) {
      last = Math.max(last, Number(id));
    }
  }
  return last + 1;
}

const JOBS = {
  start({ modules, alone }) {
    host = new Host(root, modules, options);
    loners = new Set(alone);
    host.hit = hit;
    host.use(forMutants);
  },
  dryRun,
  mutant: runMutant,
};

process.on("message", async ({ job, value }) => {
  try {
    process.send({ result: await JOBS[job](value) });
  } catch (error) {
    process.send({ error: error?.stack ?? message(error) });
  }
});

process.send({ ready: true });
