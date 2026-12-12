---------------------------- MODULE IssueEditor ----------------------------
EXTENDS Naturals

(* The issue title editor: the first ui component. One editor in one tab.
   It models proposed ADR 0201 (the issue editor) on ADR 0200 d4 and d5:
   the cells, the ops, the editor's call to the save rpc, and the server
   half's answers.
   Abstract values:
   - a title is "ok" (1 to 200 characters after trim), "blank" or "long";
   - a version is a flag per base: behind = the server's version is not
     the base that call or editor holds;
   - time is one 30 s timer: running, then due.
   Two server slots: "now" holds the editor's current call; "late" holds
   a call the client gave up on (a lost reply or the deadline). Open and
   submit wait for nothing on the server. Bound: one late call. When a
   second call is given up while one is still late, the older one dies. *)

(* Late = FALSE is the chart's projection: a call the client gives up
   dies at once. Late = TRUE is the full check. *)
CONSTANT Late

Slots == {"now", "late"}

VARIABLES
  editor,    \* cell, the save status: closed, editing, pending
  target,    \* cell: none, or the issue (team, id, base version)
  draft,     \* cell: none, ok, blank, long
  fault,     \* cell: none, or the fault of the last save
  cli,       \* the client's call: idle, local (not sent), waiting
  sent,      \* the title the call carries: none, ok
  sends,     \* editor calls to the save rpc since the last submit
             \* (calls, not packets)
  timer,     \* the 30 s deadline: off, running, due
  ph,        \* per slot, the server's phase: idle, wire, passed (guard), done
  ans,       \* per slot, the server's answer: none, saved, stale, gone,
             \* refused, invalid, missing, failed
  behind,    \* per slot, the server's version is not that slot's base;
             \* "now" is the editor's base, kept until the next open
  there,     \* server: the issue exists
  grd,       \* ghost, per slot: the guard passed for this call
  rd,        \* ghost, per slot: the server read the issue for this call
  wrote,     \* ghost: this save's call wrote the title
  left,      \* ghost: this save's call left the client
  stomped,   \* ghost: a write landed on a moved or missing issue
  staleSeen  \* ghost: the editor showed stale since it last opened

vars == <<editor, target, draft, fault, cli, sent, sends, timer, ph, ans,
          behind, there, grd, rd, wrote, left, stomped, staleSeen>>
cells == <<editor, target, draft, fault>>
client == <<cli, sent, sends, timer>>
slots == <<ph, ans, grd, rd>>

Faults == {"stale", "gone", "refused", "invalid", "missing", "unsent", "unconfirmed"}
(* Each fault but unconfirmed says the title was not written. *)
NotWritten == Faults \ {"unconfirmed"}

(* A server answer, as the editor shows it. A throw in the op, or a reply
   the server cannot encode after the write, is failed: unconfirmed. *)
Shown(a) == IF a = "failed" THEN "unconfirmed" ELSE a

Init ==
  /\ editor = "closed" /\ target = "none" /\ draft = "none" /\ fault = "none"
  /\ cli = "idle" /\ sent = "none" /\ sends = 0 /\ timer = "off"
  /\ ph = [s \in Slots |-> "idle"] /\ ans = [s \in Slots |-> "none"]
  /\ behind = [s \in Slots |-> FALSE] /\ there = TRUE
  /\ grd = [s \in Slots |-> FALSE] /\ rd = [s \in Slots |-> FALSE]
  /\ wrote = FALSE /\ left = FALSE /\ stomped = FALSE /\ staleSeen = FALSE

----------------------------------------------------------------------------
(* The ops. None waits for the server. *)

(* Open, input "edit": the selected issue. It owns the target and takes
   the current version as its base. The draft starts as the title. *)
Open ==
  /\ editor = "closed"
  /\ editor' = "editing" /\ target' = "issue" /\ draft' = "ok" /\ fault' = "none"
  /\ behind' = [behind EXCEPT !["now"] = FALSE]
  /\ wrote' = FALSE /\ left' = FALSE /\ staleSeen' = FALSE
  /\ UNCHANGED <<client, slots, there, stomped>>

(* Each key writes the draft. A shown fault stays until submit or close. *)
Type ==
  /\ editor = "editing"
  /\ draft' \in {"ok", "blank", "long"}
  /\ UNCHANGED <<editor, target, fault, client, slots, behind, there, wrote,
                 left, stomped, staleSeen>>

(* Submit reads the last key's draft, trimmed. The deadline starts. *)
Submit ==
  /\ editor = "editing" /\ draft = "ok"
  /\ editor' = "pending" /\ fault' = "none"
  /\ cli' = "local" /\ sent' = draft /\ sends' = 0 /\ timer' = "running"
  /\ wrote' = FALSE /\ left' = FALSE
  /\ UNCHANGED <<target, draft, slots, behind, there, stomped, staleSeen>>

(* Close, input cancel, Escape or an outside press, while idle. The base
   flag and staleSeen stay until the next open. *)
Close ==
  /\ editor = "editing"
  /\ editor' = "closed" /\ target' = "none" /\ draft' = "none" /\ fault' = "none"
  /\ UNCHANGED <<client, slots, behind, there, wrote, left, stomped, staleSeen>>

(* The four refusals. A stray event or a second click can ask at any time.
   Each is the op's refused exit, with the block that stops it. *)

(* Open while the editor is active (editing or pending). *)
RefuseOpen == editor # "closed" /\ UNCHANGED vars

(* Type while closed, or while a pending save owns the draft. *)
RefuseType == editor # "editing" /\ UNCHANGED vars

(* Submit while closed or pending, or with a blank or long title. *)
RefuseSubmit == (editor # "editing" \/ draft # "ok") /\ UNCHANGED vars

(* Close while closed, or while a save is pending. *)
RefuseClose == editor # "editing" /\ UNCHANGED vars

Refused == RefuseOpen \/ RefuseType \/ RefuseSubmit \/ RefuseClose

----------------------------------------------------------------------------
(* The client's side of the call. *)

(* The save ends with a fault: the draft and the target stay. *)
Resolve(f) ==
  /\ editor' = "editing" /\ fault' = f
  /\ cli' = "idle" /\ sent' = "none" /\ timer' = "off"
  /\ UNCHANGED <<target, draft, sends>>

(* The client gives up: the server's side of the call becomes late. A
   call that never left leaves nothing behind. Bound: an older late call
   dies here. In the projection (Late = FALSE) the call dies at once. *)
GiveUp ==
  IF ph["now"] = "idle"
    THEN UNCHANGED <<slots, behind>>
  ELSE IF ~Late
    THEN /\ ph' = [ph EXCEPT !["now"] = "idle"] /\ ans' = [ans EXCEPT !["now"] = "none"]
         /\ grd' = [grd EXCEPT !["now"] = FALSE] /\ rd' = [rd EXCEPT !["now"] = FALSE]
         /\ UNCHANGED behind
    ELSE /\ ph' = [s \in Slots |-> IF s = "now" THEN "idle" ELSE ph["now"]]
         /\ ans' = [s \in Slots |-> IF s = "now" THEN "none" ELSE ans["now"]]
         /\ grd' = [s \in Slots |-> IF s = "now" THEN FALSE ELSE grd["now"]]
         /\ rd' = [s \in Slots |-> IF s = "now" THEN FALSE ELSE rd["now"]]
         /\ behind' = [s \in Slots |-> behind["now"]]

(* The editor calls the save rpc. Core may renew once inside that call
   after a refused (rpc-protocol.ts callOver); that is still one call. *)
Send ==
  /\ cli = "local" /\ ph["now"] = "idle"
  /\ cli' = "waiting" /\ sends' = sends + 1 /\ left' = TRUE
  /\ ph' = [ph EXCEPT !["now"] = "wire"]
  /\ UNCHANGED <<cells, sent, timer, ans, grd, rd, behind, there, wrote,
                 stomped, staleSeen>>

(* The call cannot leave: a client encode, a client invalid, or a link
   before it left (ADR 0141: local, sent: false). *)
LocalFails ==
  /\ cli = "local"
  /\ Resolve("unsent")
  /\ UNCHANGED <<slots, behind, there, wrote, left, stomped, staleSeen>>

(* The answer of the current call reaches the editor, once. Saved closes
   and clears. *)
Deliver ==
  /\ cli = "waiting" /\ ph["now"] = "done"
  /\ ph' = [ph EXCEPT !["now"] = "idle"] /\ ans' = [ans EXCEPT !["now"] = "none"]
  /\ grd' = [grd EXCEPT !["now"] = FALSE] /\ rd' = [rd EXCEPT !["now"] = FALSE]
  /\ IF ans["now"] = "saved"
       THEN /\ editor' = "closed" /\ target' = "none" /\ draft' = "none"
            /\ fault' = "none" /\ cli' = "idle" /\ sent' = "none" /\ timer' = "off"
            /\ UNCHANGED <<sends, staleSeen>>
       ELSE /\ Resolve(Shown(ans["now"]))
            /\ staleSeen' = (staleSeen \/ ans["now"] = "stale")
  /\ UNCHANGED <<behind, there, wrote, left, stomped>>

(* The reply is lost after the call left: a link with sent: true, or a
   client decode (ADR 0141). The server may still write. *)
ReplyLost ==
  /\ cli = "waiting"
  /\ Resolve("unconfirmed") /\ GiveUp
  /\ UNCHANGED <<there, wrote, left, stomped, staleSeen>>

(* 30 s pass on ctx.clock. *)
Tick ==
  /\ editor = "pending" /\ timer = "running"
  /\ timer' = "due"
  /\ UNCHANGED <<cells, cli, sent, sends, slots, behind, there, wrote, left,
                 stomped, staleSeen>>

(* The deadline stops the wait and aborts the call's signal. A call that
   has not left never leaves. The server may still write. *)
Deadline ==
  /\ editor = "pending" /\ timer = "due"
  /\ Resolve("unconfirmed") /\ GiveUp
  /\ UNCHANGED <<there, wrote, left, stomped, staleSeen>>

----------------------------------------------------------------------------
(* The server half, for either slot. The app's guard runs first. *)

GuardPasses(s) ==
  /\ ph[s] = "wire"
  /\ ph' = [ph EXCEPT ![s] = "passed"] /\ grd' = [grd EXCEPT ![s] = TRUE]
  /\ UNCHANGED <<cells, client, ans, rd, behind, there, wrote, left, stomped,
                 staleSeen>>

(* An answer before any read: the guard refuses, the input is invalid (or
   the server cannot decode it), or no one serves the call. *)
ServerRefuses(s) ==
  /\ ph[s] = "wire"
  /\ ph' = [ph EXCEPT ![s] = "done"]
  /\ \E a \in {"refused", "invalid", "missing"}: ans' = [ans EXCEPT ![s] = a]
  /\ UNCHANGED <<cells, client, grd, rd, behind, there, wrote, left, stomped,
                 staleSeen>>

(* The op reads the issue in its keyed cell: gone, stale, or a conditional
   write. A write moves the version past every base. *)
ServerReads(s) ==
  LET a == IF ~there THEN "gone" ELSE IF behind[s] THEN "stale" ELSE "saved"
  IN /\ ph[s] = "passed"
     /\ ph' = [ph EXCEPT ![s] = "done"] /\ ans' = [ans EXCEPT ![s] = a]
     /\ rd' = [rd EXCEPT ![s] = TRUE]
     /\ behind' = IF a = "saved"
                    THEN [x \in Slots |-> x = "now" \/ ph'[x] # "idle"]
                    ELSE behind
     /\ wrote' = (wrote \/ (a = "saved" /\ s = "now"))
     /\ stomped' = (stomped \/ (a = "saved" /\ (behind[s] \/ ~there)))
     /\ UNCHANGED <<cells, client, grd, there, left, staleSeen>>

(* A throw in the op, or a reply the server cannot encode after the
   write: failed. *)
ServerFails(s) ==
  /\ ph[s] = "passed" \/ (ph[s] = "done" /\ ans[s] = "saved")
  /\ ph' = [ph EXCEPT ![s] = "done"] /\ ans' = [ans EXCEPT ![s] = "failed"]
  /\ UNCHANGED <<cells, client, grd, rd, behind, there, wrote, left, stomped,
                 staleSeen>>

(* The late slot ends: its reply is ignored, or the call dies before it
   answers. *)
LateEnds ==
  /\ ph["late"] # "idle"
  /\ ph' = [ph EXCEPT !["late"] = "idle"] /\ ans' = [ans EXCEPT !["late"] = "none"]
  /\ grd' = [grd EXCEPT !["late"] = FALSE] /\ rd' = [rd EXCEPT !["late"] = FALSE]
  /\ behind' = [behind EXCEPT !["late"] = FALSE]
  /\ UNCHANGED <<cells, client, there, wrote, left, stomped, staleSeen>>

LateIgnored == ph["late"] = "done" /\ LateEnds
LateDies == ph["late"] \in {"wire", "passed"} /\ LateEnds

(* Another tab or user saves the issue, or deletes it. *)
OtherWrites ==
  /\ there /\ (editor # "closed" \/ ph["late"] # "idle")
  /\ ~(behind["now"] /\ (ph["late"] = "idle" \/ behind["late"]))
  /\ behind' = [x \in Slots |-> x = "now" \/ ph[x] # "idle"]
  /\ UNCHANGED <<cells, client, slots, there, wrote, left, stomped, staleSeen>>

OtherDeletes ==
  /\ there
  /\ there' = FALSE
  /\ UNCHANGED <<cells, client, slots, behind, wrote, left, stomped, staleSeen>>

Server == \E s \in Slots:
  GuardPasses(s) \/ ServerRefuses(s) \/ ServerReads(s) \/ ServerFails(s)

Next ==
  \/ Open \/ Type \/ Submit \/ Close \/ Refused
  \/ Send \/ LocalFails \/ Deliver \/ ReplyLost \/ Tick \/ Deadline
  \/ Server \/ LateIgnored \/ LateDies \/ OtherWrites \/ OtherDeletes

(* Fair: time moves on, a due deadline fires, a built call leaves, and an
   answer that has arrived is read. Nothing assumes the server answers. *)
Spec ==
  /\ Init /\ [][Next]_vars
  /\ WF_vars(Tick) /\ WF_vars(Deadline) /\ WF_vars(Send) /\ WF_vars(Deliver)

----------------------------------------------------------------------------
(* Rules. Each one is a decision of an ADR. 0201 is proposed. *)

(* ADR 0200 d5, 0201 d1: to open is an op, and its input names the issue. *)
OpenNamesTarget == editor # "closed" => target = "issue"

(* ADR 0200 d5, 0201 d1: a refusal is an exit. It changes no cell. *)
RefusalChangesNothing == [][Refused => UNCHANGED cells]_vars

(* 0201 d1: only a confirmed save or an idle close clears the draft. *)
ClearsOnlySavedOrClose ==
  [][(draft # "none" /\ draft' = "none") =>
       (Close \/ (Deliver /\ ans["now"] = "saved"))]_vars

(* 0201 d2: one pending call, and only while pending. *)
OneCall == (cli # "idle") <=> (editor = "pending")

(* 0201 d2: a pending save owns the draft and the target. *)
PendingOwnsEdit == editor = "pending" => (target = "issue" /\ draft = sent)

(* 0201 d2: only a trimmed title of 1 to 200 characters goes out. *)
SentTitleValid == cli # "idle" => sent = "ok"

(* 0201 d2 and ADR 0141 (nothing asks again by itself): each explicit
   submit calls the save rpc at most once, even while it is pending. *)
OneSendPerSubmit == sends <= 1

(* 0201 d2: the editor's base changes only at open. *)
BaseOnlyAtOpen == [][(behind["now"] /\ ~behind'["now"]) => Open]_vars

(* 0201 d2: after stale, no later submit before the next open can save. *)
StaleSeen == staleSeen => behind["now"]

(* ADR 0200 d4, 0201 d3: the app's guard runs before the op reads. *)
GuardBeforeAccess == \A s \in Slots: rd[s] => grd[s]

(* 0201 d3: a write lands only on its own base, on an issue that is
   there. *)
NoOverwrite == ~stomped

(* 0201 d4: every fault keeps the draft and the target. *)
FaultKeepsDraft ==
  [][(editor = "pending" /\ editor' = "editing") =>
       (draft' = draft /\ target' = target /\ fault' \in Faults)]_vars

(* 0201 d4: a fault never claims more than is true. Each fault but
   unconfirmed means this save wrote nothing; unsent means nothing left. *)
HonestFault ==
  /\ fault \in NotWritten => ~wrote
  /\ fault = "unsent" => ~left

(* 0201 d5: a pending save always ends, even if the server never answers. *)
PendingEnds == editor = "pending" ~> editor # "pending"

(* 0201 d5: a late reply changes no cell, also in a newer session. *)
LateReplyIgnored ==
  [][(ph["late"] = "done" /\ ph'["late"] = "idle") => UNCHANGED cells]_vars

----------------------------------------------------------------------------
(* Witness, not a rule: witness.cfg must break it. Its path saves a new
   title while an older call still hangs on the server. *)
NoSaveBesideHungCall ==
  ~(ph["late"] \in {"wire", "passed"} /\ ph["now"] = "done" /\ ans["now"] = "saved")
=============================================================================
