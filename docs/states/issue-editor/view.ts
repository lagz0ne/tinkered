/** Words for Duke: the issue title editor, its one call, and the server's answers. */
type V = {
  editor: string;
  fault: string;
  cli: string;
  ph: Record<string, string>;
  ans: Record<string, string>;
};

/** A saving state, by where the one call is. */
const saving = (v: V) => {
  if (v.cli === "local") return "Not sent yet";
  if (v.ph.now === "wire") return "Call sent";
  if (v.ph.now === "passed") return "Guard passed";
  return "Reply on its way";
};

export const state = (v: V) => {
  if (v.editor === "closed") return ["Closed"];
  if (v.editor === "editing") {
    return ["Editing", v.fault === "none" ? "Draft" : `Draft, shows ${v.fault}`];
  }
  return ["Saving", saving(v)];
};

/** A fault shown in the editor gets its own colour. */
export const group = (v: V) => (v.editor === "editing" && v.fault !== "none" ? "fault" : v.editor);
export const colors = { closed: "tan", editing: "teal", fault: "pink", pending: "yellow" };
export const title = "The issue title editor";

/** Each action's words. The chart draws none that stays in one state; a broken path names it. */
const LABEL: Record<string, string> = {
  Open: "open: edit an issue's title",
  Type: "a key writes the draft",
  Submit: "submit a valid title",
  Close: "close: cancel, Escape or outside press",
  RefuseOpen: "open: refused, the editor is active",
  RefuseType: "type: refused, closed or saving",
  RefuseSubmit: "submit: refused, closed, saving, or a blank or long title",
  RefuseClose: "close: refused, closed or saving",
  Send: "the call leaves",
  LocalFails: "the call cannot leave",
  ReplyLost: "the reply is lost",
  Tick: "30 s pass",
  Deadline: "the deadline ends the wait",
  LateIgnored: "a late reply is ignored",
  LateDies: "a late call dies on the server",
  OtherWrites: "another tab saves the issue",
  OtherDeletes: "another tab deletes the issue",
};

/** A server answer before any read. */
const REFUSES: Record<string, string> = {
  refused: "the guard refuses",
  invalid: "the server finds the input invalid",
  missing: "no one serves the call",
};

/** The server slot a step moved: the editor's call ("now") or a late one. */
const slotOf = (from: V, to: V) =>
  from.ph.now !== to.ph.now || from.ans.now !== to.ans.now ? "now" : "late";

/** The server's read, by the answer it gives. */
const read = (answer: string) =>
  answer === "saved" ? "the server saves" : `the server finds it ${answer}`;

/** A failure on the server: a throw before the write, or an encode after it. */
const fails = (phase: string) =>
  phase === "done" ? "the server cannot encode the reply" : "the op throws";

/** A server step's words for one slot. */
const serverStep = (action: string, phase: string, answer: string) => {
  if (action === "GuardPasses") return "the guard passes";
  if (action === "ServerRefuses") return REFUSES[answer];
  if (action === "ServerReads") return read(answer);
  return fails(phase);
};

const SERVER = new Set(["GuardPasses", "ServerRefuses", "ServerReads", "ServerFails"]);

export const step = (action: string, from: V, to: V) => {
  if (SERVER.has(action)) {
    const s = slotOf(from, to);
    const words = serverStep(action, from.ph[s], to.ans[s]);
    return s === "now" ? words : `a late call: ${words}`;
  }
  if (action === "Deliver") {
    return to.editor === "closed" ? "saved: close and clear" : `${to.fault} comes back`;
  }
  return Object.hasOwn(LABEL, action) ? LABEL[action] : action;
};
