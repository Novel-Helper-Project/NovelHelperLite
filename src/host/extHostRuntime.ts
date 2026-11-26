import { ExtHostStateMirror } from './extHostMirrors';
import type { HostRpcEndpoint } from './rpc';
import type {
  ExtHostServiceMap,
  HostNotificationMap,
  MainThreadServiceMap,
} from './protocol';
import type { CompanionHttpInvoker } from 'src/services/webGitHttpTransport';
import type { PortableJson5Service } from 'better-json5/portable';

export interface BoundExtHostRuntime {
  mirror: ExtHostStateMirror;
  dispose(): void;
}

/**
 * Binds Lite Editor's framework-managed background services and state mirrors onto an RPC endpoint.
 * Shared identically by the real browser Extension Host Worker and in-memory test/Node hosts.
 */
export function bindExtHostRuntime(endpoint: HostRpcEndpoint): BoundExtHostRuntime {
  const mirror = new ExtHostStateMirror();
  const disposables: Array<() => void> = [];
  const companionHttp: CompanionHttpInvoker = (req) =>
    endpoint.call<
      MainThreadServiceMap['main.gitHttpRequest']['params'],
      MainThreadServiceMap['main.gitHttpRequest']['result']
    >('main.gitHttpRequest', req);

  disposables.push(
    endpoint.onNotification<HostNotificationMap['mirror.sync']>('mirror.sync', (snapshot) => {
      mirror.apply(snapshot);
    }),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['host.ping']['params'], ExtHostServiceMap['host.ping']['result']>(
      'host.ping',
      () => ({ ready: true, generation: mirror.generation }),
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['obsidian.scan']['params'], ExtHostServiceMap['obsidian.scan']['result']>(
      'obsidian.scan',
      async ({ content }) => {
        const { scanObsidianContent } = await import('src/services/obsidianScanCore');
        return scanObsidianContent(content);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['roleLibrary.build']['params'], ExtHostServiceMap['roleLibrary.build']['result']>(
      'roleLibrary.build',
      async (input) => {
        const { buildRoleLibrarySnapshot } = await import('src/services/roleLibraryCore');
        return buildRoleLibrarySnapshot(input);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['sqlite.read']['params'], ExtHostServiceMap['sqlite.read']['result']>(
      'sqlite.read',
      async ({ baseline, wal, journal }) => {
        const { sqliteReadSnapshot } = await import('src/services/sqliteTrackingEngine');
        return sqliteReadSnapshot(baseline, wal ?? null, journal ?? null);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['sqlite.commit']['params'], ExtHostServiceMap['sqlite.commit']['result']>(
      'sqlite.commit',
      async ({ baseline, statements }, ctx) => {
        const { sqliteCommitStatements } = await import('src/services/sqliteTrackingEngine');
        const result = await sqliteCommitStatements(baseline, statements);
        ctx.transfer([result.bytes.buffer]);
        return result;
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['sqlite.optimize']['params'], ExtHostServiceMap['sqlite.optimize']['result']>(
      'sqlite.optimize',
      async ({ baseline, expected }, ctx) => {
        const { sqliteOptimizeDatabase } = await import('src/services/sqliteTrackingEngine');
        const result = await sqliteOptimizeDatabase(baseline, expected);
        ctx.transfer([result.bytes.buffer]);
        return result;
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['sqlite.checkpointWal']['params'], ExtHostServiceMap['sqlite.checkpointWal']['result']>(
      'sqlite.checkpointWal',
      async ({ baseline, wal, journal }, ctx) => {
        const { sqliteCheckpointWal } = await import('src/services/sqliteTrackingEngine');
        const result = await sqliteCheckpointWal(baseline, wal ?? null, journal ?? null);
        ctx.transfer([result.bytes.buffer]);
        return result;
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.identity']['params'], ExtHostServiceMap['webGit.identity']['result']>(
      'webGit.identity',
      async ({ handle }) => {
        const { webGitReadIdentity } = await import('src/services/webGitOperations');
        return webGitReadIdentity(handle);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.init']['params'], ExtHostServiceMap['webGit.init']['result']>(
      'webGit.init',
      async (args) => {
        const { webGitInit } = await import('src/services/webGitOperations');
        await webGitInit(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webGit.configureLocalIdentity']['params'],
      ExtHostServiceMap['webGit.configureLocalIdentity']['result']
    >('webGit.configureLocalIdentity', async (args) => {
      const { webGitConfigureLocalIdentity } = await import('src/services/webGitOperations');
      await webGitConfigureLocalIdentity(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webGit.initialCommit']['params'],
      ExtHostServiceMap['webGit.initialCommit']['result']
    >('webGit.initialCommit', async (args, ctx) => {
      const { webGitInitialCommit } = await import('src/services/webGitOperations');
      await webGitInitialCommit(args, () => {
        if (ctx.signal.aborted) throw new Error('操作已取消');
      });
    }),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.status']['params'], ExtHostServiceMap['webGit.status']['result']>(
      'webGit.status',
      async (args) => {
        const { webGitStatus } = await import('src/services/webGitOperations');
        return webGitStatus(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webGit.changedPaths']['params'],
      ExtHostServiceMap['webGit.changedPaths']['result']
    >('webGit.changedPaths', async ({ handle }) => {
      const { webGitChangedPaths } = await import('src/services/webGitOperations');
      return webGitChangedPaths(handle);
    }),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.stage']['params'], ExtHostServiceMap['webGit.stage']['result']>(
      'webGit.stage',
      async (args) => {
        const { webGitStage } = await import('src/services/webGitOperations');
        return webGitStage(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.unstage']['params'], ExtHostServiceMap['webGit.unstage']['result']>(
      'webGit.unstage',
      async (args) => {
        const { webGitUnstage } = await import('src/services/webGitOperations');
        return webGitUnstage(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.discard']['params'], ExtHostServiceMap['webGit.discard']['result']>(
      'webGit.discard',
      async (args) => {
        const { webGitDiscard } = await import('src/services/webGitOperations');
        return webGitDiscard(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.diff']['params'], ExtHostServiceMap['webGit.diff']['result']>(
      'webGit.diff',
      async (args) => {
        const { webGitReadFileDiff } = await import('src/services/webGitOperations');
        return webGitReadFileDiff(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webGit.commitFiles']['params'],
      ExtHostServiceMap['webGit.commitFiles']['result']
    >('webGit.commitFiles', async (args) => {
      const { webGitCommitFiles } = await import('src/services/webGitOperations');
      return webGitCommitFiles(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webGit.commitFileDiff']['params'],
      ExtHostServiceMap['webGit.commitFileDiff']['result']
    >('webGit.commitFileDiff', async (args) => {
      const { webGitCommitFileDiff } = await import('src/services/webGitOperations');
      return webGitCommitFileDiff(args);
    }),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.checkout']['params'], ExtHostServiceMap['webGit.checkout']['result']>(
      'webGit.checkout',
      async (args) => {
        const { webGitCheckoutBranch } = await import('src/services/webGitOperations');
        return webGitCheckoutBranch(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.fetch']['params'], ExtHostServiceMap['webGit.fetch']['result']>(
      'webGit.fetch',
      async (args) => {
        const { webGitFetch } = await import('src/services/webGitOperations');
        return webGitFetch(args, companionHttp);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.commit']['params'], ExtHostServiceMap['webGit.commit']['result']>(
      'webGit.commit',
      async (args) => {
        const { webGitCommit } = await import('src/services/webGitOperations');
        return webGitCommit(args);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.pull']['params'], ExtHostServiceMap['webGit.pull']['result']>(
      'webGit.pull',
      async (args) => {
        const { webGitPull } = await import('src/services/webGitOperations');
        return webGitPull(args, companionHttp);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.push']['params'], ExtHostServiceMap['webGit.push']['result']>(
      'webGit.push',
      async (args) => {
        const { webGitPush } = await import('src/services/webGitOperations');
        return webGitPush(args, companionHttp);
      },
    ),
  );

  disposables.push(
    endpoint.register<ExtHostServiceMap['webGit.clone']['params'], ExtHostServiceMap['webGit.clone']['result']>(
      'webGit.clone',
      async (args) => {
        const { webGitClone } = await import('src/services/webGitOperations');
        return webGitClone(args, companionHttp);
      },
    ),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['writingCount.analyze']['params'],
      ExtHostServiceMap['writingCount.analyze']['result']
    >('writingCount.analyze', async ({ text, roleFileName }) => {
      const { analyzeText, extractRoleCountText, isRoleCountableFile } = await import('@anh/compat-core');
      const counted =
        roleFileName && isRoleCountableFile(roleFileName) ? (extractRoleCountText(text) ?? text) : text;
      return analyzeText(counted);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['writingCount.analyzeBytes']['params'],
      ExtHostServiceMap['writingCount.analyzeBytes']['result']
    >('writingCount.analyzeBytes', async ({ bytes, roleFileName }) => {
      const { analyzeText, decodeWritingFile, extractRoleCountText, isRoleCountableFile } = await import(
        '@anh/compat-core'
      );
      const text = decodeWritingFile(bytes, (data, encoding) => new TextDecoder(encoding).decode(data));
      const counted =
        roleFileName && isRoleCountableFile(roleFileName) ? (extractRoleCountText(text) ?? text) : text;
      const stats = analyzeText(counted);
      const digestBytes = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : bytes.slice().buffer;
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', digestBytes)),
        (byte) => byte.toString(16).padStart(2, '0'),
      ).join('');
      return { stats, hash };
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['writingCount.analyzeHandle']['params'],
      ExtHostServiceMap['writingCount.analyzeHandle']['result']
    >('writingCount.analyzeHandle', async ({ handle, roleFileName }) => {
      const file = await handle.getFile();
      const beforeMtime = file.lastModified ?? 0;
      const beforeSize = file.size ?? 0;
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const { analyzeText, decodeWritingFile, extractRoleCountText, isRoleCountableFile } = await import(
        '@anh/compat-core'
      );
      const text = decodeWritingFile(bytes, (data, encoding) => new TextDecoder(encoding).decode(data));
      const counted =
        roleFileName && isRoleCountableFile(roleFileName) ? (extractRoleCountText(text) ?? text) : text;
      const stats = analyzeText(counted);
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)),
        (byte) => byte.toString(16).padStart(2, '0'),
      ).join('');
      const after = await handle.getFile();
      if ((after.lastModified ?? 0) !== beforeMtime || (after.size ?? 0) !== beforeSize) {
        throw new Error('计数期间文件已修改，请刷新重算');
      }
      return { stats, hash, mtime: after.lastModified ?? 0, size: bytes.byteLength };
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['writingCount.hashHandle']['params'],
      ExtHostServiceMap['writingCount.hashHandle']['result']
    >('writingCount.hashHandle', async ({ handle }) => {
      const file = await handle.getFile();
      const buffer = await file.arrayBuffer();
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)),
        (byte) => byte.toString(16).padStart(2, '0'),
      ).join('');
      return { hash, mtimeMs: file.lastModified ?? 0, size: file.size ?? 0 };
    }),
  );

  let json5ServicePromise: Promise<PortableJson5Service> | null = null;
  let json5ServiceInstance: PortableJson5Service | null = null;
  let json5SchemaDownloadEnabled = false;

  function getJson5Service(): Promise<PortableJson5Service> {
    if (!json5ServicePromise) {
      json5ServicePromise = import('better-json5/portable').then(
        ({ createPortableJson5LanguageService }) => {
          const service = createPortableJson5LanguageService({
            schemaRequestService: async (uri: string) => {
              if (/^https?:\/\//i.test(uri)) {
                if (!json5SchemaDownloadEnabled) {
                  throw new Error(`Remote schema download is disabled for ${uri}`);
                }
                const response = await fetch(uri);
                if (!response.ok) {
                  throw new Error(`Unable to load schema from ${uri}: HTTP ${response.status}`);
                }
                return response.text();
              }
              return endpoint.call<
                MainThreadServiceMap['main.readSchema']['params'],
                MainThreadServiceMap['main.readSchema']['result']
              >('main.readSchema', { uri });
            },
          });
          json5ServiceInstance = service;
          return service;
        },
      );
    }
    return json5ServicePromise;
  }

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.configure']['params'],
      ExtHostServiceMap['json5.configure']['result']
    >('json5.configure', async (settings) => {
      if (typeof settings.schemaDownloadEnable === 'boolean') {
        json5SchemaDownloadEnabled = settings.schemaDownloadEnable;
      }
      const service = await getJson5Service();
      service.configure(settings);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.resetSchema']['params'],
      ExtHostServiceMap['json5.resetSchema']['result']
    >('json5.resetSchema', async ({ uri }) => {
      const service = await getJson5Service();
      return service.resetSchema(uri);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.validate']['params'],
      ExtHostServiceMap['json5.validate']['result']
    >('json5.validate', async (args) => {
      const service = await getJson5Service();
      return service.validate(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.complete']['params'],
      ExtHostServiceMap['json5.complete']['result']
    >('json5.complete', async (args) => {
      const service = await getJson5Service();
      return service.complete(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.hover']['params'],
      ExtHostServiceMap['json5.hover']['result']
    >('json5.hover', async (args) => {
      const service = await getJson5Service();
      return service.hover(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.format']['params'],
      ExtHostServiceMap['json5.format']['result']
    >('json5.format', async (args) => {
      const service = await getJson5Service();
      return service.format(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.sort']['params'],
      ExtHostServiceMap['json5.sort']['result']
    >('json5.sort', async (args) => {
      const service = await getJson5Service();
      return service.sort(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.symbols']['params'],
      ExtHostServiceMap['json5.symbols']['result']
    >('json5.symbols', async (args) => {
      const service = await getJson5Service();
      return service.findDocumentSymbols(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.folding']['params'],
      ExtHostServiceMap['json5.folding']['result']
    >('json5.folding', async (args) => {
      const service = await getJson5Service();
      return service.getFoldingRanges(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.colors']['params'],
      ExtHostServiceMap['json5.colors']['result']
    >('json5.colors', async (args) => {
      const service = await getJson5Service();
      return service.findDocumentColors(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.colorPresentations']['params'],
      ExtHostServiceMap['json5.colorPresentations']['result']
    >('json5.colorPresentations', async (args) => {
      const service = await getJson5Service();
      return service.getColorPresentations(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.selectionRanges']['params'],
      ExtHostServiceMap['json5.selectionRanges']['result']
    >('json5.selectionRanges', async (args) => {
      const service = await getJson5Service();
      return service.getSelectionRanges(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['json5.languageStatus']['params'],
      ExtHostServiceMap['json5.languageStatus']['result']
    >('json5.languageStatus', async (args) => {
      const service = await getJson5Service();
      return service.getLanguageStatus(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.readText']['params'],
      ExtHostServiceMap['webFs.readText']['result']
    >('webFs.readText', async ({ handle }) => {
      const { webFsReadText } = await import('src/services/webFsWorkerOps');
      return webFsReadText(handle);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.readBytes']['params'],
      ExtHostServiceMap['webFs.readBytes']['result']
    >('webFs.readBytes', async ({ handle }, ctx) => {
      const { webFsReadBytes } = await import('src/services/webFsWorkerOps');
      const bytes = await webFsReadBytes(handle);
      ctx.transfer([bytes.buffer]);
      return bytes;
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.writeText']['params'],
      ExtHostServiceMap['webFs.writeText']['result']
    >('webFs.writeText', async ({ dirHandle, name, content }) => {
      const { webFsWriteText } = await import('src/services/webFsWorkerOps');
      return webFsWriteText(dirHandle, name, content);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.writeFileHandle']['params'],
      ExtHostServiceMap['webFs.writeFileHandle']['result']
    >('webFs.writeFileHandle', async ({ handle, content }) => {
      const { webFsWriteFileHandle } = await import('src/services/webFsWorkerOps');
      await webFsWriteFileHandle(handle, content);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.writeBinary']['params'],
      ExtHostServiceMap['webFs.writeBinary']['result']
    >('webFs.writeBinary', async ({ dirHandle, name, content }) => {
      const { webFsWriteBinary } = await import('src/services/webFsWorkerOps');
      return webFsWriteBinary(dirHandle, name, content);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.copy']['params'],
      ExtHostServiceMap['webFs.copy']['result']
    >('webFs.copy', async (args) => {
      const { webFsCopy } = await import('src/services/webFsWorkerOps');
      return webFsCopy(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.buildTree']['params'],
      ExtHostServiceMap['webFs.buildTree']['result']
    >('webFs.buildTree', async ({ dirHandle, basePath }) => {
      const { webFsBuildTree } = await import('src/services/webFsWorkerOps');
      return webFsBuildTree(dirHandle, basePath);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['webFs.watchSnapshot']['params'],
      ExtHostServiceMap['webFs.watchSnapshot']['result']
    >('webFs.watchSnapshot', async (args) => {
      const { webFsWatchSnapshot } = await import('src/services/webFsWorkerOps');
      return webFsWatchSnapshot(args);
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['csv.parse']['params'],
      ExtHostServiceMap['csv.parse']['result']
    >('csv.parse', async ({ content, delimiter, fileName, hasHeader }) => {
      const { parseCsvDocument } = await import('src/services/csvDocument');
      return parseCsvDocument(content, {
        ...(delimiter !== undefined ? { delimiter } : {}),
        ...(fileName !== undefined ? { fileName } : {}),
        ...(hasHeader !== undefined ? { hasHeader } : {}),
      });
    }),
  );

  disposables.push(
    endpoint.register<
      ExtHostServiceMap['csv.serialize']['params'],
      ExtHostServiceMap['csv.serialize']['result']
    >('csv.serialize', async (doc) => {
      const { serializeCsvDocument } = await import('src/services/csvDocument');
      return serializeCsvDocument(doc);
    }),
  );

  return {
    mirror,
    dispose() {
      json5ServiceInstance?.dispose();
      json5ServiceInstance = null;
      json5ServicePromise = null;
      for (const dispose of disposables.splice(0).reverse()) dispose();
    },
  };
}
