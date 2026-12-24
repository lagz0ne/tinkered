import { resource } from "@tinkered/core";

// What the editor needs, in files of their own: the preview shows before they load.

/** CodeMirror and its themes. */
export const codemirror = resource({
  label: "module:./codemirror",
  factory: () => import("./codemirror"),
});

/** The library's files. */
export const texts = resource({ label: "module:./texts", factory: () => import("./texts") });
