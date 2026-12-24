import type { VendorUrls } from "@repo/apps/site/scripts/vendor-urls";

/** Vite puts only the URLs into the browser bundle. */
declare const __VENDOR_URLS__: VendorUrls;

/** By name: the URL of each module the preview imports, and of the compiler. */
export const vendor = __VENDOR_URLS__;
