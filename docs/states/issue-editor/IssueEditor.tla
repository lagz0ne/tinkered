---------------------------- MODULE IssueEditor ----------------------------
(* The first ui component's title editor: one editor in one tab, the cells
   of its capsule, its ops, and the server's answers to its one call.
   Lead's design on card ui/issue-form (ADR 0200, "Not decided here": the
   first component's cells and ops). It follows the template's issue.move
   at b5854e44: the guard checks team membership before any read, the call
   carries the version the editor saw, and a stale version or a missing
   issue gets its own answer.
   Titles are abstract: "ok" (1 to 200 characters after trim), "blank"
   (empty after trim), "long" (over 200 after trim). The server's version
   is abstract too: moved = it is no longer the one the editor saw. *)

VARIABLES
  editor,    \* cell, the submit status: closed, editing, pending
  target,    \* cell, what is edited: none, or the issue (team, id, version)
  draft,     \* cell: none, ok, blank, long
  reason,    \* cell: none, or the fault of the last save
  call,      \* the one call: none, sent, passed (the guard passed), answered
  answer,    \* the server's answer: none, saved, or a fault
  sent,      \* the title the call carries: none, ok, blank, long
  there,     \* server: the issue exists
  moved,     \* server: its version is not the one the editor saw
  guard,     \* ghost: none, passed, refused, for this call
  read,      \* ghost: the server read the issue for this call
  stomped,   \* ghost: a write landed on a moved or missing issue
  exit       \* ghost: what the last step was: none, ok, refused, answer

vars == <<editor, target, draft, reason, call, answer, sent, there, moved,
          guard, read, stomped, exit>>
cells == <<editor, target, draft, reason>>

Faults == {"stale", "gone", "refused", "failed"}

Init ==
  /\ editor = "closed" /\ target = "none" /\ draft = "none" /\ reason = "none"
  /\ call = "none" /\ answer = "none" /\ sent = "none"
  /\ there = TRUE /\ moved = FALSE
  /\ guard = "none" /\ read = FALSE /\ stomped = FALSE /\ exit = "none"

server == <<there, moved, stomped>>
callVars == <<call, answer, sent, guard, read>>

(* Open, with the selected issue as the reason (its input). The draft starts
   as the issue's title. *)
Open ==
  /\ editor = "closed"
  /\ editor' = "editing" /\ target' = "issue" /\ draft' = "ok" /\ reason' = "none"
  /\ moved' = FALSE /\ exit' = "ok"
  /\ UNCHANGED <<callVars, there, stomped>>

(* Each key writes the draft. A shown reason stays until submit or close. *)
Type ==
  /\ editor = "editing"
  /\ draft' \in {"ok", "blank", "long"} /\ exit' = "ok"
  /\ UNCHANGED <<editor, target, reason, callVars, server>>

(* Submit reads the last key's draft, trimmed, and sends one call. *)
Submit ==
  /\ editor = "editing" /\ draft = "ok"
  /\ editor' = "pending" /\ reason' = "none"
  /\ call' = "sent" /\ answer' = "none" /\ sent' = draft
  /\ guard' = "none" /\ read' = FALSE /\ exit' = "ok"
  /\ UNCHANGED <<target, draft, server>>

(* Cancel, escape or an outside press, while idle. *)
Close ==
  /\ editor = "editing"
  /\ editor' = "closed" /\ target' = "none" /\ draft' = "none" /\ reason' = "none"
  /\ exit' = "ok"
  /\ UNCHANGED <<callVars, server>>

(* The four refusals. Each is the op's refused exit, with the reason it was
   blocked. The asks come at any time (a stale event, a second click), so
   each is a step whenever its block holds. None changes a cell. *)

(* Open while the editor is active (editing or pending). *)
RefuseOpen ==
  /\ editor # "closed"
  /\ exit' = "refused"
  /\ UNCHANGED <<cells, callVars, server>>

(* Type while closed, or while a pending save owns the draft. *)
RefuseType ==
  /\ editor # "editing"
  /\ exit' = "refused"
  /\ UNCHANGED <<cells, callVars, server>>

(* Submit while closed or pending, or with a blank or long title. *)
RefuseSubmit ==
  /\ (editor # "editing" \/ draft # "ok")
  /\ exit' = "refused"
  /\ UNCHANGED <<cells, callVars, server>>

(* Close while closed, or while a save is pending. *)
RefuseClose ==
  /\ editor # "editing"
  /\ exit' = "refused"
  /\ UNCHANGED <<cells, callVars, server>>

Refused == RefuseOpen \/ RefuseType \/ RefuseSubmit \/ RefuseClose

(* The server half: the app's guard runs first. *)
GuardPasses ==
  /\ call = "sent"
  /\ call' = "passed" /\ guard' = "passed" /\ exit' = "none"
  /\ UNCHANGED <<cells, answer, sent, read, server>>

GuardRefuses ==
  /\ call = "sent"
  /\ call' = "answered" /\ answer' = "refused" /\ guard' = "refused" /\ exit' = "none"
  /\ UNCHANGED <<cells, sent, read, server>>

(* Then the op reads the issue: gone, stale, or it writes the title and the
   version moves on. *)
ServerReads ==
  /\ call = "passed"
  /\ read' = TRUE /\ call' = "answered" /\ exit' = "none"
  /\ answer' = IF ~there THEN "gone" ELSE IF moved THEN "stale" ELSE "saved"
  /\ moved' = (moved \/ answer' = "saved")
  /\ stomped' = (stomped \/ (answer' = "saved" /\ (moved \/ ~there)))
  /\ UNCHANGED <<cells, sent, guard, there>>

(* A throw on the server, or the link, before or after the server answered.
   The editor gets one fault: failed. *)
CallFails ==
  /\ call # "none" /\ answer # "failed"
  /\ call' = "answered" /\ answer' = "failed" /\ exit' = "none"
  /\ UNCHANGED <<cells, sent, guard, read, server>>

(* The answer reaches the editor, once. Saved closes and clears. A fault
   keeps the draft and the target, and shows its kind. *)
AnswerArrives ==
  /\ call = "answered"
  /\ call' = "none" /\ guard' = "none" /\ read' = FALSE /\ exit' = "answer"
  /\ IF answer = "saved"
       THEN /\ editor' = "closed" /\ target' = "none"
            /\ draft' = "none" /\ reason' = "none"
       ELSE /\ editor' = "editing" /\ reason' = answer
            /\ UNCHANGED <<target, draft>>
  /\ UNCHANGED <<answer, sent, server>>

(* Another tab or user changes the issue, or deletes it. *)
OtherWrites ==
  /\ editor # "closed" /\ there /\ ~moved
  /\ moved' = TRUE /\ exit' = "none"
  /\ UNCHANGED <<cells, callVars, there, stomped>>

OtherDeletes ==
  /\ there
  /\ there' = FALSE /\ exit' = "none"
  /\ UNCHANGED <<cells, callVars, moved, stomped>>

Next ==
  \/ Open \/ Type \/ Submit \/ Close \/ Refused
  \/ GuardPasses \/ GuardRefuses \/ ServerReads \/ CallFails \/ AnswerArrives
  \/ OtherWrites \/ OtherDeletes

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* Rules. Each one is a line of an ADR. *)

(* ADR 0200 d4: the guard is the app's op, on every server line. The op
   reads the issue only after the guard passed. *)
GuardBeforeAccess == read => guard = "passed"

(* ADR 0200 d5: "To open and to close are ops. A reason is the input."
   An open editor always names what it edits. *)
OpenNamesTarget == editor # "closed" => target = "issue"

(* ADR 0200 d5: "A refusal is an exit." A refused op changes no cell. *)
RefusalChangesNothing == [][Refused => UNCHANGED cells]_vars

(* ADR 0048 d4: a write applies only when its base is the server's version;
   otherwise the server rejects it. *)
NoOverwrite == ~stomped

(* ADR 0141: "A server fault is an answer. Nothing asks again by itself."
   Once the answer is in, no call is out. *)
NoSilentRetry == editor # "pending" => call = "none"

(* ADR 0141, clear exits d1: every exit is a value. A fault reaches the
   editor as its reason. *)
FaultShown ==
  (exit = "answer" /\ answer \in Faults) => (editor = "editing" /\ reason = answer)

----------------------------------------------------------------------------
(* The card's design, no ADR rule yet. design.cfg checks these too. *)

(* One call at most, and only while pending. *)
OneCall == (call # "none") <=> (editor = "pending")

(* A pending save owns the draft and the target. *)
PendingOwnsEdit == editor = "pending" => (target = "issue" /\ draft = sent)

(* Only a trimmed title of 1 to 200 characters goes out. *)
SentTitleValid == call # "none" => sent = "ok"

(* A fault leaves the draft readable, on the same target. *)
FaultKeepsDraft ==
  (exit = "answer" /\ answer \in Faults) => (target = "issue" /\ draft = sent)

(* Saved closes and clears. *)
SavedClears == (exit = "answer" /\ answer = "saved") => editor = "closed"

(* A closed editor holds nothing. *)
ClosedIsClear ==
  editor = "closed" => (target = "none" /\ draft = "none" /\ reason = "none")
=============================================================================
