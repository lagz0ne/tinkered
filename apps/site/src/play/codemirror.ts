import { javascript } from "@codemirror/lang-javascript";
import { Annotation, Compartment, EditorState, Prec } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import { githubDark, githubLight } from "@uiw/codemirror-theme-github";
import { basicSetup } from "codemirror";

/** The part of CodeMirror that Play's editor uses, in one file, so it loads as one. */
export const parts = {
  Annotation,
  basicSetup,
  Compartment,
  EditorState,
  EditorView,
  javascript,
  Prec,
};

/** The editor's colours, by theme name. */
export const themes = {
  "github-light": githubLight,
  "github-dark": githubDark,
  "one-dark": oneDark,
};
