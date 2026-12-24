-------------------------- MODULE ProviderRelease --------------------------
EXTENDS Naturals
(* ADR 0031, decisions 1, 2 and the replay amendment; ADR 0225. One effect
   creates one handle. Stop at its close, before the next render can drain
   React's queue. An Activity hide and a removal run the same cleanup, and
   the view is gone. Preact runs that cleanup also when a Suspense hides the
   view, which is not gone: it shows again, or the page removes it. *)
CONSTANTS QueuesHandle,
          ClosesHidden  \* TRUE: the code before ADR 0225
VARIABLES phase, gone, closed, queued
vars == <<phase, gone, closed, queued>>
Init == phase = "new" /\ gone = FALSE /\ closed = 0 /\ queued = FALSE
Same == UNCHANGED <<closed,queued>>
Close(a) == /\ phase = a /\ phase' = "idle"
            /\ closed' = closed + 1
            /\ queued' = (QueuesHandle /\ a = "released")
Render == phase = "new" /\ phase' = "shown" /\ gone' = gone /\ Same
Discard == Close("new") /\ gone' = TRUE
Cleanup == phase = "shown" /\ phase' = "released" /\ gone' = TRUE /\ Same
Hide == phase = "shown" /\ phase' = "released" /\ gone' = FALSE /\ Same
Leave == phase = "released" /\ ~gone /\ gone' = TRUE /\ phase' = phase /\ Same
Replay == phase = "released" /\ phase' = "shown" /\ gone' = FALSE /\ Same
Flush == (gone \/ ClosesHidden) /\ Close("released") /\ gone' = gone
Rest == phase = "idle" /\ UNCHANGED vars
Next == Render \/ Discard \/ Cleanup \/ Hide \/ Leave \/ Replay \/ Flush \/ Rest
Spec == Init /\ [][Next]_vars /\ WF_vars(Flush)
CloseOnce == IF phase = "idle" THEN closed = 1 ELSE closed = 0
NoIdleHandle == phase = "idle" => ~queued
\* A view that only waits keeps its handle.
OpenWhileWaiting == closed = 1 => gone
\* A view that is gone, and does not come back in the replay, closes its handle.
ClosesWhenGone == (phase = "released" /\ gone) ~> (closed = 1 \/ phase = "shown")
=============================================================================
