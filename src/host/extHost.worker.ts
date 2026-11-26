/** Single framework-managed Extension Host Web Worker for Lite Editor. */
import 'src/services/bufferPolyfill';
import { createWorkerSelfTransport, HostRpcEndpoint } from './rpc';
import { bindExtHostRuntime } from './extHostRuntime';

const endpoint = new HostRpcEndpoint(createWorkerSelfTransport());
bindExtHostRuntime(endpoint);
