-------------------------- MODULE Submit --------------------------
EXTENDS Naturals
VARIABLES state, draft, calls, id, sent
vars == <<state, draft, calls, id, sent>>
Init == /\ state = "idle" /\ draft = TRUE /\ calls = 0 /\ id = 0 /\ sent = 0
Edit == /\ state \notin {"pending", "unknown"}
        /\ draft' = TRUE /\ state' = "idle" /\ UNCHANGED <<calls,id,sent>>
Press == /\ draft /\ state # "pending" /\ calls' = calls + 1
         /\ state' = "pending"
         /\ id' = IF state = "unknown" THEN id ELSE 1-id
         /\ sent' = IF state = "unknown" THEN sent ELSE 1-id
         /\ UNCHANGED draft
Busy == /\ state = "pending" /\ UNCHANGED vars
Reply(answer) == /\ state = "pending"
                 /\ state' = answer /\ calls' = calls - 1
                 /\ draft' = (answer # "done")
                 /\ UNCHANGED <<id,sent>>
Next == Edit \/ Press \/ Busy \/ (\E a \in {"done","needs","refused","stale","unknown"}: Reply(a))
Spec == Init /\ [][Next]_vars
Single == calls \in 0..1
Pending == (state = "pending") <=> (calls = 1)
KeepsDraft == (state = "done") <=> ~draft
RetryKey == id = sent
===================================================================
