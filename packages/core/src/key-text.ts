import { raise } from "./errors";
import type { Data } from "./index";

/** A key or a part as text: fields sorted, then JSON, as TanStack Query does. Keyed data, a keyed
 * resource's config and remoteData's `status` share it (ADR 0135, 0150, 0202). It has its own
 * module so that both Core and remoteData use it with no public name (ADR 0202 decision 8). JSON
 * writes `undefined` in a list, `NaN` and `Infinity` as `null`, so each raises rather than
 * name the member of `null` (ADR 0202). */
export function keyText(label: string, key: Data.Key): string {
  if (typeof key === "string") return JSON.stringify(key);
  if (typeof key !== "object" || key === null) raise("InvalidKey", { label, field: "" });

  const fields = Object.keys(key).sort();
  for (const field of fields) {
    const value: unknown = key[field];
    if (value === undefined || (typeof value === "number" && !Number.isFinite(value))) {
      raise("InvalidKey", { label, field });
    }
  }
  return JSON.stringify(fields.map((field) => [field, key[field]]));
}

/** The reads a write can change, with the cell prefix on the wire. Reuse the sorted field order
 * for each subset (ADR 0135, 0137). */
export function readTexts(label: string, key: Data.Key, prefix = ""): string[] {
  const texts = [`${prefix}o${keyText(label, key)}`];
  if (typeof key === "string") return texts;

  const fields = Object.keys(key).sort();
  for (let mask = 0; mask < 1 << fields.length; mask++) {
    const pairs = fields.filter((_, at) => (mask >> at) & 1).map((f) => [f, key[f]]);
    texts.push(`${prefix}w${JSON.stringify(pairs)}`);
  }
  return texts;
}
