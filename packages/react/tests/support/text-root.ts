import { createContext, type ReactNode } from "react";
import createReconciler from "react-reconciler";
import { DefaultEventPriority, NoEventPriority } from "react-reconciler/constants";

type Line = { text: string };
type Screen = { lines: Line[] };

let priority = NoEventPriority;
const noop = (): void => undefined;
const no = (): boolean => false;
const nothing = (): null => null;
const context = {};

/** What Ink and a native window are to React: a renderer that commits, runs effects, and has no
 * `document`. Its views return plain text, so it draws lines and has no elements. */
const reconciler = createReconciler<
  string,
  object,
  Screen,
  Line,
  Line,
  never,
  never,
  never,
  never,
  Line,
  object,
  never,
  ReturnType<typeof setTimeout>,
  -1,
  null,
  null,
  null,
  never,
  never,
  never
>({
  rendererVersion: "0.0.0",
  rendererPackageName: "text-root",
  extraDevToolsConfig: null,
  bindToConsole: () => noop,
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: true,
  noTimeout: -1,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  createInstance: () => ({ text: "" }),
  createTextInstance: (text) => ({ text }),
  appendInitialChild: noop,
  finalizeInitialChildren: no,
  shouldSetTextContent: no,
  getRootHostContext: () => context,
  getChildHostContext: () => context,
  getPublicInstance: (line) => line,
  prepareForCommit: nothing,
  resetAfterCommit: noop,
  preparePortalMount: noop,
  getInstanceFromNode: nothing,
  beforeActiveInstanceBlur: noop,
  afterActiveInstanceBlur: noop,
  prepareScopeUpdate: noop,
  getInstanceFromScope: nothing,
  detachDeletedInstance: noop,
  clearContainer: (screen) => {
    screen.lines = [];
  },
  appendChildToContainer: (screen, line) => {
    screen.lines.push(line);
  },
  removeChildFromContainer: (screen, line) => {
    screen.lines = screen.lines.filter((l) => l !== line);
  },
  hideTextInstance: (line) => {
    line.text = "";
  },
  unhideTextInstance: (line, text) => {
    line.text = text;
  },
  commitTextUpdate: (line, _before, after) => {
    line.text = after;
  },
  NotPendingTransition: null,
  HostTransitionContext: createContext<null>(null),
  setCurrentUpdatePriority: (next) => {
    priority = next;
  },
  getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  resetFormInstance: noop,
  requestPostPaintCallback: noop,
  shouldAttemptEagerTransition: no,
  trackSchedulerEvent: noop,
  resolveEventType: nothing,
  resolveEventTimeStamp: () => -1.1,
  maySuspendCommit: no,
  maySuspendCommitOnUpdate: no,
  maySuspendCommitInSyncRender: no,
  preloadInstance: () => true,
  startSuspendingCommit: nothing,
  suspendInstance: noop,
  suspendOnActiveViewTransition: noop,
  waitForCommitToBeReady: nothing,
  getSuspendedCommitReason: nothing,
});

const raise = (error: unknown): never => {
  throw error;
};

/** Render `node` with no DOM. `text` is what is on the screen now. */
export function renderText(node: ReactNode) {
  const screen: Screen = { lines: [] };
  const root = reconciler.createContainer(
    screen,
    1,
    null,
    false,
    null,
    "",
    raise,
    raise,
    raise,
    noop,
    null,
  );
  reconciler.updateContainer(node, root, null, null);

  return {
    text: () => screen.lines.map((line) => line.text).join("\n"),
    unmount: () => reconciler.updateContainer(null, root, null, null),
  };
}
