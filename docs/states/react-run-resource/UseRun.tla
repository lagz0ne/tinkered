------------------------------- MODULE UseRun -------------------------------
(* packages/react/src/index.ts: useRun and RunOwner.
   One committed op with async runs. A transition to another op can suspend
   and leave the first view on screen. A Suspense boundary can hide and
   show it, or the view can unmount. At most MaxCalls runs and resets. *)
EXTENDS Naturals, FiniteSets

CONSTANTS MaxCalls, PublishOnCommit

VARIABLES
  mounted,   \* the component is mounted
  live,      \* code: owner.live (layout effect attached)
  callbacks, \* the committed owner still has its callbacks
  status,    \* code: owner.state.status: idle, pending, success, error
  runId,     \* code: owner.runId
  calls,     \* runs and resets so far (bound)
  flight,    \* ids of runs in flight
  \* ghost variables, for the rules only
  want,      \* the state useMutation would show: [s |-> status, id |-> run]
  settled,   \* ids of runs that settled
  fired      \* ids of runs whose onSuccess/onError/onSettled fired

vars == <<mounted, live, callbacks, status, runId, calls, flight, want, settled, fired>>

Init ==
  /\ mounted = TRUE /\ live = TRUE /\ callbacks = TRUE /\ status = "idle"
  /\ runId = 0 /\ calls = 0 /\ flight = {}
  /\ want = [s |-> "idle", id |-> 0] /\ settled = {} /\ fired = {}

(* React starts rendering a different op, then suspends without committing.
   The old view stays live. *)
SuspendedSwitch ==
  /\ mounted /\ live /\ flight # {}
  /\ callbacks' = (callbacks /\ PublishOnCommit)
  /\ UNCHANGED <<mounted, live, status, runId, calls, flight, want, settled, fired>>

(* A show after a Suspense hide renders the state written while hidden. *)
Attach ==
  /\ mounted /\ ~live
  /\ live' = TRUE
  /\ UNCHANGED <<mounted, callbacks, status, runId, calls, flight, want, settled, fired>>

(* invoke: run(input) from a click; the latest run publishes pending. *)
YouRun ==
  /\ mounted /\ live /\ calls < MaxCalls
  /\ runId' = runId + 1 /\ calls' = calls + 1
  /\ flight' = flight \cup {runId + 1}
  /\ status' = "pending"
  /\ want' = [s |-> "pending", id |-> runId + 1]
  /\ UNCHANGED <<mounted, live, callbacks, settled, fired>>

(* finish: the latest run publishes, even while hidden. *)
RunSettles(id, outcome) ==
  /\ id \in flight
  /\ flight' = flight \ {id}
  /\ settled' = settled \cup {id}
  /\ status' = IF runId = id THEN outcome ELSE status
  /\ fired' = IF callbacks THEN fired \cup {id} ELSE fired
  /\ want' = IF want.id = id THEN [s |-> outcome, id |-> id] ELSE want
  /\ UNCHANGED <<mounted, live, callbacks, runId, calls>>

(* reset *)
YouReset ==
  /\ mounted /\ live /\ calls < MaxCalls
  /\ runId' = runId + 1 /\ calls' = calls + 1 /\ status' = "idle"
  /\ want' = [s |-> "idle", id |-> 0]
  /\ UNCHANGED <<mounted, live, callbacks, flight, settled, fired>>

(* A Suspense boundary above hides the component: its layout cleanup runs. *)
SuspenseHides ==
  /\ mounted /\ live
  /\ live' = FALSE
  /\ UNCHANGED <<mounted, callbacks, status, runId, calls, flight, want, settled, fired>>

(* The component unmounts: its layout cleanup runs; no run is aborted. *)
Unmount ==
  /\ mounted
  /\ mounted' = FALSE /\ live' = FALSE
  /\ UNCHANGED <<callbacks, status, runId, calls, flight, want, settled, fired>>

Done == ~mounted /\ flight = {} /\ UNCHANGED vars

Next ==
  \/ SuspendedSwitch \/ Attach \/ YouRun \/ YouReset \/ SuspenseHides \/ Unmount \/ Done
  \/ \E id \in 1..MaxCalls : RunSettles(id, "success")
  \/ \E id \in 1..MaxCalls : RunSettles(id, "error")

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* Rules. Each one is a line of an ADR. *)

(* ADR 0032 d2: "options.onSuccess/onError/onSettled fire per run." *)
CallbacksFirePerRun == settled \subseteq fired

(* ADR 0032 d2: shaped like react-query's useMutation; "the outcome lands in
   state, variables is the call". So a shown component shows the state of
   its latest call: pending, its outcome, or idle after reset. *)
ShownStateIsLatest == (mounted /\ live) => status = want.s
=============================================================================
