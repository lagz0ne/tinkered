import { operation, withRemoteDataServer } from "@tinkered/core";

import { api, board, list } from "@/notes";
import type { Notes } from "@/notes";

const add = operation({
  label: "notes.add.do",
  input: api["notes.add"].input,
  depends: { notes: list.controller },
  run: ({ notes }, { input, random }) => {
    const id = random.uuid();
    notes.set({ id, thread: input.thread, text: input.text });
    return { id };
  },
});

const remove = operation({
  label: "notes.remove.do",
  input: api["notes.remove"].input,
  depends: { notes: list.controller },
  run: ({ notes }, { input }) => {
    if (!notes.of(input).get()) return { kind: "gone" as const, id: input.id };
    notes.delete(input);
    return { kind: "removed" as const };
  },
});

const ops = { "notes.add": add, "notes.remove": remove } as const;

/** The server's one line: serves the list and answers the calls, each behind the app's guards. */
export const notesServer = (options: { guard: Notes.Guards }) =>
  [
    board({ serve: withRemoteDataServer(), onStart: options.guard }),
    api({ implement: ops, onStart: options.guard }),
  ] as const;
