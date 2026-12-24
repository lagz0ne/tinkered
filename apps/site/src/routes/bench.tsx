import { createFileRoute } from "@tanstack/react-router";

// The benchmark runs six stores in this browser. One of them patches React when it loads, so the
// server, which draws every page with one React, never loads this page.
export const Route = createFileRoute("/bench")({ ssr: false });
