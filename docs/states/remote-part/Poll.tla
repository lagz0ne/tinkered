----------------------------- MODULE Poll -----------------------------
(* One remote part with a timer. Track the latest full load for the
   current reader. A new load supersedes the old one (ADR 0137 d3).
   Count the one leave listener, not the clock. A closing session
   leaves the part. A tick wakes a refused part (ADR 0139 d3-4). *)
EXTENDS Naturals
VARIABLES phase, busy, due, listeners, replaced, older
vars == <<phase, busy, due, listeners, replaced, older>>

Init == /\ phase = "opening"
        /\ busy = FALSE /\ due = FALSE
        /\ listeners = 1 /\ replaced = FALSE /\ older = FALSE

(* Open the stream or ask explicitly, even if a previous load waits. *)
Start(stream) ==
    /\ phase \in {"opening", "reading"}
    /\ phase' = IF stream THEN "reading" ELSE phase
    /\ older' = (older \/ busy)
    /\ busy' = TRUE /\ due' = FALSE
    /\ UNCHANGED <<listeners, replaced>>

Tick == /\ phase # "closed"
        /\ IF phase = "waiting"
           THEN /\ phase' = "opening"
                /\ UNCHANGED <<busy, due, replaced>>
           ELSE /\ UNCHANGED phase
                /\ IF busy
                   THEN /\ due' = TRUE
                        /\ UNCHANGED <<busy, replaced>>
                   ELSE /\ busy' = TRUE /\ due' = FALSE
                        /\ replaced' = busy
        /\ UNCHANGED <<listeners, older>>

Answer == /\ busy
          /\ busy' = due /\ due' = FALSE
          /\ UNCHANGED <<phase, listeners, replaced, older>>

OldAnswer == /\ older /\ older' = FALSE
             /\ UNCHANGED <<phase, busy, due, listeners, replaced>>

Refuse == /\ phase # "closed" /\ ~busy
          /\ phase' = "waiting"
          /\ UNCHANGED <<busy, due, listeners, replaced, older>>

Reconnect == /\ phase = "reading"
             /\ phase' = "opening"
             /\ UNCHANGED <<busy, due, listeners, replaced, older>>

Leave == /\ phase # "closed"
         /\ phase' = "closed" /\ listeners' = listeners - 1
         /\ older' = (older \/ busy)
         /\ busy' = FALSE /\ due' = FALSE
         /\ UNCHANGED replaced

Rejoin == /\ phase = "closed" /\ phase' = "opening"
          /\ listeners' = listeners + 1
          /\ UNCHANGED <<busy, due, replaced, older>>

Next == Start(TRUE) \/ Start(FALSE) \/ Tick \/ Answer \/ OldAnswer
        \/ Refuse \/ Reconnect \/ Leave \/ Rejoin
Spec == Init /\ [][Next]_vars
OneListener == listeners = IF phase = "closed" THEN 0 ELSE 1
NoPollAfterClose == phase = "closed" => ~busy /\ ~due
SlowAnswerCanLand == ~replaced /\ (due => busy)
=======================================================================
