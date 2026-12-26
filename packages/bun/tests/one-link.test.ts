import { expect, test } from "vitest";

/** What a page's bundle holds when it takes one export of the built client. */
async function pageWith(name: "http" | "ws") {
  const built = await Bun.build({
    entrypoints: ["/page.ts"],
    files: { "/page.ts": `import { ${name} } from "@tinkered/bun/client"; console.log(${name});` },
    external: ["@tinkered/core"],
    target: "browser",
  });

  return built.outputs[0]!.text();
}

test("a page with one link carries nothing of the other", async () => {
  const [ws, http] = await Promise.all([pageWith("ws"), pageWith("http")]);

  expect({ ws: ws.includes("ws.url"), http: ws.includes("http.url") }).toEqual({
    ws: true,
    http: false,
  });
  expect({ ws: http.includes("ws.url"), http: http.includes("http.url") }).toEqual({
    ws: false,
    http: true,
  });
});
