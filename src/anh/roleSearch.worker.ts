import { createRoleSearchWorkerHandler, type RoleSearchWorkerRequest } from '@anh/compat-core/role-search-worker';

const handle = createRoleSearchWorkerHandler(message => self.postMessage(message));
self.onmessage = (event: MessageEvent<RoleSearchWorkerRequest>) => handle(event.data);
