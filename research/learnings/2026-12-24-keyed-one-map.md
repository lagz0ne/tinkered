# One map for a keyed cell

Card `core/keyed-one-map`. ADR 0227.

## Where the time went

One `set` in 10,000 rows on Node, 1,350 to 1,970 us:

- the copy of the map: about 1,100 to 1,500 us;
- the list made from the map: 260 to 390 us;
- the write itself: under 1 us.

A flat copy of the list is 9 to 12 us. So the copy
of the map was the cost, not the list. V8 copies a
map of 10,000 about 20 times slower than Bun does.

A `where` reader then looked at each row again:
180 us on Bun and 600 us on Node.

## What made it safe

- Speed and right answers are apart. Who may take
  the map is a question of speed. An old value makes
  its map again from its own list, so a wrong guess
  is only slow. With the check removed, 150 random
  plays still gave no different line.
- A reader edits its last answer only when that
  answer is for the value just before. With that
  check removed, 57 tests fail.

## What the first form got wrong

- It kept the old and the new slot of each row that
  a `setMany` changed. So 10,000 old rows lived
  until the next write. Now a value holds one old
  row at most.
- `indexOf` does not find `NaN`, so a cell of plain
  numbers lost a row.
- `setMany` first had a second map, for a throw in
  the middle. The old value makes its map again, so
  it is not needed.

## What the review found

All tests and 3,900 random plays had passed.

- A held reader read the key object that the caller
  gave to `delete`. The caller can change it before
  the read. Then the list was wrong for good. Now a
  value names Core's own key.
- A reader of an empty cell kept its old rows.
- The check of who owns the map did not know
  namespaces and signals. So a first write in a
  namespace took the map of a list that lived on,
  and an op with a signal copied a map that it
  could take.
- While I made the code smaller, a write read the
  cell a second time after `eq` ran. An `eq` that
  writes the cell then gave a list and a map that
  did not agree. The reviewer's random plays, with
  hooks and an `eq` that write, saw it. Mine had no
  such `eq`.

A list that an app changes in place, with a cast or
in plain JavaScript, is not repaired by the next
write any more, and that write can lose one more
row. The type is `readonly`.

## How it was measured

The cloud machine changes its speed by up to 2x. So
each slice is divided by a fixed loop that runs just
before and after it, and old and new run in turn.
The box queue did not run this.
