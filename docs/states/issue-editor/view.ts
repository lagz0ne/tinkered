/** Words for Duke: the issue title editor, its one call, and the server's answers. */
type V = {
  editor: string;
  reason: string;
  call: string;
  answer: string;
};

/** An editing state, by the reason it shows. */
const SHOWS: Record<string, string> = {
  none: "Draft",
  stale: "Draft, shows stale",
  gone: "Draft, shows gone",
  refused: "Draft, shows refused",
  failed: "Draft, shows failed",
};

/** A saving state, by where the one call is. */
const saving = (v: V) => {
  if (v.call === "sent") return "Call sent";
  if (v.call === "passed") return "Guard passed";
  return v.answer === "saved" ? "Saved, answer on its way" : "Fault on its way";
};

export const state = (v: V) => {
  if (v.editor === "closed") return ["Closed"];
  if (v.editor === "editing") return ["Editing", SHOWS[v.reason]];
  return ["Saving", saving(v)];
};

/** A fault shown in the editor gets its own colour. */
export const group = (v: V) => (v.editor === "editing" && v.reason !== "none" ? "fault" : v.editor);
export const colors = { closed: "tan", editing: "teal", fault: "pink", pending: "yellow" };
export const title = "The issue title editor (ADR 0200 d4, d5)";

/** Each refusal stays in its state, so the chart draws none; a path in a report names it. */
const LABEL: Record<string, string | null> = {
  Open: "open an issue's title",
  Type: "a key writes the draft",
  Submit: "submit a valid title",
  Close: "cancel, Escape or outside press",
  RefuseOpen: "open: refused, the editor is active",
  RefuseType: "type: refused, closed or saving",
  RefuseSubmit: "submit: refused, closed, saving, or a blank or long title",
  RefuseClose: "close: refused, closed or saving",
  GuardPasses: "the guard passes",
  GuardRefuses: "the guard refuses",
  CallFails: "a throw or the link fails",
  OtherWrites: null,
  OtherDeletes: null,
};

/** The server's read, by the answer it gives. */
const read = (to: V) =>
  to.answer === "saved" ? "the server saves" : `the server finds it ${to.answer}`;

export const step = (action: string, from: V, to: V) => {
  if (action === "ServerReads") return read(to);
  if (action === "AnswerArrives") {
    return to.editor === "closed" ? "saved: close and clear" : `${to.reason} comes back`;
  }
  return Object.hasOwn(LABEL, action) ? LABEL[action] : action;
};
