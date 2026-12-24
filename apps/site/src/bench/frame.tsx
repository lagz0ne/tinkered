import { ClientOnly } from "@tanstack/react-router";

import { N } from "./state";

/**
 * `/bench`. The site draws with Preact, and the benchmark compares stores on React, so it runs in a
 * frame with a page of its own (`cmds/bench.tsx`). The frame is as high as its page.
 */
export function BenchFrame() {
  return (
    <main className="bench">
      <header className="head">
        <p className="kicker">Bench</p>
        <h1>The cost of a change</h1>
        <p className="lede">
          One slice. {N} components. How much work does one update take, in your browser?
        </p>
      </header>
      <ClientOnly fallback={<iframe title="Benchmark" />}>
        <iframe
          title="Benchmark"
          src="/bench.html"
          onLoad={(event) => {
            const frame = event.currentTarget;
            const page = frame.contentDocument?.documentElement;
            if (!page) return;

            new ResizeObserver(() => {
              frame.style.height = `${page.offsetHeight}px`;
            }).observe(page);
          }}
        />
      </ClientOnly>
    </main>
  );
}
