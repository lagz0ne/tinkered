import { data, tag } from "@tinkered/core";
import { z } from "zod/mini";

// The play page's state. Only the play ops and services write it; the page draws it.

/** One editor tab: one file of the project the preview runs. */
export type PlayFile = { name: string; content: string };

/** A project's files as it starts: at least one, and the first is the entry. */
export type Starter = readonly [PlayFile, ...PlayFile[]];

/** The ocean's entry. The bundler starts at the first tab; others are reached by import. */
export const entry = "main.tsx";

/** Which project is open. */
export const projectName = z.enum(["ocean", "welcome"]);

export type ProjectName = z.infer<typeof projectName>;

/** The open project. */
export const project = data<ProjectName>({ label: "play.project", initial: "ocean" });

/** What the bottom line says: compiling, running, ready, or the error. `ms` is the last compile. */
export type Status = { kind: "ok" | "error" | "info"; text: string; ms?: number };

/** A tab as it is kept. */
const playFile = z.object({ name: z.string(), content: z.string() });

/** A session as it is kept. `dirty` marks a changed project; a clean one yields to a new starter. */
export const saved = z.object({
  files: z.tuple([playFile], playFile),
  active: z.string(),
  dirty: z.boolean(),
  project: z.catch(projectName, "ocean"),
  theme: z.catch(z.enum(["github-light", "github-dark", "one-dark"]), "github-light"),
});

export type Saved = z.infer<typeof saved>;

/** The open files, one per tab: none until the page brings a session or a starter. */
export const files = data<PlayFile[]>({ label: "play.files", initial: [] });

/** A spot in a file: the tab or library source, and the character offset in it. */
export type Place = { file: string; offset: number };

/**
 * Where the editor stands: `place` is on screen; `back` holds where it came from, newest last;
 * `forward` holds what a step back undid. A jump adds to `back` and clears `forward`.
 */
export type Nav = { place: Place; back: Place[]; forward: Place[] };

export const nav = data<Nav>({
  label: "play.nav",
  initial: { place: { file: entry, offset: 0 }, back: [], forward: [] },
});

/** True once the visitor changed the project; reset clears it. */
export const dirty = data<boolean>({ label: "play.dirty", initial: false });
/** The editor's colours. A clean session keeps it too. */
export type Theme = Saved["theme"];
export const theme = data<Theme>({ label: "play.theme", initial: "github-light" });
/** Play shows the preview alone; code shows the editor beside it. */
export const view = data<"play" | "code">({ label: "play.view", initial: "play" });

export const status = data<Status>({
  label: "play.status",
  initial: { kind: "info", text: "starting…" },
});

/** The last bundle that compiled: what the preview runs. */
export const bundle = data<string | null>({ label: "play.bundle", initial: null });

/** Where a session is kept: the Web Storage shape. The page's cmd passes `localStorage`. */
export const storage = tag<Pick<Storage, "getItem" | "setItem">>({ label: "play.storage" });
/** Ms of quiet after an edit before the bundler compiles. */
export const debounce = tag<number>({ label: "play.debounce" });
/** Where the browser loads the compiler from; in Bun (tests) esbuild finds its own. */
export const wasm = tag<string | null>({ label: "play.wasm" });
/** The tab showing its rename box, if any. */
export const renaming = data<string | null>({ label: "play.renaming", initial: null });
/** Where the preview's messages arrive: the page's `window`; a test passes an `EventTarget`. */
export const inbox = tag<EventTarget>({ label: "play.inbox" });
