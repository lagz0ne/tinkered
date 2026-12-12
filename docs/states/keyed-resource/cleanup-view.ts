type State = {
  phase: string;
  reason: string;
  ran: Record<string, number>;
  failed: boolean;
  stopped: number;
};

export const title = "A keyed end throws (ADR 0157 d5)";

export const state = ({ phase, reason, ran, failed, stopped }: State) =>
  [
    phase,
    reason === "none" ? "" : reason,
    reason === "leave" ? `stopped ${stopped}` : "",
    Object.values(ran).join(" "),
    failed ? "a cleanup threw" : "",
  ]
    .filter(Boolean)
    .join(", ");

export const step = (action: string) => (action === "Done" ? null : action);
