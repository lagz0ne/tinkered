// The package entry: Core's units and scope (./index), and the rpc and remoteData primitives
// (ADR 0130). rpc sits on the units, so it is joined here, after them, and ./index never
// imports it.
export * from "./index";

export { bytes, channel, execution, rpc } from "./rpc";
export type { RpcFault } from "./rpc";
/** What a `bytes` field holds: a Blob on the client, the request body on the server. */
export type { Body as RpcBody } from "./rpc-wire";

/** What an `rpc()` or `remoteData()` value's type names: a package's built types write these. */
export type {
  Answer as RpcAnswer,
  BytesLimit as RpcBytesLimit,
  Call as RpcCall,
  Entry as RpcEntry,
  Fault as RpcFaultKind,
  Hooks as RpcHooks,
  OnError as RpcOnError,
  OnFinish as RpcOnFinish,
  OnStart as RpcOnStart,
  OnSuccess as RpcOnSuccess,
  Stream as RpcStream,
  Watch as RpcWatch,
} from "./rpc-transport";

export { remoteData, withRemoteDataServer } from "./remote-data";
export type { PartState, RemoteDataServerPlugin, RemoteFault } from "./remote-data";

/** What a transport package builds on: the protocol, its wire shapes and the lifecycle hooks. */
export * as transport from "./rpc-transport";
