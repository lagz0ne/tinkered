/** The real schemas of `late-contract`: only `notesSchemas` imports this file. */
import { z } from "zod";

import type { RpcBody } from "@/main";

import { attachIn, attachOut, echoIn, echoOut, row } from "./late-contract";

echoIn.fill(z.object({ n: z.number().int() }));
echoOut.fill(z.object({ n: z.number() }));
attachIn.fill(z.object({ name: z.string().min(1), file: z.custom<RpcBody>() }));
attachOut.fill(z.object({ name: z.string(), text: z.string() }));
row.fill(z.object({ book: z.string(), id: z.string(), amount: z.number() }));
