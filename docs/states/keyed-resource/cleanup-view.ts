type State = { phase: string; reason: string; ran: Record<string, number>; failed: boolean };

export const title = "A keyed end throws (ADR 0157 d5)";

export const state = ({ phase, reason, ran, failed }: State) =>
  [
    phase,
    reason === "none" ? "" : reason,
    Object.values(ran).join(" "),
    failed ? "end 2 threw" : "",
  ]
    .filter(Boolean)
    .join(", ");

export const step = (action: string) => (action === "Done" ? null : action);
