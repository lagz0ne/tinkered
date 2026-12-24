import { opens } from "./wire";

/** The tables some statements read, put new rows in, and write over. */
export type Touches = { reads: Set<string>; puts: Set<string>; sets: Set<string> };

const locks =
  /^\s*(commit|rollback|end)\b|\bfor\s+(update|share|no key)|advisory|repeatable|serializable/i;

function verbOn(sql: string, table: string) {
  const write = `(insert\\s+into|update|delete\\s+from)\\s+(only\\s+)?("?\\w+"?\\.)?"?${table}"?(?!\\w)`;
  return new RegExp(write, "i").exec(sql)?.[1].toLowerCase();
}

export function touchesOf(sqls: string[], tables: string[]): Touches {
  const found: Touches = { reads: new Set(), puts: new Set(), sets: new Set() };
  for (const sql of sqls.filter((each) => !opens(each))) {
    for (const table of tables.filter((each) => new RegExp(`\\b${each}\\b`, "i").test(sql))) {
      const verb = verbOn(sql, table);
      if (!verb) found.reads.add(table);
      else (verb.startsWith("insert") ? found.puts : found.sets).add(table);
    }
  }
  return found;
}

const some = (one: Set<string>, others: Set<string>[]) =>
  [...one].some((table) => others.some((other) => other.has(table)));

/** Whether one call writes what the other reads or writes. */
export function meet(one: Touches, two: Touches, unique: ReadonlySet<string>) {
  const hits = (a: Touches, b: Touches) =>
    some(a.sets, [b.reads, b.sets]) || some(a.puts, [b.reads, b.sets]);
  const bothPut = [...one.puts].some((table) => two.puts.has(table) && unique.has(table));
  return hits(one, two) || hits(two, one) || bothPut;
}

/**
 * Whether the other call must be tried on both sides of this statement (partial-order reduction):
 * one of the two writes what the other touches, or it takes a lock, or it ends the transaction.
 */
export function matters(sql: string, other: Touches, tables: string[]) {
  if (locks.test(sql)) return true;
  const { reads, puts, sets } = touchesOf([sql], tables);
  const writes = [other.puts, other.sets];
  const all = [...writes, other.reads];
  return some(puts, all) || some(sets, all) || some(reads, writes);
}
