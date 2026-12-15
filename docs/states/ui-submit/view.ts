type V = { state: string };
export const state = (v: V) => [v.state];

export const step = (_action: string, from: V, to: V) =>
  to.state === "idle"
    ? "edit"
    : from.state === to.state
      ? "busy"
      : to.state === "pending"
        ? from.state === "unknown"
          ? "retry"
          : "submit"
        : to.state;
