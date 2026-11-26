import JSON5 from 'json5';
import { parseTagRoleBindings } from '../../../andrea-novel-helper/src/compat-core/tagRoleBindings';
import { minimatch } from 'minimatch';
import {
  safeResourcePath, resolveResourceManifest, includeKindToType, PROJECT_RESOURCE_EXTENSIONS,
  RESOURCE_GLOB_IGNORES, detectRoleResource, mergeResourceKeywords, resourceTypeFromName,
  detectExternalResourceMarker, DEFAULT_EXTERNAL_FOLDER_IGNORED_DIRECTORIES, DEFAULT_EXTERNAL_FOLDER_MARKER_KEYWORDS,
  isRelationshipFile, parseProjectMarkdownKeywords,
  type ExternalRoleFolderScanReport, type ProjectResourceInclude, type RolePriorityConfig,
} from '@anh/compat-core';
import Fs, { type FsEntry } from './filesystem';
import { DEFAULT_LIBRARY_TARGETS, parseProjectJson5, createEmptyProjectJson5Config, readProjectText } from './projectCompatibility';

type InventoryItem = { path: string; entry: FsEntry };
const internalSkips = new Set(['.git', '.anh-fsdb', 'outline', 'typo', 'comments']);
const externalSkips = new Set(DEFAULT_EXTERNAL_FOLDER_IGNORED_DIRECTORIES);
const glob = (path: string, pattern: string) => minimatch(path, pattern, { dot: false, platform: 'linux', nonegate: true });
const isGlob = (path: string) => /[*?[\]{}()!]/u.test(path);
const directoryOf = (path: string) => path.split('/').slice(0, -1).join('/');

const externalCandidateExt = /\.(?:ojson5|rjson5|ojson|rjson|tjson5|json5|md|txt|csv)$/iu;
function dedupeKeywords(values: readonly string[]): string[] {
  const seen = new Set<string>(), result: string[] = [];
  for (const raw of values) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export async function readRoleResources(root: FsEntry) {
  const startedAt = Date.now();
  const [configText, metadata, settingsText, tagsText] = await Promise.all([
    readProjectText(root, 'project-config.json5'), readProjectText(root, 'anhproject.md'),
    readProjectText(root, '.vscode/settings.json'), readProjectText(root, 'novel-helper/.anh-fsdb/tag-role-bindings.json'),
  ]);
  const config = configText ? parseProjectJson5(configText) : createEmptyProjectJson5Config();
  const settings = settingsText ? JSON5.parse<Record<string, unknown>>(settingsText) : {};
  const configuredList = (name: string) => {
    const value = settings[`AndreaNovelHelper.${name}`];
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  };
  const keywords = mergeResourceKeywords(metadata ? parseProjectMarkdownKeywords(metadata) : undefined, config, {
    characterFileKeywords: configuredList('customCharacterFileKeywords'),
    sensitiveWordsFileKeywords: configuredList('customSensitiveWordsFileKeywords'),
    vocabularyFileKeywords: configuredList('customVocabularyFileKeywords'),
    regexFileKeywords: configuredList('customRegexFileKeywords'),
  });
  const issues: Array<{ path: string; message: string }> = [];
  const inventory = new Map<string, InventoryItem>();
  const directories = new Set<string>();
  const customSkips = configuredList('externalFolder.ignoredDirectories');
  const ignoredDirs = customSkips.length ? new Set(customSkips) : externalSkips;
  const includes = config.includes;
  const requestedPaths = [...includes.map(item => item.path), ...Object.keys(DEFAULT_LIBRARY_TARGETS).map(key =>
    config[key as keyof typeof DEFAULT_LIBRARY_TARGETS] || settings[`AndreaNovelHelper.${key}`])].filter((item): item is string => typeof item === 'string');
  const explicitlyNeeded = (dir: string) => requestedPaths.some(value => {
    const path = safeResourcePath(value);
    if (!path) return false;
    const prefix = path.split(/[*?[\]{}()!]/u)[0] || '';
    return path === dir || path.startsWith(`${dir}/`) || (isGlob(path) && (dir.startsWith(prefix) || prefix.startsWith(`${dir}/`)));
  });
  const walk = async (dir: FsEntry, base: string): Promise<void> => {
    let entries: FsEntry[];
    try { entries = await Fs.list(dir); }
    catch (cause) { issues.push({ path: base, message: String(cause) }); return; }
    for (const entry of entries) {
      if (entry.symbolicLink) continue;
      const path = base ? `${base}/${entry.name}` : entry.name;
      if (entry.kind === 'directory') {
        directories.add(path);
        const skipped = internalSkips.has(entry.name) ||
          (base.split('/')[0] !== 'novel-helper' && (ignoredDirs.has(entry.name) || entry.name.startsWith('.')));
        if (entry.name === '.git' || (skipped && !explicitlyNeeded(path))) continue;
        await walk(entry, path);
      } else inventory.set(path, { path, entry });
    }
  };
  await walk(root, '');
  const textCache = new Map<string, string>();
  const read = async (item: InventoryItem): Promise<string> => {
    const cached = textCache.get(item.path);
    if (cached !== undefined) return cached;
    const text = await Fs.readText(item.entry);
    textCache.set(item.path, text);
    return text;
  };
  const expand = (include: ProjectResourceInclude): string[] => {
    const relative = safeResourcePath(include.path);
    if (!relative) return [];
    if (!isGlob(relative) && inventory.has(relative)) return [relative];
    let pattern = relative;
    if (!isGlob(relative)) {
      if (!directories.has(relative)) return [];
      pattern = `${relative}/${include.recursive === false ? '*' : '**/*'}`;
    }
    return [...inventory.keys()].filter(path => PROJECT_RESOURCE_EXTENSIONS.some(ext => path.toLowerCase().endsWith(ext)) &&
      glob(path, pattern) && !RESOURCE_GLOB_IGNORES.some(ignore => glob(path, ignore)));
  };
  const manifest = resolveResourceManifest({ includes, excludes: config.excludes }, {
    expand, directory: path => !isGlob(path) && directories.has(path) ? path : undefined, key: path => path,
  });
  const selected = new Map<string, { type: string; packagePath: string }>();
  const choose = (path: string, type?: string) => {
    const item = inventory.get(path);
    if (!item || item.entry.name.toLowerCase() === '__init__.ojson5' || selected.has(path)) return;
    selected.set(path, { type: type || resourceTypeFromName(item.entry.name, keywords),
      packagePath: directoryOf(path).replace(/^novel-helper\/?/u, '') });
  };
  for (const item of manifest.files) choose(item.filePath, includeKindToType(item.kind));
  const targetKinds = { rolesFile: '角色', sensitiveWordsFile: '敏感词', vocabularyFile: '词汇', regexPatternsFile: '正则表达式' };
  for (const key of Object.keys(DEFAULT_LIBRARY_TARGETS) as Array<keyof typeof DEFAULT_LIBRARY_TARGETS>) {
    const setting = settings[`AndreaNovelHelper.${key}`];
    const target = config[key] || (typeof setting === 'string' ? setting : DEFAULT_LIBRARY_TARGETS[key]);
    const safe = safeResourcePath(target);
    if (safe) choose(safe, targetKinds[key]);
    else issues.push({ path: target, message: '资源目标必须位于当前工作区内' });
  }
  const candidate = async (item: InventoryItem): Promise<boolean> => {
    if (detectRoleResource(item.entry.name, keywords)) return true;
    if (item.path.startsWith('novel-helper/') && /\.csv$/iu.test(item.entry.name)) return true;
    if (!/\.(md|csv)$/iu.test(item.entry.name)) return false;
    const stat = await Fs.stat(item.entry);
    const maxSize = item.entry.name.toLowerCase().endsWith('.csv') ? 512 * 1024 : 256 * 1024;
    if ((stat.size ?? 0) > maxSize) return false;
    const text = await read(item);
    const bytes = new TextEncoder().encode(text);
    return detectRoleResource(item.entry.name, keywords, {
      withinNovelHelper: item.path.startsWith('novel-helper/'),
      readHead: (limit, max) => bytes.length <= max ? new TextDecoder().decode(bytes.slice(0, limit)) : undefined,
    });
  };
  const mode = config.resourceDiscovery;
  const customMarkers = dedupeKeywords(configuredList('externalFolder.markerKeywords'));
  const markerKeywords = customMarkers.length ? customMarkers : [...DEFAULT_EXTERNAL_FOLDER_MARKER_KEYWORDS];
  const externalFolders = new Set<string>();
  const sampleMatchedFiles: string[] = [];
  let totalCandidateFiles = 0, matchedLegacyInitFiles = 0, matchedMarkerFiles = 0;
  const anhIgnored = new Set([...inventory.keys()].filter(path => path.endsWith('/.anh-ignore')).map(directoryOf));
  if (mode === 'explicit') {
    for (const item of manifest.directories) externalFolders.add(item.directoryPath);
    for (const item of manifest.files) if (sampleMatchedFiles.length < 120) sampleMatchedFiles.push(item.filePath);
    totalCandidateFiles = manifest.files.length;
    matchedMarkerFiles = manifest.files.length + manifest.directories.length;
  } else {
    for (const item of inventory.values()) {
      const segments = item.path.split('/');
      if (item.path.startsWith('novel-helper/') || segments.some(part => part.startsWith('.')) ||
        segments.slice(0, -1).some(part => ignoredDirs.has(part))) continue;
      if (externalCandidateExt.test(item.entry.name)) totalCandidateFiles++;
      if (!item.path.includes('/')) continue;
      const dir = directoryOf(item.path);
      if (anhIgnored.has(dir)) continue;
      if (item.entry.name.toLowerCase() === '__init__.ojson5') {
        matchedLegacyInitFiles++;
        externalFolders.add(dir);
        sampleMatchedFiles.push(item.path);
        continue;
      }
      if (mode === 'all') {
        try {
          if (detectExternalResourceMarker(item.entry.name, markerKeywords,
            settings['AndreaNovelHelper.externalFolder.enableMdLibraryNameMarkers'] !== false) || await candidate(item)) {
            matchedMarkerFiles++;
            externalFolders.add(dir);
            sampleMatchedFiles.push(item.path);
          }
        } catch (cause) { issues.push({ path: item.path, message: String(cause) }); }
      }
    }
    for (const item of manifest.directories) externalFolders.add(item.directoryPath);
  }
  const sortedExternalFolders = [...externalFolders].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const externalScanReport: ExternalRoleFolderScanReport = {
    generatedAt: new Date().toISOString(),
    workspaceRoots: [root.path || root.name],
    ignoredDirectories: [...ignoredDirs],
    markerKeywords: [...markerKeywords],
    legacyInitEnabled: mode !== 'explicit',
    totalCandidateFiles,
    matchedLegacyInitFiles,
    matchedMarkerFiles,
    externalFolderCount: sortedExternalFolders.length,
    externalFolders: sortedExternalFolders,
    sampleMatchedFiles,
    durationMs: Math.max(0, Date.now() - startedAt),
  };
  const explicitDirs = new Set(manifest.directories.map(item => item.directoryPath));
  for (const item of inventory.values()) {
    if (selected.has(item.path)) continue;
    if (item.path.split('/').slice(0, -1).some(part => internalSkips.has(part))) continue;
    const withinScanned = item.path.startsWith('novel-helper/') || [...externalFolders].some(dir => mode !== 'explicit' &&
      !(mode === 'marker' && explicitDirs.has(dir)) && item.path.startsWith(`${dir}/`));
    if (!withinScanned) continue;
    try { if (await candidate(item)) choose(item.path); }
    catch (cause) { issues.push({ path: item.path, message: String(cause) }); }
  }
  const files: Array<InventoryItem & { content: string; type: string; packagePath: string }> = [];
  for (const [path, data] of selected) {
    const item = inventory.get(path)!;
    try { files.push({ ...item, ...data, content: await read(item) }); }
    catch (cause) { issues.push({ path, message: String(cause) }); }
  }
  // Code's relationship loader scans novel-helper independently of the role manifest.
  // Explicitly included external tables are also available, using the same inventory.
  const relationshipFiles: Array<InventoryItem & { content: string }> = [];
  for (const item of inventory.values()) {
    if (!isRelationshipFile(item.entry.name) ||
      (!item.path.startsWith('novel-helper/') && !selected.has(item.path))) continue;
    try { relationshipFiles.push({ ...item, content: await read(item) }); }
    catch (cause) { issues.push({ path: item.path, message: String(cause) }); }
  }
  const tags = new Map<string, string[]>();
  if (tagsText) {
    try {
      const data = parseTagRoleBindings(tagsText);
      for (const binding of Object.values(data.bindings || {})) {
        if (!binding || typeof binding.tag !== 'string' || typeof binding.roleUuid !== 'string') continue;
        tags.set(binding.roleUuid, [...(tags.get(binding.roleUuid) || []), binding.tag]);
      }
    } catch (cause) { issues.push({ path: 'novel-helper/.anh-fsdb/tag-role-bindings.json', message: String(cause) }); }
  }
  const priority = settings['AndreaNovelHelper.rolePriority'] as Partial<RolePriorityConfig> | undefined;
  return { files, relationshipFiles, issues, tags, priority, settings, externalFolders: sortedExternalFolders, externalScanReport, prefixes: config.extendedLookupKeyPrefixes,
    defaultColor: typeof settings['AndreaNovelHelper.defaultColor'] === 'string' ? settings['AndreaNovelHelper.defaultColor'] : undefined };
}
