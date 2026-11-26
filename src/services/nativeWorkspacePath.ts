import { Directory, Filesystem } from '@capacitor/filesystem';
import type { FsEntry } from './filesystem';

/** Physical paths for native services. SAF document URIs require another backend. */
export async function resolveNativeWorkspacePath(root: FsEntry): Promise<string> {
  if (root.path?.startsWith('content:')) throw new Error('此目录只提供 SAF URI，原生服务需要可访问的本地目录');
  const { uri } = await Filesystem.getUri({ path: root.path || '', directory: root.capDirectory ?? Directory.Documents });
  if (!uri.startsWith('file://')) throw new Error('工作区无法映射到原生服务使用的本地路径');
  return decodeURIComponent(new URL(uri).pathname);
}
