import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { SyntaxKind } from "typescript-api/ast";
import type { Node } from "typescript-api/ast";

import { sourceOf } from "./typed";
import type { Typed } from "./typed";

/** The top-level folders whose code the graph reads: no `outside` line names them. */
const graphed = new Set(["src", "cmds", "tinker"]);

/** A code file, as ADR 0186 names it: a script or a module, but no declaration file. */
const codeFile = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

const declarationFile = /\.d\.[mc]?ts$/;

/**
 * The files git shows at the app's root, from that root: tracked, plus new files `.gitignore`
 * does not drop. A `GIT_` variable is dropped: a commit hook sets `GIT_INDEX_FILE`, which
 * would read another repo's index. `undefined` when the root is in no repo.
 */
function gitFiles(root: string) {
  const env = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"));
  const args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"];
  const listed = spawnSync("git", args, {
    cwd: root,
    env: Object.fromEntries(env),
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  return listed.status === 0 ? listed.stdout.split("\0").filter(Boolean) : undefined;
}

/** Every file under a folder of the root, but `node_modules/` and folders that start with `.`. */
function walked(root: string, folder: string): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (!entry.isDirectory()) return entry.isFile() ? [path] : [];
    return entry.name === "node_modules" || entry.name.startsWith(".") ? [] : walked(root, path);
  });
}

/** The app's own files, from its root: those git shows, or all it holds when it is in no repo. */
export const filesOf = (root: string) => gitFiles(root) ?? walked(root, "");

/**
 * The lines of a file that hold code, as cloc counts them: a line that is not blank and not only
 * a comment. It reads the parsed tokens, so a `//` inside a string is code, and a blank line
 * inside a template string is not. TS 7 parses a doc comment into a `JSDoc` node: it is a
 * comment still, so its lines count only where code shares them.
 */
function codeLines(app: Typed.App, path: string, text: string) {
  const source = sourceOf(app, path, text);

  const lines = new Set<number>();
  const visit = (node: Node) => {
    if (node.kind === SyntaxKind.JSDoc) return;
    const children = node.getChildren(source);
    if (children.length) return children.forEach(visit);

    const start = node.getStart(source);
    const first = source.getLineAndCharacterOfPosition(start).line;
    const rows = text.slice(start, node.end).split("\n");
    rows.forEach((row, at) => {
      if (row.trim()) lines.add(first + at);
    });
  };
  visit(source);
  return lines.size;
}

/** The top-level folder a path is in; `.` for a file at the root. */
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.indexOf("/")) : ".");

/**
 * A code file outside `src/`, `cmds/` and `tinker/`, that the tree still has: git lists a
 * file deleted but not yet staged.
 */
function isOutsideCode(root: string, path: string) {
  if (graphed.has(folderOf(path)) || !codeFile.test(path) || declarationFile.test(path)) {
    return false;
  }
  const full = join(root, path);
  return existsSync(full) && statSync(full).isFile();
}

/**
 * Each top-level folder that holds code outside `src/`, `cmds/` and `tinker/`, sorted by name
 * (ADR 0186): its code files and their code lines.
 */
export function outsideCounts(app: Typed.App) {
  const { root } = app;
  const counts = new Map<string, { files: number; lines: number }>();
  for (const path of filesOf(root)) {
    if (!isOutsideCode(root, path)) continue;

    const folder = folderOf(path);
    const count = counts.get(folder) ?? { files: 0, lines: 0 };
    count.files += 1;
    count.lines += codeLines(app, path, readFileSync(join(root, path), "utf8"));
    counts.set(folder, count);
  }
  return [...counts].sort(([a], [b]) => (a < b ? -1 : 1));
}
