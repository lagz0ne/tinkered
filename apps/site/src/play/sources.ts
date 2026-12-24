// The library sources the editor opens read only: Core and React as written, so go to definition
// lands in the real code, not in a declaration file. Here are the names; `./texts` has the files.

/** Core and React, by the name the editor shows. */
export const libraryNames = [
  "@tinkered/core/main.ts",
  "@tinkered/core/index.ts",
  "@tinkered/core/errors.ts",
  "@tinkered/core/preset-symbol.ts",
  "@tinkered/core/trace-random.ts",
  "@tinkered/core/rpc.ts",
  "@tinkered/core/rpc-lifecycle.ts",
  "@tinkered/core/rpc-protocol.ts",
  "@tinkered/core/rpc-request.ts",
  "@tinkered/core/rpc-shape.ts",
  "@tinkered/core/rpc-transport.ts",
  "@tinkered/core/rpc-wire.ts",
  "@tinkered/core/remote-data.ts",
  "@tinkered/core/memory.ts",
  "@tinkered/react/index.ts",
  "@tinkered/react/errors.ts",
] as const;

export type LibraryName = (typeof libraryNames)[number];

/** The bare imports the library answers, and the file each one starts at. */
export const entries: Readonly<Record<string, string>> = {
  "@tinkered/core": "@tinkered/core/main.ts",
  "@tinkered/react": "@tinkered/react/index.ts",
};
