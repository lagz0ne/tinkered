/**
 * Runs the models of `tinker.graph`'s near lines in tla-ts (ADR 0248). The command gives the
 * models on the input, as a JSON list of texts, and reads one answer for each from pipe 3: the
 * output has what tla-ts itself writes there.
 * A process of its own: tla-ts's API is async, and the command is not.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { check, compile } from "tla";

/** What the check of a model says: the input of its last step, when the two differ there. */
function checked({ status, violation, failure }) {
  if (status === "success") return { kind: "alike" };

  const label = violation?.trace.at(-1)?.label;
  if (status === "invariant-violation" && label) return { kind: "differ", label };
  return { kind: "unread", why: failure?.message ?? status };
}

/**
 * One model's answer. A note of tla-ts says that it did not call an action: then it tried no
 * input, and "no error" would be a silent pass.
 */
async function answerOf(source) {
  try {
    const spec = await compile({ source, fileName: "near.tla.ts" });
    const [note] = spec.notes;
    return note ? { kind: "unread", why: note } : checked(await check({ ...spec, workers: 1 }));
  } catch (error) {
    return { kind: "unread", why: String(error) };
  }
}

const answers = [];
for (const source of JSON.parse(readFileSync(0, "utf8"))) answers.push(await answerOf(source));
writeFileSync(3, JSON.stringify(answers));
