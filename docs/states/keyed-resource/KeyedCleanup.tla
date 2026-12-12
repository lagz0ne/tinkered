---------------------------- MODULE KeyedCleanup ----------------------------
EXTENDS Naturals, Sequences

\* ADR 0157 d5. One build registered ends 1, 2, 3. End 2 can throw.
\* The old loop splices all ends before it starts. A throw skips the rest
\* and the input reset at last leave. A held reader can watch again.
\* On last leave, the first of two source stops may also throw.
\* A read inside an end must not start the next build (ADR 0157 d5).
CONSTANTS DrainAll, ResetEarly
VARIABLES phase, reason, ran, failed, cached, stopped
vars == <<phase, reason, ran, failed, cached, stopped>>

Init == /\ phase = "watching"
        /\ reason = "none"
        /\ ran = <<>>
        /\ failed = FALSE
        /\ cached = TRUE
        /\ stopped = 0

Start(why) == /\ phase = "watching"
              /\ phase' = IF why = "leave" THEN "stopping" ELSE "ending"
              /\ reason' = why
              /\ UNCHANGED <<ran, failed, cached, stopped>>

StopSource(throws) ==
  /\ phase = "stopping"
  /\ throws => stopped = 0
  /\ stopped' = stopped + 1
  /\ failed' = (failed \/ throws)
  /\ phase' = IF throws /\ (~DrainAll \/ ResetEarly) THEN "ended"
               ELSE IF stopped = 1 THEN "ending" ELSE "stopping"
  /\ cached' = ~(ResetEarly /\ stopped = 1)
  /\ UNCHANGED <<ran, reason>>

RunEnd(throws) ==
  /\ phase = "ending"
  /\ LET n == 3 - Len(ran) IN
       /\ throws => n = 2
       /\ ran' = Append(ran, n)
       /\ failed' = (failed \/ throws)
       /\ phase' = IF n = 1 \/ (throws /\ ~DrainAll) THEN "ended" ELSE "ending"
       /\ cached' = IF n = 1 /\ reason = "leave" THEN FALSE ELSE cached
  /\ UNCHANGED <<reason, stopped>>

WatchAgain == /\ phase = "ended"
              /\ reason = "leave"
              /\ phase' = IF cached THEN "stale" ELSE "fresh"
              /\ UNCHANGED <<reason, ran, failed, cached, stopped>>

Done == /\ (phase \in {"fresh","stale"} \/ (phase = "ended" /\ reason # "leave"))
        /\ UNCHANGED vars

Next == Start("leave") \/ Start("rebuild") \/ Start("close")
        \/ StopSource(FALSE) \/ StopSource(TRUE)
        \/ RunEnd(FALSE) \/ RunEnd(TRUE) \/ WatchAgain \/ Done

\* ADR 0157 d5
EndsRunLastFirst == phase # "ended" \/ ran = <<3,2,1>>
SourcesStopOnLeave == phase # "ended" \/ reason # "leave" \/ stopped = 2
EndBeforeNextBuild == phase # "ending" \/ cached
NoEndedValueOnRejoin == phase # "stale"
=============================================================================
