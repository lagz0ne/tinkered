import { z } from "zod/mini";

/** One mail: who gets it, its subject and its text. */
export const letter = z.object({ to: z.string(), subject: z.string(), body: z.string() });

export type Letter = z.infer<typeof letter>;
