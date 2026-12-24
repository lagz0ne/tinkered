import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { filesOf } from "@/outside";

export declare namespace Schema {
  /**
   * What the database does by itself, which no operation names: `triggers` when it has one, so any
   * write may write any table; `parents`, the tables whose rows take others with them when they
   * go, or `*` for one the text does not say; and `views`, names that read other tables. `where`
   * is the file that says each.
   */
  type Own = {
    triggers: string[];
    parents: ReadonlyMap<string, string>;
    views: ReadonlyMap<string, string>;
  };
}

/** A file that may hold a schema: a migration, or code. A test's own schema is not the app's. */
const isSchemaFile = (path: string) =>
  /\.(?:sql|[mc]?[jt]s)$/.test(path) && !/(?:^|\/)tests?\/|\.test\.|\.d\.ts$/.test(path);

const plain = (word = "") => word.replaceAll(/["'`[\]]/g, "").toLowerCase();

/** `references "user" ("id") on delete cascade`, on one line or more. */
const cascades =
  /\breferences\s+(["'`\w]+)[^,;]*?\bon\s+(?:delete|update)\s+(?:cascade|set\s+(?:null|default))/gi;

/** Drizzle's `references(() => user.id, { onDelete: "cascade" })`: the table is a const there. */
const drizzleCascade = /\bon(?:Delete|Update):\s*["'](?:cascade|set (?:null|default))["']/;

const viewNames =
  /\bcreate\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|materialized\s+)*view\s+(?:if\s+not\s+exists\s+)?(["'`\w]+)/gi;

/** Drizzle's views: `sqliteView("name")`. */
const drizzleViews = /\b\w+View\(\s*["'](\w+)["']/g;

const trigger = /\bcreate\s+(?:temp(?:orary)?\s+)?trigger\b/i;

/** What the app's schema makes the database do by itself, from the text of its files. */
export function schemaOf(root: string): Schema.Own {
  const triggers: string[] = [];
  const parents = new Map<string, string>();
  const views = new Map<string, string>();
  for (const path of filesOf(root).filter(isSchemaFile)) {
    const full = join(root, path);
    if (!existsSync(full) || !statSync(full).isFile()) continue;

    const text = readFileSync(full, "utf8");
    if (trigger.test(text)) triggers.push(path);
    if (drizzleCascade.test(text)) parents.set("*", path);
    for (const [, name] of text.matchAll(cascades)) parents.set(plain(name), path);
    for (const [, name] of [...text.matchAll(viewNames), ...text.matchAll(drizzleViews)]) {
      views.set(plain(name), path);
    }
  }
  return { triggers, parents, views };
}
