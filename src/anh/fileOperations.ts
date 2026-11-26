/** ANH owns identity policy; Lite Editor owns physical file operations. */
import { createTrackedMetadata, deleteTrackedPaths, renameTrackedPaths, findTrackingKey, selectTrackedPaths, appendWordCountPasteOrder, WORD_COUNT_PASTE_METADATA } from '@anh/compat-core';
import { registerWorkspaceFileParticipant, type WorkspaceFileOperation } from 'src/services/workspaceFileOperations';
import { updateTrackingWithOrder, orderAbsolute } from './wordCountOrderDocument';
import { resolveProjectEntry } from 'src/services/projectCompatibility';
import Fs, { type FsEntry } from 'src/services/filesystem';
import { createTrackingPolicy } from './trackingIgnore';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { adoptWorkspaceTrackingPaths } from 'src/services/trackingWorkspacePaths';
import { assignWordCountCreateOrder, readWordCountCreatePosition, WORD_COUNT_CREATE_METADATA, orderPathKey } from '@anh/compat-core';

const overlaps = (a: string, b: string) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
function checkDatabasePaths(operation: WorkspaceFileOperation) {
  for (const path of [operation.source, operation.target].filter((path): path is string => !!path)) {
    if (['novel-helper/.anh-fsdb', 'novel-helper/file-tracking.json', 'novel-helper/wordcount-order.json', '.vscode/settings.json'].some(internal => overlaps(path.toLowerCase(), internal)))
      throw new Error('此操作涉及 ANH 数据库或数据库设置，请使用数据库迁移功能');
  }
}
export function registerAnhFileOperations(assertOrderWritable: (root: FsEntry) => void = () => {}) {
  return registerWorkspaceFileParticipant(async (operation, perform, token, validate, assertCurrent) => {
    checkDatabasePaths(operation);
    const { root, source, target, kind } = operation;
    const assertOwned = () => { assertCurrent(); assertOrderWritable(root); };
    assertOwned();
    await updateTrackingWithOrder(root, async (snapshot, order, kinds) => {
      let createdOrder: (() => void) | undefined;
      if (kind === 'create' && operation.metadata && WORD_COUNT_CREATE_METADATA in operation.metadata) {
        const position = readWordCountCreatePosition(operation.metadata[WORD_COUNT_CREATE_METADATA]);
        const parent = source.includes('/') ? source.slice(0, source.lastIndexOf('/')) : '';
        const directory = parent ? await resolveProjectEntry(root, parent) : root;
        if (!directory) throw new Error('新建目标目录不存在');
        const siblings = (await Fs.list(directory)).map(child => ({ path: orderAbsolute(root, parent ? parent + '/' + child.name : child.name), directory: child.kind === 'directory' }));
        for (const child of siblings) kinds.set(orderPathKey(child.path), child.directory ? 'directory' : 'file');
        const target = orderAbsolute(root, source);
        kinds.set(orderPathKey(target), operation.directory ? 'directory' : 'file');
        const config = codeConfiguration.getConfiguration('AndreaNovelHelper.wordCount.order', { root });
        const step = config.get<number>('step', 10), autoResequence = config.get<boolean>('autoResequence', true);
        // Validate placement/options before physical creation; assign after new identity creation.
        if (position && !siblings.some(child => orderPathKey(child.path) === orderPathKey(position.anchor))) throw new Error('相邻新建的参照项已改变，请刷新后重试');
        if (order.isManual(orderAbsolute(root, parent))) order.setOptions({ step });
        createdOrder = () => assignWordCountCreateOrder(order, orderAbsolute(root, parent), target, siblings, step, position, autoResequence);
      }
      let append: (() => void) | undefined;
      if (target && (kind === 'copy' || kind === 'rename') && operation.metadata?.[WORD_COUNT_PASTE_METADATA] === true) {
        const parent = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : '';
        const directory = parent ? await resolveProjectEntry(root, parent) : root;
        if (!directory) throw new Error('粘贴目标目录不存在');
        const siblings = (await Fs.list(directory)).map(child => orderAbsolute(root, parent ? parent + '/' + child.name : child.name));
        const step = codeConfiguration.getConfiguration('AndreaNovelHelper.wordCount.order', { root }).get<number>('step', 10);
        if (order.isManual(orderAbsolute(root, parent))) order.setOptions({ step });
        append = () => appendWordCountPasteOrder(order, orderAbsolute(root, parent), orderAbsolute(root, kind === 'rename' ? source : target), siblings, step);
        if (kind === 'rename') append();
      }
      // Remove overwritten identities before they disappear from the captured snapshot.
      if (kind === 'delete' || (kind === 'create' && operation.overwrite)) order.removePath(orderAbsolute(root, source));
      if (target && operation.overwrite && (source.toLowerCase() !== target.toLowerCase() || await resolveProjectEntry(root, target))) order.removePath(orderAbsolute(root, target));
      if (kind === 'rename') order.renamePath(orderAbsolute(root, source), orderAbsolute(root, target!));
      const wasTracked = !!findTrackingKey(snapshot.pathMappings, source);
      // A legacy folded mapping must never steal the identity of a coexisting case-sensitive file.
      for (const key of selectTrackedPaths(snapshot.pathMappings, source)) {
        const actual = source + key.slice(source.length);
        if (key !== actual && await resolveProjectEntry(root, key)) throw new Error(`工作区同时存在大小写不同的路径：${source} / ${key}`);
      }
      if (kind === 'delete') deleteTrackedPaths(snapshot, source);
      else if (kind === 'create') {
        const prior = findTrackingKey(snapshot.pathMappings, source);
        if (prior && !operation.overwrite) throw new Error(`目标路径已有文件身份：${source}`);
        if (operation.overwrite) deleteTrackedPaths(snapshot, source);
      }
      else if (kind === 'rename') {
        if (operation.overwrite && (source.toLowerCase() !== target!.toLowerCase() || await resolveProjectEntry(root, target!))) deleteTrackedPaths(snapshot, target!);
        const actualPaths: string[] = [];
        const collect = async (entry: FsEntry, path: string) => {
          if (actualPaths.length >= 20000) throw new Error('文件操作超过目录限制');
          actualPaths.push(path);
          if (entry.kind === 'directory') for (const child of await Fs.list(entry)) await collect(child, path + '/' + child.name);
        };
        const original = await resolveProjectEntry(root, source);
        if (!original) throw new Error('源文件不存在');
        await collect(original, source);
        renameTrackedPaths(snapshot, source, target!, Date.now(), actualPaths);
      } else {
        const prior = selectTrackedPaths(snapshot.pathMappings, target!);
        if (prior.length && !operation.overwrite) throw new Error(`目标路径已有文件身份：${target}`);
        if (operation.overwrite) deleteTrackedPaths(snapshot, target!);
      }
      await perform();
      if (kind === 'create') {
        if (wasTracked || (await createTrackingPolicy(root))(source)) {
          const entry = await resolveProjectEntry(root, source);
          if (!entry) throw new Error('创建后的文件不存在');
          const directory = entry.kind === 'directory', bytes = directory ? new ArrayBuffer(0) : await (await Fs.getBlob(entry)).arrayBuffer();
          const stat = await Fs.stat(entry), uuid = crypto.randomUUID();
          const hash = directory ? '' : Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
          snapshot.files[uuid] = { ...createTrackedMetadata({ uuid, filePath: source, size: directory ? stat.size ?? 0 : bytes.byteLength, mtime: stat.modified ?? Date.now(), hash, ...(directory ? { isDirectory: true } : {}) }) };
          snapshot.pathMappings[source] = uuid;
        }
        createdOrder?.();
        await validate(); return;
      }
      if (kind !== 'copy') { await validate(); return; }
      const copied = await resolveProjectEntry(root, target!);
      if (!copied) throw new Error('复制后的文件不存在');
      const track = await createTrackingPolicy(root);
      const visit = async (entry: FsEntry, suffix: string) => {
        const path = target! + suffix, origin = source + suffix;
        const key = findTrackingKey(snapshot.pathMappings, origin), original = key ? snapshot.files[snapshot.pathMappings[key]!] : undefined;
        if (key && !original) throw new Error(`文件元数据缺失：${key}`);
        // Explicitly tracked resources keep their supported types; newly discovered
        // files and directories use Code's policy against the destination path.
        if (original || track(path)) {
          if (findTrackingKey(snapshot.pathMappings, path)) throw new Error(`目标路径已有文件身份：${path}`);
          const bytes = entry.kind === 'file' ? await (await Fs.getBlob(entry)).arrayBuffer() : new ArrayBuffer(0);
          const hash = entry.kind === 'file' ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('') : '';
          const stat = await Fs.stat(entry), uuid = crypto.randomUUID();
          snapshot.files[uuid] = { ...createTrackedMetadata({ uuid, filePath: path, size: bytes.byteLength, mtime: stat.modified ?? Date.now(), hash,
            isDirectory: entry.kind === 'directory', ...(original?.maxHeading ? { maxHeading: original.maxHeading, headingLevel: original.headingLevel } : {}) }) };
          snapshot.pathMappings[path] = uuid;
        }
        if (entry.kind === 'directory') for (const child of await Fs.list(entry)) await visit(child, suffix + '/' + child.name);
      };
      await visit(copied, '');
      append?.();
      await validate();
    }, token, assertOwned, validate, snapshot => adoptWorkspaceTrackingPaths(root, snapshot, target ? [source, target] : [source], assertOwned));
  });
}
