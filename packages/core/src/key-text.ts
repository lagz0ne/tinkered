import { raise } from "./errors";
import type { Data } from "./index";

/** A key or a part as text: fields sorted, then JSON, as TanStack Query does. Keyed data, a keyed
 * resource's config and remoteData's `status` share it (ADR 0135, 0150, 0202). It has its own
 * module so that both Core and remoteData use it with no public name (ADR 0202 decision 8). JSON
 * writes `undefined` in a list, `NaN` and `Infinity` as `null`, so each raises rather than
 * name the member of `null` (ADR 0202). */
export function keyText(label: string, key: Data.Key): string {
  return JSON.stringify(pairsOf(label, key));
}

function pairsOf(label: string, key: Data.Key) {
  if (typeof key === "string") return key;
  if (typeof key !== "object" || key === null) raise("InvalidKey", { label, field: "" });

  return Object.keys(key)
    .sort()
    .map((field) => {
      const value = key[field];
      if (value === undefined || (typeof value === "number" && !Number.isFinite(value))) {
        raise("InvalidKey", { label, field });
      }
      return [field, value] as const;
    });
}

/** Visit the exact reader first, then the active filters in subset order (ADR 0135, 0137).
 * The last differing field decides which subset comes first, without a bit limit. */
export function readTexts(
  label: string,
  key: Data.Key,
  parts: ReadonlyMap<string, { part: Data.Key | undefined; window?: Data.Key | undefined }>,
  prefix = "",
): string[] {
  const pairs = pairsOf(label, key);
  const exact = prefix + "o" + JSON.stringify(pairs);
  if (typeof pairs === "string") return [exact];
  const where = prefix + "w";

  /** Probe small keys directly when that costs fewer lookups than visiting all readers. */
  const found: string[] = [];
  const count = 2 ** pairs.length;
  if (count < parts.size) {
    for (let i = 0; i < count; i++) {
      found.push(where + JSON.stringify(pairs.filter((_, j) => (i >> j) & 1)));
    }
  } else {
    pairs.reverse();
    parts.forEach(({ part, window }, at) => {
      if (!window && part && at.startsWith(where) && matches(key, part)) found.push(at);
    });
    found.sort((a, b) => {
      const x = parts.get(a)!.part as object,
        y = parts.get(b)!.part as object;
      for (const [f] of pairs) {
        const diff = +Object.hasOwn(x, f) - +Object.hasOwn(y, f);
        if (diff) return diff;
      }
      return 0;
    });
  }
  found.unshift(exact);
  return found;
}

/** Compare own fields without building a field list for each row of a filter. */
export function matches(key: Data.Key, part: Data.Key): boolean {
  const row = key as Record<string, unknown>;
  const filter = part as Record<string, unknown>;
  for (const f in filter) {
    if (Object.hasOwn(filter, f) && (!Object.hasOwn(row, f) || row[f] !== filter[f])) return false;
  }
  return true;
}
