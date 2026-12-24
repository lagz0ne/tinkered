// Core and React as written, 0.6 MB: a file of its own, so they load with the editor, not with the
// page. `./sources` has their names.

import coreErrors from "@pkg/core/src/errors.ts?raw";
import coreIndex from "@pkg/core/src/index.ts?raw";
import coreMain from "@pkg/core/src/main.ts?raw";
import coreMemory from "@pkg/core/src/memory.ts?raw";
import corePresetSymbol from "@pkg/core/src/preset-symbol.ts?raw";
import coreRemoteData from "@pkg/core/src/remote-data.ts?raw";
import coreRpcLifecycle from "@pkg/core/src/rpc-lifecycle.ts?raw";
import coreRpcProtocol from "@pkg/core/src/rpc-protocol.ts?raw";
import coreRpcRequest from "@pkg/core/src/rpc-request.ts?raw";
import coreRpcShape from "@pkg/core/src/rpc-shape.ts?raw";
import coreRpcTransport from "@pkg/core/src/rpc-transport.ts?raw";
import coreRpcWire from "@pkg/core/src/rpc-wire.ts?raw";
import coreRpc from "@pkg/core/src/rpc.ts?raw";
import coreTraceRandom from "@pkg/core/src/trace-random.ts?raw";
import reactErrors from "@pkg/react/src/errors.ts?raw";
import reactIndex from "@pkg/react/src/index.ts?raw";

import type { LibraryName } from "./sources";

/** Each library source's text, by the name the editor shows. */
export const library: Readonly<Record<LibraryName, string>> = {
  "@tinkered/core/main.ts": coreMain,
  "@tinkered/core/index.ts": coreIndex,
  "@tinkered/core/errors.ts": coreErrors,
  "@tinkered/core/preset-symbol.ts": corePresetSymbol,
  "@tinkered/core/trace-random.ts": coreTraceRandom,
  "@tinkered/core/rpc.ts": coreRpc,
  "@tinkered/core/rpc-lifecycle.ts": coreRpcLifecycle,
  "@tinkered/core/rpc-protocol.ts": coreRpcProtocol,
  "@tinkered/core/rpc-request.ts": coreRpcRequest,
  "@tinkered/core/rpc-shape.ts": coreRpcShape,
  "@tinkered/core/rpc-transport.ts": coreRpcTransport,
  "@tinkered/core/rpc-wire.ts": coreRpcWire,
  "@tinkered/core/remote-data.ts": coreRemoteData,
  "@tinkered/core/memory.ts": coreMemory,
  "@tinkered/react/index.ts": reactIndex,
  "@tinkered/react/errors.ts": reactErrors,
};
