----------------------------- MODULE Address -----------------------------
EXTENDS Naturals, FiniteSets
\* Proposed ADR 0210 d6. A and B collide if the parts are joined by "/".
A == <<"todo", "a/move">>
B == <<"todo/a", "move">>
C == <<"todo/a", "edit">>
D == <<"todo", "create">>
E == <<"todo/a", "create">>
Forms == {A, B, C, D, E}
Row(f) == IF f[2] = "create" THEN <<"list",f[1]>> ELSE <<"row",f[1]>>
VARIABLES forms, delivery
vars == <<forms,delivery>>
Init == /\ forms = [f \in Forms |-> "free"]
        /\ delivery = "none"
InDoubt(f) == forms[f] \in {"pending","unknown","reading"}
Start(f) == /\ forms[f]="free"
            /\ \A g \in Forms : Row(g) = Row(f) => ~InDoubt(g)
            /\ forms' = [forms EXCEPT ![f]="pending"]
            /\ delivery' = "new"
Retry(f) == /\ forms[f]="unknown"
            /\ forms' = [forms EXCEPT ![f]="pending"]
            /\ delivery' = "retry"
Answer(f, to) == /\ forms[f]="pending"
                 /\ forms' = [forms EXCEPT ![f]=to]
                 /\ delivery' = "none"
ReadBack(f) == /\ forms[f]="reading"
               /\ forms' = [forms EXCEPT ![f]="free"]
               /\ delivery' = "none"
Refuse == UNCHANGED vars
Next == (\E f \in Forms : Start(f) \/ Retry(f) \/ ReadBack(f)
          \/ (\E t \in {"unknown","reading","free"}: Answer(f,t))) \/ Refuse
Spec == Init /\ [][Next]_vars
\* d7, d8. A direct success only follows the read.
SingleWriter == \A f \in Forms : Cardinality({g \in Forms: Row(g)=Row(f) /\ InDoubt(g)}) <= 1
Explicit == [][\A f \in Forms : (forms[f]="unknown" /\ forms'[f]="pending") => delivery'="retry"]_vars
OneTarget == [][Cardinality({f \in Forms : forms'[f] # forms[f]}) <= 1]_vars
============================================================================
