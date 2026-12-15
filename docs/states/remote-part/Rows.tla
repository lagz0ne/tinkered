------------------------------ MODULE Rows -----------------------------
(* One project. A reader of C rides the whole part until it leaves.
   Two windows share one row. The larger reads B and C, then C and D.
   An unread initial part (ADR 0184) is outside this model. *)
CONSTANT Trim
VARIABLES whole, key, top, first, cell
vars == <<whole, key, top, first, cell>>

Init == /\ whole = "off" /\ key = FALSE
        /\ top = {} /\ first = {} /\ cell = {}

ReadProject == /\ vars = << "off", FALSE, {}, {}, {} >>
               /\ whole' = "loading" /\ key' = TRUE
               /\ UNCHANGED <<top, first, cell>>

LeaveProject == /\ whole = "loading"
                /\ whole' = "left"
                /\ UNCHANGED <<key, top, first, cell>>

ReadKey == /\ whole = "left" /\ cell = {}
           /\ cell' = {"C"}
           /\ UNCHANGED <<whole, key, top, first>>

LateAnswer == /\ whole = "left" /\ cell = {"C"}
              /\ whole' = "off"
              /\ cell' = IF Trim THEN cell ELSE cell \cup {"B"}
              /\ UNCHANGED <<key, top, first>>

ReadTwo == /\ whole = "off" /\ ~key /\ top = {} /\ first = {}
           /\ top' = {"B", "C"} /\ cell' = top'
           /\ UNCHANGED <<whole, key, first>>

ReadOne == /\ top = {"B", "C"} /\ first = {}
           /\ first' \in {{"C"}, {"B"}}
           /\ UNCHANGED <<whole, key, top, cell>>

Slide == /\ top = {"B", "C"}
         /\ top' = {"C", "D"}
         /\ cell' = top' \cup (IF Trim THEN first ELSE cell)
         /\ UNCHANGED <<whole, key, first>>

StopTwo == /\ top # {} /\ first # {}
           /\ top' = {}
           /\ cell' = IF Trim THEN first ELSE cell
           /\ UNCHANGED <<whole, key, first>>

StopLast == /\ whole = "off" /\ (key \/ top # {} \/ first # {})
            /\ key' = FALSE /\ top' = {} /\ first' = {}
            /\ cell' = IF key THEN cell \ {"C"} ELSE {}
            /\ UNCHANGED whole

Next == ReadProject \/ LeaveProject \/ ReadKey \/ LateAnswer
        \/ ReadTwo \/ ReadOne \/ Slide \/ StopTwo \/ StopLast
Spec == Init /\ [][Next]_vars

(* ADR 0136 d3, 0138 d16, 0139 d2. *)
OnlyHeldRows == cell \subseteq (top \cup first \cup (IF key THEN {"C"} ELSE {}))
HeldRowsStay == /\ (top \cup first) \subseteq cell
                /\ (key /\ whole = "off") => "C" \in cell
========================================================================
