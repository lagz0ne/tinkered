/**
 * An answer that says that nothing was done: a refusal, or a list with one line for each thing
 * asked for, where every line says no.
 */
export function saysNo(said: unknown): boolean {
  if (typeof said !== "object" || said === null) return false;
  if ("kind" in said) return said.kind === "failed" || said.kind === "threw";
  const lines = Object.values(said).find((each) => Array.isArray(each));
  if (!Array.isArray(lines) || !lines.length) return false;
  return lines.every((line: unknown) => Object(line).success === false || saysNo(line));
}
