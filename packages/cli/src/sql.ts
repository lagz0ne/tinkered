/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
/** One fault in a statement: `was` is the part, `now` what is there in place of it, `text` the whole. */
export type SqlChange = { was: string; now: string; text: string };

type Token = { text: string; at: number; end: number; depth: number };

/** The words of a statement. `${…}`, a quoted text and a comment are each one piece. */
function tokensOf(text: string): Token[] {
  const found: Token[] = [];
  let depth = 0;
  for (let at = 0; at < text.length;) {
    let end = at + 1;
    if (/\s/.test(text[at]!)) {
      at = end;
      continue;
    }
    if (text.startsWith("${", at)) {
      let open = 0;
      for (end = at + 1; end < text.length; end++) {
        if (text[end] === "{") open++;
        if (text[end] === "}" && --open === 0) break;
      }
      end++;
    } else if (text.startsWith("--", at)) {
      const line = text.indexOf("\n", at);
      at = line < 0 ? text.length : line;
      continue;
    } else if (text[at] === "'" || (text[at] === '"' && text.includes('"', at + 1))) {
      end = text.indexOf(text[at]!, at + 1) + 1 || text.length;
    } else if (/[\w$:@.]/.test(text[at]!)) {
      while (end < text.length && /[\w$:@.]/.test(text[end]!) && !text.startsWith("${", end)) end++;
    } else if (/[<>=!|]/.test(text[at]!)) {
      while (end < text.length && /[<>=|]/.test(text[end]!)) end++;
    }
    const word = text.slice(at, end);
    if (word === ")") depth--;
    found.push({ text: word, at, end, depth });
    if (word === "(") depth++;
    at = end;
  }
  return found;
}

const is = (token: Token | undefined, words: string) =>
  token !== undefined && new RegExp(`^(?:${words})$`, "i").test(token.text);

const ends =
  "and|or|where|group|order|limit|offset|having|union|except|intersect|returning|left|right|inner|full|cross|join|on|set|values|window|for|when|then|else|end|do|as";

/**
 * The faults of a statement, or of a part of one: a condition that always holds, a comparison
 * turned round, an outer join made an inner one, an order or a limit left out. Each keeps the
 * parameters, so the statement still runs.
 */
export function sqlChanges(text: string): SqlChange[] {
  const tokens = tokensOf(text);
  const found: SqlChange[] = [];
  const swap = (from: number, to: number, now: string) =>
    found.push({
      was: text.slice(from, to),
      now,
      text: text.slice(0, from) + now + text.slice(to),
    });

  /** An `and` that is the second half of `between a and b`. */
  const joinsRange = (at: number) =>
    is(tokens[at], "and") &&
    is(
      tokens.slice(0, at).findLast((each) => is(each, "between|and|or|where|on")),
      "between",
    );

  for (const [at, token] of tokens.entries()) {
    const next = tokens[at + 1];
    if (!next) break;
    if (is(token, "where|and|having") && !joinsRange(at)) {
      let to = at + 1;
      for (; to < tokens.length; to++) {
        const each = tokens[to]!;
        if (each.depth < token.depth) break;
        if (
          each.depth === token.depth &&
          !joinsRange(to) &&
          (is(each, ends) || each.text === ";")
        ) {
          break;
        }
      }
      // Code at the end, `a = b ${only}`, may hold the next condition: it stays outside.
      const part = text.slice(next.at, tokens[to - 1]!.end).replace(/(?<!=|<|>)\s+\$\{\w+\}$/, "");
      const allCode = to === at + 2 && next.text.startsWith("${");
      if (!allCode && to > at + 1) swap(next.at, next.at + part.length, `(${part} OR 1 = 1)`);
    }
    if (is(token, "<|<=|>|>=")) {
      const now: Record<string, string> = { "<": "<=", "<=": "<", ">": ">=", ">=": ">" };
      swap(token.at, token.end, now[token.text]!);
    }
    if (is(token, "left") && is(next, "join|outer")) {
      swap(token.at, tokens[at + (is(next, "outer") ? 2 : 1)]!.end, "JOIN");
    }
    if (is(token, "desc")) swap(token.at, token.end, "ASC");
  }
  const last = tokens.at(-1);
  if (last && is(last, "desc")) swap(last.at, last.end, "ASC");
  return found;
}

/** Whether a text in the code is SQL, by its first words. */
export const isSql = (text: string) =>
  /^\s*(select\b[\s\S]+\bfrom\b|insert\s+(or\s+\w+\s+)?into\b|update\s+[\w."]+\s+set\b|delete\s+from\b|with\b[\s\S]+\bas\b\s*\(|where\s|and\s+[\w.(]+)/i.test(
    text,
  );
