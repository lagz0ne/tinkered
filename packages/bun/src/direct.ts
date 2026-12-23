import { execution, isError, parse } from "@tinkered/core";
import type { Observe, Operation, Scope, Tag, transport } from "@tinkered/core";
import { isReadOnly } from "@tinkered/core/linked";

import type { coding } from "./codec";

type Service = transport.Service;
type Reply = transport.Reply;
type Contract = NonNullable<Service["contracts"]>[string];
type Code = ReturnType<typeof coding>;

/** One address a server answers with one run, and the steps on each side of the run. */
export type Direct = {
  readonly op: Operation.Handle<unknown, unknown>;
  /** The input the contract admits, or the reply's text when the call ends here, with one line. */
  readonly read: (
    text: string,
    execution?: string,
  ) => { readonly input: unknown } | { readonly reply: string };
  /** The reply's text for what the run answered; it throws for a value the contract refuses. */
  readonly answered: (out: unknown) => string;
  /** The reply's text for a throw: `failed`, and its cause stays in this side's log. */
  readonly failed: (error: unknown, execution?: string) => string;
};

const invalid: Reply = { ok: false, kind: "invalid", payload: {} };
const failed: Reply = { ok: false, kind: "failed", payload: {} };

/**
 * The steps of `serve` and `rpc.answer` around the run, for one address: decode, the contract's
 * input; then the contract's output, encode.
 */
function stepsOf(
  address: string,
  contract: Contract,
  label: string,
  { decode, answerText }: Code,
  log: Observe.Logger,
): Pick<Direct, "read" | "answered" | "failed"> {
  /** The text of a kept answer: the value never changes, so neither does its text. */
  const texts = new WeakMap<object, string>();
  const textOf = (out: unknown) =>
    answerText(address, { ok: true, value: parse(contract.output, out) });
  return {
    read(text, id) {
      const value = decode(address, text);
      if (!value.ok) return { reply: answerText(address, value) };
      try {
        return { input: parse(contract.input, value.value) };
      } catch {
        log.info(`${label} call invalid`, { address, execution: id });
        return { reply: answerText(address, invalid) };
      }
    },
    answered(out) {
      if (!isReadOnly(out)) return textOf(out);
      const kept = texts.get(out);
      if (kept !== undefined) return kept;

      const text = textOf(out);
      texts.set(out, text);
      return text;
    },
    failed(error, id) {
      log.error(`${label} call failed`, {
        address,
        execution: id,
        cause: String(error),
        stack: String(Object(error).stack ?? ""),
      });
      return answerText(address, failed);
    },
  };
}

/**
 * The addresses the graph lists that are one plain run in this scope: no hook, no retry, no bytes.
 * The list is the graph's word; the services are what this scope installed. Both must agree.
 */
export function directsOf(
  routes: readonly string[],
  table: ReadonlyMap<string, Service>,
  code: Code,
  log: Observe.Logger,
  plainOf: (service: Service) => transport.Plain | null | undefined,
) {
  return new Map(
    routes.flatMap((address): [string, Direct][] => {
      const service = table.get(address);
      const op = service && plainOf(service)?.get(address);
      const contract = service?.contracts?.[address];
      if (!op || !contract) return [];

      const steps = stepsOf(address, contract, String(service.label), code, log);
      return [[address, { op, ...steps }]];
    }),
  );
}

/** The caller's execution id as a tag, when it is a plain id (as `rpc.answer` binds it). */
export const idOf = (id: string | undefined): Tag.Binding<unknown>[] =>
  id && /^[\w-]{1,64}$/.test(id) ? [execution(id)] : [];

/**
 * The run of a direct address, in a session of its own: the reply's text, where a throw is a
 * `failed` reply, or none when the scope is closed. The session ends as the run ends: a transaction
 * commits before the reply and rolls back after a throw, as in the full path. It holds the
 * caller's id, so the run needs none of its own.
 */
export async function runDirect(
  one: Direct,
  scope: Scope.Handle,
  options: Scope.Options,
  input: unknown,
  id: string | undefined,
) {
  let isOpen = false;
  try {
    const out = await scope.session(options, (session) => {
      isOpen = true;
      return session.run(one.op, { input });
    });
    return one.answered(out);
  } catch (error) {
    return !isOpen && isError(error, "Disposed") ? null : one.failed(error, id);
  }
}
