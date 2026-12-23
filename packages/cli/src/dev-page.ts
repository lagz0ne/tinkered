import { createServer } from "vite-plus";

// The page's half of `tinker dev` (ADR 0220), its own program, on Bun, in the app's folder: the
// app's `vite-plus` with the app's config. `vp dev` would start Vite in one more process, and a
// stop does not reach that one.
const server = await createServer();
await server.listen();

server.printUrls();
server.bindCLIShortcuts({ print: true });
