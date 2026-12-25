/** The registry: the command makes no error of its own outside it. */
type Payloads = {
  /** The app's `tinker.json` does not have the shape `Check.Config` names. */
  BadConfig: { path: string; reason: string };
  /** The app has a tool's config, but not the tool. */
  MissingTool: { tool: string; reason: string };
  /**
   * The command runs under Bun on Windows, where the TypeScript 7 API it reads types through
   * runs only under Node (ADR 0220).
   */
  NeedsNode: { runtime: string };
  /** A tool failed and printed no finding: its own output says why. */
  ToolFailed: { tool: string; output: string };
  /** A `fail` mutant of `tinker pins`: the run of `callee` inside `op` throws (ADR 0173). */
  Mutant: { op: string; callee: string };
  /** `walk` cannot make values for a field: its schema says too little, and `values` names none. */
  NoValues: { at: string; reason: string };
  /** `walk` got two operations of one name: one of them would never be called. */
  SameName: { reason: string };
  /** Two calls at once were asked of a world that cannot hold their statements. */
  NoGate: { reason: string };
  /** Two lanes of one walk are not alike: they cannot take each other's calls for their own. */
  LanesDiffer: { reason: string };
};

export declare namespace Errors {
  export type Name = keyof Payloads;
  export type Payload<N extends Name> = Payloads[N];
  export type Of<N extends Name = Name> = Error & {
    readonly kind: N;
    readonly payload: Payloads[N];
  };
}

/** The only place the command throws a registry error. Vite prints the message of one of `tinker()`. */
export function raise<N extends Errors.Name>(kind: N, payload: Errors.Payload<N>): never {
  const why = "reason" in payload ? `${kind}: ${payload.reason}` : kind;
  throw Object.assign(new Error(why), { kind, payload });
}

/** Narrow an unknown error to one registry entry; callers rethrow on mismatch. */
export function isError<N extends Errors.Name>(value: unknown, kind: N): value is Errors.Of<N> {
  return value instanceof Error && (value as Partial<Errors.Of>).kind === kind;
}
