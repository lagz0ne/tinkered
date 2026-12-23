import { createHash } from "node:crypto";

/** A short name of a text: two texts with one name are the same. */
export const hashOf = (text: string) =>
  createHash("sha1").update(text).digest("base64url").slice(0, 16);
