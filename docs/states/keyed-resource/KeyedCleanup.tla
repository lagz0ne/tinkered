---------------------------- MODULE KeyedCleanup ----------------------------
EXTENDS Naturals, Sequences

\* ADR 0157 d5. One build registered ends 1, 2, 3. End 2 can throw.
\* The old loop splices all ends before it starts. A throw skips the rest
\* and the input reset at last leave. A held reader can watch again.
CONSTANT DrainAll
VARIABLES phase, reason, ran, failed, cached
vars == <<phase, reason, ran, failed, cached>>

Init == /\ phase = "watching"
        /\ reason = "none"
        /\ ran = <<>>
        /\ failed = FALSE
        /\ cached = TRUE

Start(why) == /\ phase = "watching"
              /\ phase' = "ending"
              /\ reason' = why
              /\ UNCHANGED <<ran, failed, cached>>

RunEnd(throws) ==
  /\ phase = "ending"
  /\ LET n == 3 - Len(ran) IN
       /\ throws => n = 2
       /\ ran' = Append(ran, n)
       /\ failed' = (failed \/ throws)
       /\ phase' = IF n = 1 \/ (throws /\ ~DrainAll) THEN "ended" ELSE "ending"
       /\ cached' = IF n = 1 /\ reason = "leave" THEN FALSE ELSE cached
  /\ UNCHANGED reason

WatchAgain == /\ phase = "ended"
              /\ reason = "leave"
              /\ phase' = IF cached THEN "stale" ELSE "fresh"
              /\ UNCHANGED <<reason, ran, failed, cached>>

Done == /\ (phase \in {"fresh","stale"} \/ (phase = "ended" /\ reason # "leave"))
        /\ UNCHANGED vars

Next == Start("leave") \/ Start("rebuild") \/ Start("close")
        \/ RunEnd(FALSE) \/ RunEnd(TRUE) \/ WatchAgain \/ Done

\* ADR 0157 d5
EndsRunLastFirst == phase # "ended" \/ ran = <<3,2,1>>
NoEndedValueOnRejoin == phase # "stale"
=============================================================================
