---------------------------- MODULE KeyedCleanup ----------------------------
EXTENDS Naturals, Sequences

\* ADR 0157 d5. One build registered ends 1, 2, 3. End 2 can throw.
\* The old loop splices all ends before it starts. A throw skips the rest
\* and the input reset at last leave. A held reader can watch again.
\* On last leave, the first of two source stops may also throw.
\* A read inside an end must not start the next build (ADR 0157 d5).
CONSTANTS DrainAll, ResetEarly, GuardRead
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

\* Source 2 can read the parent after source 1 ended. Reading source 1
\* would give a different object. The first trial already took the parent
\* ends out of the list, so fresh can no longer see them. The old loop
\* left them in place until both sources stopped.
ReadInside ==
  /\ phase \in {"stopping", "ending"}
  /\ reason = "leave"
  /\ LET newInput == stopped > 0 /\ DrainAll /\ ~ResetEarly IN
       phase' = IF ~GuardRead /\ (~cached \/ newInput) THEN "early" ELSE phase
  /\ UNCHANGED <<reason, ran, failed, cached, stopped>>

Done == /\ (phase \in {"fresh","stale","early"} \/ (phase = "ended" /\ reason # "leave"))
        /\ UNCHANGED vars

Next == Start("leave") \/ Start("rebuild") \/ Start("close")
        \/ StopSource(FALSE) \/ StopSource(TRUE)
        \/ RunEnd(FALSE) \/ RunEnd(TRUE) \/ WatchAgain \/ ReadInside \/ Done

\* ADR 0157 d5
EndsRunLastFirst == phase # "ended" \/ ran = <<3,2,1>>
SourcesStopOnLeave == phase # "ended" \/ reason # "leave" \/ stopped = 2
EndBeforeNextBuild == phase # "early"
NoEndedValueOnRejoin == phase # "stale"
=============================================================================
