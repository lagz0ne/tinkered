import { operation, resource } from "@tinkered/core";
import { z } from "zod/mini";

import { compile, loadCompiler } from "./compile";
import type { Compiled } from "./compile";
import { codemirror, texts } from "./modules";
import { bundles, starters } from "./starters";
import {
  bundle,
  debounce,
  dirty,
  files,
  inbox,
  nav,
  project,
  saved,
  status,
  storage,
  theme,
} from "./state";
import type { PlayFile } from "./state";

// The play page's effects, each a resource: the page resolves it, the scope closes it, and its
// `defer` undoes it. React holds no effect of its own.

/**
 * Compiles what is open into `bundle`. A project nobody changed is its starter, and the build
 * compiled that: it needs no compiler here. A result for files that changed since is dropped: the
 * newer compile is on its way. A bundle equal to the last one is "ready" at once; nothing reloads.
 */
export const rebuild = operation({
  label: "play.rebuild",
  depends: {
    files: files.controller,
    dirty: dirty.controller,
    project: project.controller,
    bundle: bundle.controller,
    status: status.controller,
    compile: compile.controller,
  },
  run: async ({ files, dirty, project, bundle, status, compile }, { clock }) => {
    if (!dirty.get()) {
      const code = bundles[project.get()];
      const same = bundle.get() === code;
      bundle.set(code);
      status.set(same ? { kind: "ok", text: "ready" } : { kind: "info", text: "running…" });
      return;
    }

    const asked: PlayFile[] = files.get();
    const started = clock.currentTimeMillis();
    status.set({ kind: "info", text: "compiling…" });

    const out = await compile.run({ input: asked });
    if (files.get() !== asked) return;

    const ms = clock.currentTimeMillis() - started;
    if (!out.ok) status.set({ kind: "error", text: out.message });
    else if (bundle.get() === out.code) status.set({ kind: "ok", text: "ready", ms });
    else {
      bundle.set(out.code);
      status.set({ kind: "info", text: "running…", ms });
    }
  },
});

/**
 * Compiles once at start, then after each edit and `debounce` ms of quiet. A starter just opened
 * does not wait: nobody is typing.
 */
export const bundler = resource({
  label: "play.bundler",
  depends: {
    files: files.controller,
    dirty: dirty.controller,
    rebuild: rebuild.controller,
    debounce: debounce.required,
  },
  factory: ({ files, dirty, rebuild, debounce }, { defer, clock, signal }) => {
    let quiet = new AbortController();
    void rebuild.run();

    defer(
      files.watch(() => {
        quiet.abort();
        quiet = new AbortController();
        clock.sleep(dirty.get() ? debounce : 0, AbortSignal.any([quiet.signal, signal])).then(
          () => rebuild.run(),
          () => undefined,
        );
      }),
    );
    defer(() => quiet.abort());
    return { debounce };
  },
});

const key = "tinker-site:play:v1";

/**
 * Brings back a changed session from `storage`, then keeps every later change there. A clean
 * session gives back only its theme and opens the starter: a newer one reaches a returning visitor.
 */
export const persistence = resource({
  label: "play.persistence",
  depends: {
    storage: storage.required,
    files: files.controller,
    nav: nav.controller,
    dirty: dirty.controller,
    theme: theme.controller,
    project: project.controller,
  },
  factory: ({ storage, files, nav, dirty, theme, project }, { defer }) => {
    let raw: unknown = null;
    try {
      raw = JSON.parse(storage.getItem(key) ?? "null");
    } catch {
      raw = null;
    }

    const kept = saved.safeParse(raw);
    const restored = kept.success && kept.data.dirty;
    if (kept.success) theme.set(kept.data.theme);
    if (restored) {
      const { files: list, active } = kept.data;
      project.set(kept.data.project);
      files.set(list);
      nav.set({
        place: { file: list.some((f) => f.name === active) ? active : list[0].name, offset: 0 },
        back: [],
        forward: [],
      });
      dirty.set(true);
    } else if (!files.get().length) files.set([...starters[project.get()]]);

    const save = () =>
      storage.setItem(
        key,
        JSON.stringify({
          files: files.get(),
          active: nav.get().place.file,
          dirty: dirty.get(),
          project: project.get(),
          theme: theme.get(),
        }),
      );
    defer(files.watch(save));
    defer(nav.watch(save));
    defer(dirty.watch(save));
    defer(theme.watch(save));
    defer(project.watch(save));
    return { restored };
  },
});

/**
 * Loads what an edit needs, before the visitor opens Code: the editor first, then the compiler. A
 * load that fails here is no error: Code and the compile ask for it again.
 */
export const warm = operation({
  label: "play.warm",
  depends: { codemirror, texts, compiler: loadCompiler.controller },
  run: ({ compiler }) => compiler.run(),
});

/** What the preview posts: it ran, or it threw. */
const signalled = z.union([
  z.object({ tinkerPlay: z.literal("ok") }),
  z.object({ tinkerPlay: z.literal("error"), text: z.string() }),
]);

/**
 * Listens to the preview frame and turns what it posts into `status`. Once the project runs, the
 * link is free: `warm` loads the rest.
 */
export const preview = resource({
  label: "play.preview",
  depends: { status: status.controller, warm: warm.controller, inbox: inbox.required },
  factory: ({ status, warm, inbox }, { defer }) => {
    const heard = (event: Event) => {
      const said = signalled.safeParse(event instanceof MessageEvent ? event.data : undefined);
      if (!said.success) return;
      if ("text" in said.data) status.set({ kind: "error", text: said.data.text });
      else {
        status.update((s) => ({ kind: "ok", text: "ready", ms: s.ms }));
        void warm.run().catch(() => undefined);
      }
    };
    inbox.addEventListener("message", heard);
    defer(() => inbox.removeEventListener("message", heard));
    return { listening: true };
  },
});
