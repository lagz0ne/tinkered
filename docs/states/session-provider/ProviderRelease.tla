-------------------------- MODULE ProviderRelease --------------------------
EXTENDS Naturals
(* ADR 0031, decisions 1, 2 and the replay amendment. One effect creates
   one handle. Stop at its close, before the next render can drain React's
   queue. An Activity hide and a removal both run the same cleanup. *)
CONSTANT QueuesHandle
VARIABLES phase, closed, queued
vars == <<phase, closed, queued>>
Init == phase = "new" /\ closed = 0 /\ queued = FALSE
Same == UNCHANGED <<closed,queued>>
Close(a) == /\ phase = a /\ phase' = "idle"
            /\ closed' = closed + 1
            /\ queued' = (QueuesHandle /\ a = "released")
Render == phase = "new" /\ phase' = "shown" /\ Same
Discard == Close("new")
Cleanup == phase = "shown" /\ phase' = "released" /\ Same
Replay == phase = "released" /\ phase' = "shown" /\ Same
Flush == Close("released")
Rest == phase = "idle" /\ UNCHANGED vars
Next == Render \/ Discard \/ Cleanup \/ Replay \/ Flush \/ Rest
Spec == Init /\ [][Next]_vars
CloseOnce == IF phase = "idle" THEN closed = 1 ELSE closed = 0
NoIdleHandle == phase = "idle" => ~queued
=============================================================================
