import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** Core, as an app installs it: the graph reads its operations by Core's own names. */
const core = realpathSync(at("node_modules/@tinkered/core"));

/**
 * TypeScript 7.1, the first with content mappers: the copy the CLI reads its API from. The
 * workspace's own `typescript` is 7.0, which has none.
 */
const typescript = realpathSync(at("node_modules/typescript-api"));

/** A test that starts the compiler. */
const slow = { timeout: 60_000 };

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/**
 * A content mapper as small as the protocol allows (TypeScript 7.1): JSON-RPC with
 * `Content-Length` frames on stdin and stdout. It maps a `.kinds` file, one kind a line, to a
 * module whose `answer` is the union of those kinds, as Reylo maps a `.sql` file to its rows.
 */
const mapper = String.raw`
let buffer = Buffer.alloc(0);
const answers = {
  initialize: () => ({ positionEncoding: "utf-8", diagnosticSource: "kinds" }),
  openProject: () => ({}),
  closeProject: () => null,
  transform: ({ content }) => {
    const kinds = content.split("\n").filter(Boolean).map((kind) => "{ kind: \"" + kind + "\" }");
    return { extension: ".ts", text: "export declare const answer: " + kinds.join(" | ") + ";\n" };
  },
};
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const end = buffer.indexOf("\r\n\r\n");
    if (end === -1) return;
    const length = Number(/Content-Length: *(\d+)/i.exec(buffer.subarray(0, end).toString())[1]);
    if (buffer.length < end + 4 + length) return;
    const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString());
    buffer = buffer.subarray(end + 4 + length);
    if (message.id === undefined) continue;
    const result = answers[message.method](message.params);
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
    process.stdout.write("Content-Length: " + body.length + "\r\n\r\n");
    process.stdout.write(body);
  }
});
`;

/** An app whose tsconfig lists the `.kinds` mapper, with `tinker.json` as given. */
function appOf(tinker: Record<string, unknown>, files: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-mapper-"));
  folders.push(folder);

  const all: Record<string, string> = {
    "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
    "tinker.json": JSON.stringify(tinker),
    "tsconfig.json": JSON.stringify({
      extends: at("base/tsconfig.json"),
      compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
      include: ["src"],
      contentMappers: [{ package: "kinds-mapper" }],
    }),
    "node_modules/kinds-mapper/package.json": JSON.stringify({
      name: "kinds-mapper",
      version: "1.0.0",
      typescript: {
        contentMapper: {
          exec: ["node", "mapper.mjs"],
          extensions: [".kinds"],
          compilerOptions: [],
        },
      },
    }),
    "node_modules/kinds-mapper/mapper.mjs": mapper,
    "src/answer.kinds": "moved\ngone\n",
    "src/pick.ts": [
      `import { operation } from "@tinkered/core";`,
      ``,
      `import { answer } from "./answer.kinds";`,
      ``,
      `export const pick = operation({ label: "pick", run: () => answer });`,
      ``,
    ].join("\n"),
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  mkdirSync(join(folder, "node_modules/.bin"), { recursive: true });
  symlinkSync(join(typescript, "bin/tsc"), join(folder, "node_modules/.bin/tsc"));
  mkdirSync(join(folder, "node_modules/@tinkered"), { recursive: true });
  symlinkSync(core, join(folder, "node_modules/@tinkered/core"), "dir");
  return folder;
}

/** The `types` stage's findings, as `rule path:line`. */
function typeFindings(folder: string) {
  const report = JSON.parse(main(["check", folder, "--json"], "/").out);
  const findings: { path: string; line: number; rule: string }[] = report.findings ?? [];
  return { stage: report.stage, found: findings.map((f) => `${f.rule} ${f.path}:${f.line}`) };
}

/** A use that only the mapped type can refuse: `answer.kind` is "moved" or "gone". */
const narrow = {
  "src/narrow.ts": `import { answer } from "./answer.kinds";\nexport const kind: "moved" = answer.kind;\n`,
};

test(
  "with no runExternalCode, a tsconfig that lists a mapper fails the types stage: TS18068",
  slow,
  () => {
    expect(typeFindings(appOf({}, narrow))).toEqual({
      stage: "types",
      found: ["TS18068 tsconfig.json:1"],
    });
  },
);

test(
  "runExternalCode: true lets tsc run the mapper: the mapped type refuses a wrong use",
  slow,
  () => {
    expect(typeFindings(appOf({ runExternalCode: true }, narrow))).toEqual({
      stage: "types",
      found: ["TS2322 src/narrow.ts:2"],
    });
  },
);

test(
  "runExternalCode: true lets the graph read the mapped type: each kind is an exit",
  slow,
  () => {
    const graph = (tinker: Record<string, unknown>) =>
      main(["graph", appOf(tinker)], "/")
        .out.split("\n")
        .filter((line) => line.startsWith("pick "));

    expect(graph({ runExternalCode: true })).toEqual([
      expect.stringMatching(/^pick exits\{gone,moved\} /),
    ]);
    expect(graph({ runExternalCode: false })).toEqual([
      expect.stringMatching(/^pick exits\{value\} /),
    ]);
  },
);

test("runExternalCode is true or false; any other value stops the run with exit 2", () => {
  expect(main(["check", appOf({ runExternalCode: "yes" })], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker.json: `runExternalCode` is true or false\n",
  });
});

test("machine code: the app's plugin reads the mapped file, and Bun starts no mapper", slow, () => {
  const build = { server: ["src/host.ts"], plugins: ["./kinds.ts"], aot: true };
  const folder = appOf(
    { runExternalCode: true, build },
    {
      "src/host.ts": `import { answer } from "./answer.kinds";\nconsole.log(answer.kind);\n`,
      "kinds.ts": [
        `export default {`,
        `  name: "kinds",`,
        `  setup(build) {`,
        `    build.onLoad({ filter: /\\.kinds$/ }, () => ({`,
        `      contents: 'export const answer = { kind: "moved" };',`,
        `      loader: "js",`,
        `    }));`,
        `  },`,
        `};`,
      ].join("\n"),
    },
  );

  expect(main(["build", folder], "/")).toMatchObject({ code: 0, err: "" });
  expect(execFileSync(join(folder, "dist/server"), { encoding: "utf8" })).toBe("moved\n");
});
