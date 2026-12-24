import welcomeBundle from "@examples/welcome/cmds/page.ts?bundle";

import { welcomeFiles } from "@/open/files";

import app from "./starter/App.tsx?raw";
import draw from "./starter/draw.ts?raw";
import engine from "./starter/engine.ts?raw";
import loop from "./starter/loop.ts?raw";
import oceanBundle from "./starter/main.tsx?bundle";
import main from "./starter/main.tsx?raw";
import ocean from "./starter/ocean.ts?raw";
import scene from "./starter/Scene.tsx?raw";
import state from "./starter/state.ts?raw";
import style from "./starter/style.ts?raw";
import type { PlayFile, ProjectName, Starter } from "./state";

// The projects' files as text. Only the page's own code imports this file: the texts load with
// `/play`, not with the site's first page.

/** The starter project: the tile ocean in starter/, real modules checked by the site's tsc. */
export const starter: Starter = [
  { name: "main.tsx", content: main },
  { name: "ocean.ts", content: ocean },
  { name: "state.ts", content: state },
  { name: "engine.ts", content: engine },
  { name: "draw.ts", content: draw },
  { name: "loop.ts", content: loop },
  { name: "App.tsx", content: app },
  { name: "Scene.tsx", content: scene },
  { name: "style.ts", content: style },
];

// The welcome mail's src/ files, as tabs named by their path under src/.
const welcomeSources: PlayFile[] = [];

for (const [path, content] of Object.entries(welcomeFiles)) {
  if (path.startsWith("src/")) welcomeSources.push({ name: path.slice("src/".length), content });
}

/**
 * The welcome mail: examples/welcome as the repo has it, with its page cmd as the first tab. A tab
 * is named by its path under src/, so `@/mail` finds `mail/index.ts`.
 */
export const welcomeStarter: Starter = [
  { name: "page.ts", content: welcomeFiles["cmds/page.ts"] ?? "" },
  ...welcomeSources,
];

/** The projects the page offers, each with its starter files; the first file is the entry. */
export const starters: Readonly<Record<ProjectName, Starter>> = {
  ocean: starter,
  welcome: welcomeStarter,
};

/** Each starter compiled, as `play.compile` gives it: the build ran it (`?bundle`). */
export const bundles: Readonly<Record<ProjectName, string>> = {
  ocean: oceanBundle,
  welcome: welcomeBundle,
};
