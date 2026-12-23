import { createFileRoute } from "@tanstack/react-router";

// The playground compiles and runs the project in this browser, from the session kept here. So
// the server has nothing to draw: it sends the shell, and names the page's code.
export const Route = createFileRoute("/play")({ ssr: false });
