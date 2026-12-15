------------------------------ MODULE Round ------------------------------
(* The round of ADR 0152: how a cell write tells its watchers.
   Code: packages/core/src/index.ts on origin/main e61783fb, with batch:
   writeCell 2114, flushCell 2068, flushOne 2089, notifyLayer 2101,
   flushNsWatchers 2156, guardedEq 8928, tellWrite 9350,
   watcherThrew 9365, tell 9386, openRound 9393, batch 9420 (ADR 0207),
   drainRounds 9428.
   The round lives in 3 module globals: inRound, roundDepth, waiting.
   One scope, two cells A and B. Watchers a1, a2 hear A (a1 first);
   b1 hears B. a1 may write B and b1 may write A, so a chain can
   grow deep. LIMIT stands for the code's 100. Each cell value flips
   on a write, so every write differs (an equal write is dropped
   before any round, writeCell 2126).
   A batch (ADR 0207) opens a round by openRound, as a release's tell does, and
   runs its work in it: each write the work makes waits, as a
   watcher's does. The work makes at most MaxWork writes. A batch
   inside the work, or inside a watcher, runs its work inline, so its
   writes are the work's or the watcher's (WorkBatches, WatcherWrites). *)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS LIMIT, MaxCalls, MaxWork

Cells == {"A", "B"}
W == {"a1", "a2", "b1"}
CellOf == [w \in W |-> IF w = "b1" THEN "B" ELSE "A"]
WatchersOf(c) == IF c = "A" THEN <<"a1", "a2">> ELSE <<"b1">>
Writes == [w \in W |-> CASE w = "a1" -> "B" [] w = "b1" -> "A" [] OTHER -> "none"]
NoRound == [c |-> "none", d |-> 0, cold |-> FALSE, left |-> <<>>, v |-> 0]

VARIABLES
  val,          \* the value of each cell (0 or 1)
  prev,         \* code: rec.prev, the value the layer last told
  heard,        \* the value each watcher heard last
  inRound,      \* code: inRound
  depth,        \* code: roundDepth
  waiting,      \* code: waiting, the rounds that wait (FIFO)
  cur,          \* the round that runs now
  phase,        \* rest (no call on the stack), work, compare, tell, next
  failed,       \* code: the held error: none, watcher, eq, work, WriteInRead
  calls,        \* calls the app made (bound)
  left,         \* writes the batch's work may still make (bound)
  reading,      \* the batch runs inside a build a reader started
  \* ghost variables, for the rules only
  excused,      \* watchers the ADR lets miss a write (their round ended)
  firstThrown,  \* the first error thrown in this call
  hitDepth,     \* this call hit the round limit
  outcome,      \* what the app's last call got
  readerWrote,  \* a build a reader started changed a cell
  inBatch,      \* the app's last call is a batch
  startPrev,    \* prev when the batch began
  heardAtStart, \* heard when the batch began
  workVal,      \* val when the batch's work ended
  batchHeard,   \* how often each watcher heard in the batch's own rounds
  firstOrder,   \* the cells the work wrote, in the order of their first write
  toldOrder,    \* the cells whose batch round told, in order
  chained       \* a watcher wrote in this call

vars == <<val, prev, heard, inRound, depth, waiting, cur, phase, failed, calls,
          left, reading, excused, firstThrown, hitDepth, outcome, readerWrote,
          inBatch, startPrev, heardAtStart, workVal, batchHeard, firstOrder,
          toldOrder, chained>>

batchVars == <<left, reading, inBatch, startPrev, heardAtStart, workVal, batchHeard,
               firstOrder, toldOrder, chained>>

Init ==
  /\ val = [c \in Cells |-> 0]
  /\ prev = [c \in Cells |-> 0]
  /\ heard = [w \in W |-> 0]
  /\ inRound = FALSE /\ depth = 0 /\ waiting = <<>>
  /\ cur = NoRound /\ phase = "rest" /\ failed = "none" /\ calls = 0
  /\ excused = {} /\ firstThrown = "none" /\ hitDepth = FALSE
  /\ outcome = "none" /\ readerWrote = FALSE
  /\ left = 0 /\ reading = FALSE /\ inBatch = FALSE
  /\ startPrev = [c \in Cells |-> 0] /\ heardAtStart = [w \in W |-> 0]
  /\ workVal = [c \in Cells |-> 0] /\ batchHeard = [w \in W |-> 0]
  /\ firstOrder = <<>> /\ toldOrder = <<>> /\ chained = FALSE

First(old, new) == IF old = "none" THEN new ELSE old
ToSet(s) == {s[i] : i \in 1..Len(s)}
WatchersIn(rs) == {w \in W : \E i \in 1..Len(rs) : CellOf[w] = rs[i].c}
Pos(s, x) == CHOOSE i \in 1..Len(s) : s[i] = x
Flip(c) == val' = [val EXCEPT ![c] = 1 - val[c]]

(* A call that is not a batch: the batch's ghosts rest. *)
PlainCall ==
  /\ inBatch' = FALSE /\ chained' = FALSE
  /\ UNCHANGED <<left, reading, startPrev, heardAtStart, workVal, batchHeard,
                 firstOrder, toldOrder>>

(* A watcher hears in a batch's own round (depth 1): count it, for d4. *)
Count(w) ==
  batchHeard' = IF inBatch /\ cur.d = 1
                  THEN [batchHeard EXCEPT ![w] = @ + 1]
                  ELSE batchHeard

(* A round starts now: tellWrite 9353 (hot) or openRound 9394 (cold). *)
Start(c, v, cold) ==
  /\ inRound' = TRUE /\ depth' = 0
  /\ cur' = [c |-> c, d |-> 0, cold |-> cold, left |-> <<>>, v |-> v]
  /\ phase' = "compare" /\ failed' = "none"
  /\ firstThrown' = "none" /\ hitDepth' = FALSE /\ outcome' = "pending"
  /\ UNCHANGED waiting

(* The app writes a cell (set). In a round the write keeps its value and its
   round waits (tellWrite 9351, waitRound 9344). *)
YouWrite(c) ==
  /\ phase = "rest" /\ calls < MaxCalls
  /\ calls' = calls + 1
  /\ val' = [val EXCEPT ![c] = 1 - val[c]]
  /\ IF inRound
       THEN /\ waiting' = Append(waiting, [c |-> c, d |-> depth + 1])
            /\ outcome' = "ok" /\ firstThrown' = "none" /\ hitDepth' = FALSE
            /\ UNCHANGED <<inRound, depth, cur, phase, failed>>
       ELSE Start(c, 1 - val[c], FALSE)
  /\ PlainCall
  /\ UNCHANGED <<prev, heard, excused, readerWrote>>

(* The app releases a cell it wrote: the value goes back to 0, and a cold
   round tells the watchers (releaseNode 5983, tell 9386). ADR 0152 d4. *)
YouRelease(c) ==
  /\ phase = "rest" /\ calls < MaxCalls /\ val[c] = 1
  /\ calls' = calls + 1
  /\ val' = [val EXCEPT ![c] = 0]
  /\ IF inRound
       THEN /\ waiting' = Append(waiting, [c |-> c, d |-> depth + 1])
            /\ outcome' = "ok" /\ firstThrown' = "none" /\ hitDepth' = FALSE
            /\ UNCHANGED <<inRound, depth, cur, phase, failed>>
       ELSE Start(c, 0, TRUE)
  /\ PlainCall
  /\ UNCHANGED <<prev, heard, excused, readerWrote>>

(* A build a reader starts (a keyed resource's factory) writes a cell that
   differs: writeCell 2128 raises WriteInRead, the value stays. *)
ReaderBuildWrites(c) ==
  /\ phase = "rest" /\ calls < MaxCalls
  /\ calls' = calls + 1
  /\ outcome' = "WriteInRead" /\ firstThrown' = "none" /\ hitDepth' = FALSE
  /\ PlainCall
  /\ UNCHANGED <<val, prev, heard, inRound, depth, waiting, cur, phase, failed,
                 excused, readerWrote>>

(* The app calls batch (ADR 0207 d1). No round runs at rest, so batch 9422 opens
   one by openRound, as a release does (openRound 9394), and runs the work in it. In a
   reader's build (r) the work's write raises WriteInRead. *)
YouBatch(r) ==
  /\ phase = "rest" /\ calls < MaxCalls
  /\ calls' = calls + 1
  /\ inRound' = TRUE /\ depth' = 0 /\ cur' = NoRound
  /\ phase' = "work" /\ failed' = "none"
  /\ firstThrown' = "none" /\ hitDepth' = FALSE /\ outcome' = "pending"
  /\ left' = MaxWork /\ reading' = r
  /\ inBatch' = TRUE /\ startPrev' = prev /\ heardAtStart' = heard
  /\ batchHeard' = [w \in W |-> 0] /\ firstOrder' = <<>> /\ toldOrder' = <<>>
  /\ chained' = FALSE
  /\ UNCHANGED <<val, prev, heard, waiting, excused, readerWrote, workVal>>

(* A write the work makes keeps its value now (d2); a round runs, so its own
   round waits, one deeper (tellWrite 9351, waitRound 9344). *)
WorkWrite(c) ==
  /\ Flip(c)
  /\ waiting' = Append(waiting, [c |-> c, d |-> depth + 1])
  /\ left' = left - 1
  /\ firstOrder' = IF c \in ToSet(firstOrder) THEN firstOrder ELSE Append(firstOrder, c)

WorkWrites(c) ==
  /\ phase = "work" /\ left > 0 /\ ~reading
  /\ WorkWrite(c)
  /\ UNCHANGED <<prev, heard, inRound, depth, cur, phase, failed, calls, reading,
                 excused, firstThrown, hitDepth, outcome, readerWrote, inBatch,
                 startPrev, heardAtStart, workVal, batchHeard, toldOrder, chained>>

(* A batch inside the work (d7): a round runs, so batch 9421 runs its work inline.
   Its write waits as the work's own does, and its end tells no one. *)
WorkBatches(c) ==
  /\ phase = "work" /\ left > 0 /\ ~reading
  /\ WorkWrite(c)
  /\ UNCHANGED <<prev, heard, inRound, depth, cur, phase, failed, calls, reading,
                 excused, firstThrown, hitDepth, outcome, readerWrote, inBatch,
                 startPrev, heardAtStart, workVal, batchHeard, toldOrder, chained>>

(* In a reader's build the work's write raises WriteInRead (writeCell 2128,
   ADR 0157 d7, ADR 0207 d11): the value stays; openRound 9398 holds the error. *)
WorkWriteInRead ==
  /\ phase = "work" /\ left > 0 /\ reading
  /\ failed' = First(failed, "WriteInRead")
  /\ firstThrown' = First(firstThrown, "WriteInRead")
  /\ phase' = "next" /\ workVal' = val
  /\ UNCHANGED <<val, prev, heard, inRound, depth, waiting, cur, calls, left, reading,
                 excused, hitDepth, outcome, readerWrote, inBatch, startPrev,
                 heardAtStart, batchHeard, firstOrder, toldOrder, chained>>

(* The work throws (d8): the writes it made stay, openRound 9398 holds the error,
   and the rounds that wait still run. *)
WorkThrows ==
  /\ phase = "work"
  /\ failed' = First(failed, "work")
  /\ firstThrown' = First(firstThrown, "work")
  /\ phase' = "next" /\ workVal' = val
  /\ UNCHANGED <<val, prev, heard, inRound, depth, waiting, cur, calls, left, reading,
                 excused, hitDepth, outcome, readerWrote, inBatch, startPrev,
                 heardAtStart, batchHeard, firstOrder, toldOrder, chained>>

(* The work returns (d3): drainRounds runs the rounds that wait. *)
WorkEnds ==
  /\ phase = "work"
  /\ phase' = "next" /\ workVal' = val
  /\ UNCHANGED <<val, prev, heard, inRound, depth, waiting, cur, failed, calls, left,
                 reading, excused, firstThrown, hitDepth, outcome, readerWrote, inBatch,
                 startPrev, heardAtStart, batchHeard, firstOrder, toldOrder, chained>>

(* flushOne 2095: the cell's eq compares the last told value to the new one. *)
EqSame ==
  /\ phase = "compare" /\ prev[cur.c] = val[cur.c]
  /\ phase' = "next" /\ cur' = NoRound
  /\ UNCHANGED <<val, prev, heard, inRound, depth, waiting, failed, calls,
                 excused, firstThrown, hitDepth, outcome, readerWrote>>
  /\ UNCHANGED batchVars

EqDiffers ==
  /\ phase = "compare" /\ prev[cur.c] # val[cur.c]
  /\ prev' = [prev EXCEPT ![cur.c] = val[cur.c]]
  /\ cur' = [cur EXCEPT !.left = WatchersOf(cur.c), !.v = val[cur.c]]
  /\ phase' = "tell"
  /\ toldOrder' = IF inBatch /\ cur.d = 1 THEN Append(toldOrder, cur.c) ELSE toldOrder
  /\ UNCHANGED <<val, heard, inRound, depth, waiting, failed, calls,
                 excused, firstThrown, hitDepth, outcome, readerWrote>>
  /\ UNCHANGED <<left, reading, inBatch, startPrev, heardAtStart, workVal, batchHeard,
                 firstOrder, chained>>

(* The user's eq throws in the telling. Since fix 0ebef947 the telling calls
   it through guardedEq 8928, so the throw goes to watcherThrew 9365 as a
   watcher's does: in the first round of a hot write it drains the rounds
   that wait and turns the flag off; in a waiting round drainRounds 9438
   catches it, and on the cold path openRound 9398. Each way the error is held. *)
EqThrows ==
  /\ phase = "compare"
  /\ firstThrown' = First(firstThrown, "eq")
  /\ excused' = excused \cup ToSet(WatchersOf(cur.c))
  /\ cur' = NoRound
  /\ phase' = "next" /\ failed' = First(failed, "eq")
  /\ UNCHANGED <<val, prev, heard, inRound, depth, waiting, calls, hitDepth, outcome,
                 readerWrote>>
  /\ UNCHANGED batchVars

Hear(w) ==
  /\ heard' = [heard EXCEPT ![w] = cur.v]
  /\ excused' = excused \ {w}
  /\ Count(w)

(* notifyLayer 2104: the next watcher hears the value. *)
WatcherHears ==
  /\ phase = "tell" /\ cur.left # <<>>
  /\ Hear(Head(cur.left))
  /\ cur' = [cur EXCEPT !.left = Tail(cur.left)]
  /\ UNCHANGED <<val, prev, inRound, depth, waiting, phase, failed, calls,
                 firstThrown, hitDepth, outcome, readerWrote>>
  /\ UNCHANGED <<left, reading, inBatch, startPrev, heardAtStart, workVal,
                 firstOrder, toldOrder, chained>>

(* The watcher writes the other cell: the value lands now, its round waits one
   deeper (ADR 0152 d2, d3, d5). A batch in a watcher runs its work inline,
   so its write is this step too (ADR 0207 d7). *)
WatcherWrites ==
  /\ phase = "tell" /\ cur.left # <<>>
  /\ LET w == Head(cur.left) IN
       /\ Writes[w] # "none"
       /\ Hear(w)
       /\ val' = [val EXCEPT ![Writes[w]] = 1 - val[Writes[w]]]
       /\ waiting' = Append(waiting, [c |-> Writes[w], d |-> cur.d + 1])
  /\ cur' = [cur EXCEPT !.left = Tail(cur.left)]
  /\ chained' = TRUE
  /\ UNCHANGED <<prev, inRound, depth, phase, failed, calls,
                 firstThrown, hitDepth, outcome, readerWrote>>
  /\ UNCHANGED <<left, reading, inBatch, startPrev, heardAtStart, workVal,
                 firstOrder, toldOrder>>

(* The watcher throws: the later watchers of this round are skipped
   (notifyLayer 2105, watcherThrew 9365, drainRounds 9438). *)
WatcherThrows ==
  /\ phase = "tell" /\ cur.left # <<>>
  /\ heard' = [heard EXCEPT ![Head(cur.left)] = cur.v]
  /\ Count(Head(cur.left))
  /\ excused' = (excused \ {Head(cur.left)}) \cup ToSet(Tail(cur.left))
  /\ failed' = First(failed, "watcher")
  /\ firstThrown' = First(firstThrown, "watcher")
  /\ cur' = NoRound /\ phase' = "next"
  /\ UNCHANGED <<val, prev, inRound, depth, waiting, calls, hitDepth, outcome, readerWrote>>
  /\ UNCHANGED <<left, reading, inBatch, startPrev, heardAtStart, workVal,
                 firstOrder, toldOrder, chained>>

RoundTold ==
  /\ phase = "tell" /\ cur.left = <<>>
  /\ cur' = NoRound /\ phase' = "next"
  /\ UNCHANGED <<val, prev, heard, inRound, depth, waiting, failed, calls,
                 excused, firstThrown, hitDepth, outcome, readerWrote>>
  /\ UNCHANGED batchVars

(* drainRounds 9431-9440: the next round that waited runs. *)
NextRound ==
  /\ phase = "next" /\ waiting # <<>> /\ Head(waiting).d <= LIMIT
  /\ cur' = [c |-> Head(waiting).c, d |-> Head(waiting).d, cold |-> FALSE,
             left |-> <<>>, v |-> 0]
  /\ depth' = Head(waiting).d
  /\ waiting' = Tail(waiting)
  /\ phase' = "compare"
  /\ UNCHANGED <<val, prev, heard, inRound, failed, calls,
                 excused, firstThrown, hitDepth, outcome, readerWrote>>
  /\ UNCHANGED batchVars

(* tooDeep 9433: past the limit, UpdateDepth; the finally clears the queue. *)
TooDeep ==
  /\ phase = "next" /\ waiting # <<>> /\ Head(waiting).d > LIMIT
  /\ excused' = excused \cup WatchersIn(waiting)
  /\ waiting' = <<>> /\ inRound' = FALSE /\ depth' = 0
  /\ phase' = "rest" /\ outcome' = "UpdateDepth" /\ hitDepth' = TRUE
  /\ UNCHANGED <<val, prev, heard, cur, failed, calls, firstThrown, readerWrote>>
  /\ UNCHANGED batchVars

(* The queue is empty: the round flag clears; the held error goes to the write. *)
RoundsEnd ==
  /\ phase = "next" /\ waiting = <<>>
  /\ inRound' = FALSE /\ depth' = 0 /\ phase' = "rest"
  /\ outcome' = IF failed = "none" THEN "ok" ELSE failed
  /\ UNCHANGED <<val, prev, heard, waiting, cur, failed, calls,
                 excused, firstThrown, hitDepth, readerWrote>>
  /\ UNCHANGED batchVars

Done ==
  /\ phase = "rest" /\ calls = MaxCalls
  /\ UNCHANGED vars

Next ==
  \/ \E c \in Cells : YouWrite(c)
  \/ \E c \in Cells : YouRelease(c)
  \/ \E c \in Cells : ReaderBuildWrites(c)
  \/ \E r \in BOOLEAN : YouBatch(r)
  \/ \E c \in Cells : WorkWrites(c) \/ WorkBatches(c)
  \/ WorkWriteInRead \/ WorkThrows \/ WorkEnds
  \/ EqSame \/ EqDiffers \/ EqThrows
  \/ WatcherHears \/ WatcherWrites \/ WatcherThrows \/ RoundTold
  \/ NextRound \/ TooDeep \/ RoundsEnd
  \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* RULES. Each comes from ADR text. *)

(* ADR 0152 d3 (and d1): a write made in a round waits, then runs after the
   rounds made before it. So once no call is on the stack, no round waits
   and no round is open. ("A round always ends.") *)
RoundEndsAtRest == phase = "rest" => (~inRound /\ waiting = <<>>)

(* ADR 0152 d1 and d3: a round tells the watchers of one write; each watcher
   hears the writes in order, so at rest it has heard the latest value.
   Excused, as the ADR allows: the later watchers of a round a watcher threw
   in (d8, "What it does not do"), the watchers of the rounds UpdateDepth
   cut (d6), and the watchers of a round whose own eq threw. *)
EveryWatcherTold ==
  phase = "rest" => \A w \in W : heard[w] = val[CellOf[w]] \/ w \in excused

(* ADR 0152 d5 + d6: no round deeper than the limit runs. *)
NoRoundPastLimit == cur.d <= LIMIT

(* ADR 0152 d6: past the limit, the first write raises UpdateDepth. *)
DepthRaises == (phase = "rest" /\ hitDepth) => outcome = "UpdateDepth"

(* ADR 0152 d8: a watcher that throws ends its own round only; the first
   error goes to the first write. Checked where d6 does not also apply: the
   ADR does not say which of the two wins (see the report). *)
FirstErrorToFirstWrite ==
  (phase = "rest" /\ firstThrown = "watcher" /\ ~hitDepth) => outcome = "watcher"

(* ADR 0157 d7 (was ADR 0152 d7): a build a reader starts must not write a
   cell: WriteInRead. *)
NoWriteInRead == ~readerWrote

(* ADR 0207 d3: no watcher hears while the batch's work runs; d7: neither
   does one at the end of a batch inside it. (Each hears before batch returns:
   EveryWatcherTold, at rest.) *)
NoTellInWork == phase = "work" => heard = heardAtStart

(* ADR 0207 d4, d5: in the batch's own rounds a watcher hears its cell once
   at most. *)
BatchTellsOnce == \A w \in W : batchHeard[w] <= 1

(* ADR 0207 d4: a watcher hears once when its cell ended the work on a value
   other than the one last told, and not at all when it ended where it began.
   Checked where no watcher wrote, so the batch's writes are the only ones. *)
BatchTellsLastOnly ==
  (phase = "rest" /\ inBatch /\ ~chained) =>
    \A w \in W : w \in excused \/
      batchHeard[w] = IF workVal[CellOf[w]] = startPrev[CellOf[w]] THEN 0 ELSE 1

(* ADR 0207 d6: two cells are told in the order of their first write. *)
BatchOrder ==
  \A i, j \in 1..Len(toldOrder) :
    i < j => Pos(firstOrder, toldOrder[i]) < Pos(firstOrder, toldOrder[j])

(* ADR 0207 d8, with ADR 0152 d8: when the work throws, its error is the
   first, so it goes to the caller, after the rounds that wait. Checked where
   d6 of ADR 0152 does not also apply. *)
WorkErrorToCaller ==
  (phase = "rest" /\ firstThrown = "work" /\ ~hitDepth) => outcome = "work"

(* ADR 0207 d11, ADR 0157 d7: a batch in a reader's build still raises
   WriteInRead to the caller. *)
BatchWriteInRead ==
  (phase = "rest" /\ firstThrown = "WriteInRead") => outcome = "WriteInRead"

=============================================================================
