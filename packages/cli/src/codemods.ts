import { eventTarget } from "./event-target";
import { sizeSplit } from "./size-split";
import type { Typed } from "./typed";

export declare namespace Codemod {
  /** A place a codemod cannot rewrite: the writer moves it by hand, as `why` says when given. */
  type ByHand = { path: string; line: number; why?: string };
  /**
   * What one run gives: the new text of each file it changed, by its path from the app's root,
   * and each place it left to the writer. It writes nothing itself.
   */
  type Result = { texts: ReadonlyMap<string, string>; byHand: readonly ByHand[] };
  /** One codemod: the CLI version that needs it, its name, and its run over the app. */
  type Of = { version: string; name: string; run: (app: Typed.App) => Result };
}

/**
 * Every codemod, in version order (ADR 0192 decision 4). `tinker upgrade --from <v>` runs each
 * one past `v`, up to the CLI's own version.
 */
export const codemods: readonly Codemod.Of[] = [
  { version: "0.37.0", name: "event-target", run: eventTarget },
  { version: "0.64.0", name: "size-split", run: sizeSplit },
];
