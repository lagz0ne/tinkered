/** An object with fields to look at: a JSON file's text, or a thing of another program. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
