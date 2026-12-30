import { relative } from "node:path";

import type { Codemod } from "./codemods";
import type { Typed } from "./typed";

const codeFile = /\.(?:ts|tsx|mts|cts)$/;

/**
 * Pure source rewriter for the 0.63.0 size-split API changes:
 * 1. `capsules: [...]` -> `capsules: withCapsules([...])`
 * 2. `observe: { ... }` -> `observe: withTrace({ ... })`
 * 3. `data({ ..., mode: "keyed", ... })` -> `keyedData({ ... })`
 * 4. `resource({ ..., mode: "keyed", ... })` -> `keyedResource({ ... })`
 * 5. `serve: true` -> `serve: withRemoteDataServer()`
 * 6. Inline `scope.run({ depends, run })` -> flagged in `byHand`.
 */
export function rewriteSizeSplit(text: string): { text: string; changed: boolean; byHand: number[] } {
  const needed = new Set<string>();
  const byHand: number[] = [];
  let out = text;

  // Helper: wrap matching balanced delimiter after a prefix regex
  const wrapBalanced = (
    src: string,
    prefixRe: RegExp,
    openCh: string,
    closeCh: string,
    wrapper: string,
  ): string => {
    let res = "";
    let i = 0;
    while (i < src.length) {
      const m = prefixRe.exec(src.slice(i));
      if (!m || m.index !== 0) {
        res += src[i++];
        continue;
      }
      // Check if already wrapped
      const prefix = m[0];
      const exprStart = i + prefix.length - 1; // points at openCh
      let depth = 0;
      let j = exprStart;
      let inStr: string | null = null;
      while (j < src.length) {
        const ch = src[j]!;
        if (inStr) {
          if (ch === "\\") {
            j += 2;
            continue;
          }
          if (ch === inStr) inStr = null;
        } else if (ch === '"' || ch === "'" || ch === "`") {
          inStr = ch;
        } else if (ch === openCh) {
          depth++;
        } else if (ch === closeCh) {
          depth--;
          if (depth === 0) {
            j++;
            break;
          }
        }
        j++;
      }
      needed.add(wrapper);
      res += prefix.slice(0, -1) + wrapper + "(" + src.slice(exprStart, j) + ")";
      i = j;
    }
    return res;
  };

  // Only transform files that import @tinkered/core
  if (!/@tinkered\/core/.test(out)) return { text, changed: false, byHand };

  // 1. capsules: [...] -> capsules: withCapsules([...])
  out = wrapBalanced(out, /^capsules\s*:\s*\[/, "[", "]", "withCapsules");

  // 2. observe: { ... } -> observe: withTrace({ ... })
  out = wrapBalanced(out, /^observe\s*:\s*\{/, "{", "}", "withTrace");

  // 3. data({ ... mode: "keyed" ... }) -> keyedData({ ... }) with balanced brace scan
  {
    let res = "";
    let i = 0;
    while (i < out.length) {
      const m = /^(data|resource)\s*\(\s*\{/.exec(out.slice(i));
      if (!m || (i > 0 && /[A-Za-z0-9_$]/.test(out[i - 1]!))) {
        res += out[i++];
        continue;
      }
      const fn = m[1]!;
      const openIdx = i + m[0].length - 1;
      let depth = 0, j = openIdx, inStr: string | null = null;
      while (j < out.length) {
        const ch = out[j]!;
        if (inStr) { if (ch === "\\") { j += 2; continue; } if (ch === inStr) inStr = null; }
        else if (ch === '"' || ch === "'" || ch === "`") inStr = ch;
        else if (ch === "{") depth++;
        else if (ch === "}") { depth--; if (depth === 0) { j++; break; } }
        j++;
      }
      const body = out.slice(openIdx, j);
      if (/\bmode\s*:\s*["']keyed["']/.test(body)) {
        const nextFn = fn === "data" ? "keyedData" : "keyedResource";
        needed.add(nextFn);
        const cleaned = body.replace(/\bmode\s*:\s*["']keyed["']\s*,?\s*/g, "");
        res += nextFn + "(" + cleaned;
        i = j;
      } else {
        res += out[i++];
      }
    }
    out = res;
  }

  // 4. serve: true -> serve: withRemoteDataServer()
  if (/\bserve\s*:\s*true\b/.test(out)) {
    out = out.replace(/\bserve\s*:\s*true\b/g, "serve: withRemoteDataServer()");
    needed.add("withRemoteDataServer");
  }

  // 5. Flag inline .run({ ... run: ... }) / .settle({ ... run: ... }) in byHand
  const lines = out.split("\n");
  for (let idx = 0; idx < lines.length; idx++) {
    if (/\.(?:run|settle)\s*\(\s*\{/.test(lines[idx]!)) byHand.push(idx + 1);
  }

  // 6. Add missing imports from @tinkered/core
  if (needed.size > 0) {
    out = out.replace(
      /import\s*\{([^}]+)\}\s*from\s*["']@tinkered\/core["']/,
      (full, names: string) => {
        const existing = new Set(names.split(",").map((s) => s.trim()).filter(Boolean));
        const toAdd = [...needed].filter((n) => !existing.has(n));
        if (!toAdd.length) return full;
        const merged = [...existing, ...toAdd].join(", ");
        return `import { ${merged} } from "@tinkered/core"`;
      },
    );
  }

  return { text: out, changed: out !== text, byHand };
}

/**
 * The `0.63.0 size-split` codemod: migrates `capsules: [...]`, `observe: {...}`,
 * `data/resource({ mode: "keyed" })`, and `serve: true` to the explicit opt-in helpers.
 */
export function sizeSplit(app: Typed.App): Codemod.Result {
  const { root, project, held } = app;
  if (!project) return { texts: new Map(), byHand: [] };
  const texts = new Map<string, string>();
  const byHand: Codemod.ByHand[] = [];
  for (const name of held) {
    const path = relative(root, name).replaceAll("\\", "/");
    if (path.startsWith("../") || path.includes("node_modules/") || !codeFile.test(path)) continue;
    const source = project.program.getSourceFile(name);
    if (!source || source.isDeclarationFile) continue;
    const res = rewriteSizeSplit(source.text);
    if (res.changed) texts.set(path, res.text);
    for (const line of res.byHand) byHand.push({ path, line });
  }
  return { texts, byHand };
}
