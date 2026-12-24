import { existsSync, readFileSync } from "node:fs";

/** By name: the URL of each file `scripts/vendor.ts` wrote. */
export type VendorUrls = Readonly<Record<string, string>>;

const file = new URL("../node_modules/.cache/vendor/urls.json", import.meta.url);

/** The vendor files for this build. None before the first `bun run vendor`: a test needs none. */
export const vendorUrls: VendorUrls = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : {};
