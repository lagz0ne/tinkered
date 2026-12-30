import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, afterEach, expect, test, vi } from "vitest";

import { main } from "@/index";

// `tinker dev` (ADR 0220), as an app runs it: the real Vite and the real Bun. `tinker build` is
// gone (ADR 0241). The apps are small: one page, one server, one table.

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** The packages beside this one: Stryker runs these tests in a copy that has none beside it. */
const packages = dirname(realpathSync(at("node_modules/@tinkered/core")));

/** A test that runs the app's own tests, or its page and server. */
const slow = { timeout: 60_000 };

const folders: string[] = [];
const children: ChildProcess[] = [];

afterAll(() => {
  for (const child of children) child.kill();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const files = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      target: "esnext",
      module: "esnext",
      moduleResolution: "bundler",
      strict: true,
      skipLibCheck: true,
      types: ["bun"],
      paths: { "@/*": ["./src/*"] },
    },
    include: ["src", "cmds"],
  }),
  "tinker.json": JSON.stringify({
    build: { page: "cmds/index.html", server: ["cmds/host.ts"] },
  }),
  "vite.config.ts": [
    `import { defineConfig } from "vite-plus";`,
    `import { tinker } from ${JSON.stringify(at("src/vite.ts"))};`,
    `export default defineConfig({ plugins: [tinker()], logLevel: "silent" });`,
  ].join("\n"),
  "cmds/index.html": `<title>Mail</title><script type="module" src="./page.ts"></script>\n`,
  "cmds/page.ts": `import { title } from "@/title";\ndocument.title = title;\n`,
  "src/title.ts": `export const title = "Mail of today";\n`,
  "src/mail.ts": [
    `import { Database } from "bun:sqlite";`,
    `import { capsule, operation, rpc } from "@tinkered/core";`,
    `import { z } from "zod";`,
    ``,
    `export const db = capsule({`,
    `  label: "db",`,
    `  hooks: {`,
    `    async start({ next }) {`,
    `      await next();`,
    `      const made = new Database(":memory:");`,
    `      made.run("create table mail (title text)");`,
    `      return made;`,
    `    },`,
    `  },`,
    `});`,
    `const titles = operation({`,
    `  label: "mail.titles",`,
    `  depends: { db },`,
    `  run: ({ db }) => db.query<{ title: string }, []>("select title from mail").all(),`,
    `});`,
    `const list = operation({`,
    `  label: "mail.list",`,
    `  input: z.null(),`,
    `  depends: { titles },`,
    `  run: ({ titles }) => titles.run().map(({ title }) => title),`,
    `});`,
    `const add = operation({`,
    `  label: "mail.add",`,
    `  input: z.string(),`,
    `  depends: { db },`,
    `  run: ({ db }, { input }) => void db.query("insert into mail values (?)").run(input),`,
    `});`,
    `export const api = rpc({`,
    `  list: { input: z.null(), output: z.array(z.string()) },`,
    `  add: { input: z.string(), output: z.undefined() },`,
    `});`,
    `export const ops = { list, add };`,
  ].join("\n"),
  "cmds/host.ts": [
    `import { http, serve } from "@tinkered/bun";`,
    `import { pagesOf } from "@tinkered/bun/pages";`,
    `import { createScope, withTrace } from "@tinkered/core";`,
    ``,
    `import { api, db, ops } from "@/mail";`,
    ``,
    `const web = http.server({ path: "/rpc", services: [api] });`,
    `const app = await createScope({`,
    `  observe: withTrace({ export: ({ name }) => console.log("run " + name) }),`,
    `  capsules: [`,
    `    serve({ port: 0, pages: pagesOf({}), handlers: [web] }),`,
    `    db,`,
    `    web,`,
    `    api({ implement: ops }),`,
    `  ],`,
    `}).ready;`,
    `console.log("at " + app.resolve(serve.url).get());`,
  ].join("\n"),
};

/** A port nothing listens on now. */
async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  probe.close();
  return typeof address === "object" && address ? address.port : 0;
}

function appOf(more: Record<string, string> = {}) {
  const app = mkdtempSync(join(tmpdir(), "tinker-dev-"));
  folders.push(app);
  for (const [path, text] of Object.entries({ ...files, ...more })) {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  }

  mkdirSync(join(app, "node_modules/@tinkered"), { recursive: true });
  mkdirSync(join(app, "node_modules/@types"), { recursive: true });
  const linked = {
    "@tinkered/core": join(packages, "core"),
    "@tinkered/bun": join(packages, "bun"),
    "@types/bun": at("node_modules/@types/bun"),
    zod: at("node_modules/zod"),
    "vite-plus": at("node_modules/vite-plus"),
    typescript: at("node_modules/typescript"),
    "typescript-api": at("node_modules/typescript-api"),
    ".bin": at("node_modules/.bin"),
  };
  for (const [name, path] of Object.entries(linked)) {
    symlinkSync(path, join(app, "node_modules", name));
  }
  return app;
}

test("tinker build is no command: it says what makes the page and the server now", () => {
  const app = appOf();

  expect(main(["build", app], "/")).toEqual({
    code: 2,
    out: "",
    err: [
      "tinker build: no such command.",
      "`tinker build` is gone (0.63.0). Make the page",
      "with `vp build`, and the server with `Bun.build`",
      "in a script of your own.",
      "Commands: check, dev, graph,",
      "pins, skill, upgrade.",
      "More: tinker --help",
      "",
    ].join("\n"),
  });
  expect(existsSync(join(app, "dist"))).toBe(false);
});

test("build.plugins and build.aot stop each command, with what to do in their place", () => {
  const moved = [
    [
      { plugins: ["./runtime.ts"] },
      "`build.plugins` is gone with `tinker build` in 0.63.0: give each plugin to `Bun.build` in your own build script, and take the key out",
    ],
    [
      { aot: true },
      "`build.aot` is gone with `tinker build` in 0.63.0: give `compile: { aot: true }` to `Bun.build` in your own build script, and take the key out",
    ],
  ] as const;

  for (const [more, reason] of moved) {
    const build = { page: "cmds/index.html", server: ["cmds/host.ts"], ...more };
    const app = appOf({ "tinker.json": JSON.stringify({ build }) });
    for (const command of ["check", "dev"]) {
      expect(main([command, app], "/")).toEqual({
        code: 2,
        out: "",
        err: `tinker.json: ${reason}\n`,
      });
    }
  }
});

test("an app that names no server is told what to write", () => {
  const app = appOf({ "tinker.json": "{}" });

  expect(main(["dev", app], "/")).toEqual({
    code: 2,
    out: "",
    err: 'tinker.json: `tinker dev` needs `"build": { "server": ["cmds/host.ts"] }`\n',
  });
});

test("a build that is not as tinker.json needs it stops dev, with the reason", () => {
  const faults = [
    [`{ "build": 1 }`, "`build` is an object"],
    [
      `{ "build": { "server": "a.ts" } }`,
      "`build.server` lists the server's entry, then its workers",
    ],
    [`{ "build": { "server": [] } }`, "`build.server` lists the server's entry, then its workers"],
    [`{ "build": { "server": [1] } }`, "`build.server` lists the server's entry, then its workers"],
    [`{ "build": { "page": 1 } }`, "`build.page` is the page's `.html`"],
    [`{ "graph": { "pure": ["zod"] } }`, "`graph.pure` maps a package to a reason"],
  ] as const;

  for (const [text, reason] of faults) {
    const app = appOf({ "tinker.json": text });
    const { code, out, err } = main(["dev", app], "/");
    expect({ code, out }).toEqual({ code: 2, out: "" });
    expect(err).toContain(reason);
  }
});

test("a machine with no bun is told what is missing", async () => {
  const app = appOf();
  vi.stubEnv("PATH", "");

  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(await main(["dev", app], "/").dev?.()).toBe(1);
  const line = ["tinker dev: spawn bun ENOENT"];
  expect(said.mock.calls).toEqual([line, line]);
});

test("dev takes one folder that is there", () => {
  expect(main(["dev", "nowhere"], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker dev: no folder at /nowhere\n",
  });
  expect(main(["dev", "a", "b"], "/")).toMatchObject({ code: 2, out: "" });
  expect(main(["dev", "--fast"], "/").err).toContain("--fast");
});

/** The mail app with a test of its own, as `tinker check` runs it. */
const tested = (...body: string[]) => ({
  "cmds/host.ts": files["cmds/host.ts"].replace(/  observe: .*\n/, ""),
  "vite.config.ts": [
    `import { defineConfig } from "vite-plus";`,
    ``,
    `import { gates } from ${JSON.stringify(at("src/config.ts"))};`,
    ``,
    `export default defineConfig({`,
    `  lint: {`,
    `    ignorePatterns: ["node_modules/**"],`,
    `    options: { typeAware: true },`,
    `    overrides: [{ files: ["src/**"], rules: gates }],`,
    `  },`,
    `});`,
    ``,
  ].join("\n"),
  "tinker.json": JSON.stringify({
    build: { server: ["cmds/host.ts"] },
    tests: "bun test ./tests",
  }),
  "node_modules/@tinkered/cli/package.json": JSON.stringify({
    name: "@tinkered/cli",
    type: "module",
    exports: { "./test": "./test.ts" },
  }),
  "node_modules/@tinkered/cli/test.ts": `export * from ${JSON.stringify(at("src/test.ts"))};\n`,
  "tests/mail.test.ts": [
    `import { exits } from "@tinkered/cli/test";`,
    `import { createScope } from "@tinkered/core";`,
    `import { expect, test } from "bun:test";`,
    ``,
    `import { db, ops } from "@/mail";`,
    ``,
    `test("a mail is in the list", async () => {`,
    `  const app = await createScope({`,
    `    capsules: [exits({ file: process.env.TINKER_EXITS }), db],`,
    `  }).ready;`,
    `  expect(await app.run(ops.list, { input: null })).toEqual([]);`,
    ...body,
    `  expect(await app.run(ops.list, { input: null })).toEqual(["hi"]);`,
    `});`,
  ].join("\n"),
});

test(
  "the check of an app with build has no kept stage: an answer that changes is no finding",
  slow,
  () => {
    const app = appOf(
      tested(
        `  await app.run(ops.add, { input: "no" });`,
        `  expect(await app.run(ops.list, { input: null })).toEqual(["no"]);`,
        `  app.resolve(db).run("update mail set title = 'hi'");`,
      ),
    );

    const { code, out, err } = main(["check", app, "--write"], "/");
    expect(err).toBe("");
    expect(out).not.toContain("kept (");
    expect(out).toContain("tinker check: OK");
    expect(code).toBe(0);
  },
);

/** Asks until the answer is the one looked for, or the test's time is up. */
async function until(ask: () => Promise<unknown>, want: unknown) {
  for (;;) {
    const got = await ask().catch(() => undefined);
    if (JSON.stringify(got) === JSON.stringify(want)) return;
    await new Promise((done) => setTimeout(done, 50));
  }
}

test("dev ends when its server ends, with that code; the server gets the ports", async () => {
  const app = appOf({
    "tinker.json": JSON.stringify({ build: { server: ["cmds/host.ts"] } }),
    "cmds/host.ts": [
      `const { PORT, API_PORT, DEV_PORT, PUBLIC_ORIGIN } = process.env;`,
      `const said = { PORT, API_PORT, DEV_PORT, PUBLIC_ORIGIN, isHot: process.execArgv.includes("--hot") };`,
      `await Bun.write("said.json", JSON.stringify(said));`,
      `process.exit(3);`,
    ].join("\n"),
  });
  const { code, out, err, dev } = main(["dev", app], "/");
  expect({ code, out, err }).toEqual({ code: 0, out: "", err: "" });

  expect(await dev?.()).toBe(3);
  expect(JSON.parse(readFileSync(join(app, "said.json"), "utf8"))).toEqual({
    PORT: "3001",
    API_PORT: "3001",
    DEV_PORT: "5173",
    PUBLIC_ORIGIN: "http://localhost:5173",
    isHot: true,
  });
});

test(
  "dev runs the page and the server, takes an edit, and ends both",
  { timeout: 60_000 },
  async () => {
    const app = appOf({
      "vite.config.ts": files["vite.config.ts"].replace("tinker()", `tinker({ server: ["/rpc"] })`),
      "cmds/host.ts": files["cmds/host.ts"].replace("port: 0", "port: Number(process.env.PORT)"),
    });
    const [page, server] = [await freePort(), await freePort()];
    const env = { ...process.env, DEV_PORT: String(page), API_PORT: String(server), VITEST: "" };
    const dev = spawn("bun", [at("src/cli.ts"), "dev", app], { env, stdio: "ignore" });
    children.push(dev);

    const list = async () => {
      const reply = await fetch(`http://localhost:${page}/rpc/list`, {
        method: "POST",
        body: "null",
        headers: { "x-meta": "{}" },
      });
      return reply.json();
    };
    await until(list, { ok: true, value: [] });
    const html = await fetch(`http://localhost:${page}/`);
    expect(await html.text()).toContain("<title>Mail</title>");

    const mail = join(app, "src/mail.ts");
    writeFileSync(
      mail,
      files["src/mail.ts"].replace("({ title }) => title)", '() => "").concat("edited")'),
    );
    await until(list, { ok: true, value: ["edited"] });

    dev.kill("SIGTERM");
    await once(dev, "exit");
    await expect(fetch(`http://127.0.0.1:${server}/`)).rejects.toThrow();
    await expect(fetch(`http://localhost:${page}/`)).rejects.toThrow();
  },
);
