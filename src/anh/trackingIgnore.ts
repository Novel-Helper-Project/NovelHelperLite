import {
  isFileIgnoredWithPath,
  safeWorkspaceRelativePath,
  type IgnorePath,
} from '@anh/compat-core';
import ignore from 'ignore';
import type { FsEntry } from 'src/services/filesystem';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { readProjectText } from 'src/services/projectCompatibility';
import {
  addIgnoreContent,
  isIgnoredRelative,
} from '../../../andrea-novel-helper/src/utils/Parser/portableIgnore';

// Only canonical, validated workspace-relative names enter this adapter. No physical
// Android/Windows paths, URI escaping or host-specific separators affect policy.
const absolute = (value: string) => '/' + value.replace(/^\/+|\/+$/g, '');
const basename = (value: string) => value.replace(/\/+$/g, '').split('/').at(-1) ?? '';
const virtualPath: IgnorePath = {
  sep: '/',
  basename,
  resolve: absolute,
  join: (...parts) => absolute(parts.join('/').replace(/\/+/g, '/')),
  relative: (from, to) => absolute(to).slice(absolute(from).replace(/\/$/, '').length + 1),
  extname(value) {
    const name = basename(value),
      dot = name.lastIndexOf('.');
    return dot <= 0 || name === '..' ? '' : name.slice(dot);
  },
};

/** One immutable policy per operation, using Code FileTracker's actual defaults. */
export async function createTrackingPolicy(
  root: FsEntry,
): Promise<(relativePath: string) => boolean> {
  await codeConfiguration.load(root);
  const [git, ft] = await Promise.all([
    readProjectText(root, '.gitignore'),
    readProjectText(root, '.ftignore'),
  ]);
  const gitMatcher = ignore(),
    ftMatcher = ignore();
  addIgnoreContent(gitMatcher, '.gitignore', git ?? '');
  addIgnoreContent(ftMatcher, '.ftignore', ft ?? '');
  const gitIgnored = (path: string) => isIgnoredRelative(gitMatcher, path.slice(1));
  const ftIgnored = (path: string) => isIgnoredRelative(ftMatcher, path.slice(1));
  const config = codeConfiguration.getConfiguration('AndreaNovelHelper.fileTracker', { root });
  const references = codeConfiguration
    .getConfiguration('AndreaNovelHelper', { root })
    .get<string[]>('wordCount.referenceVisibleExtensions', [])
    .map((value) => (value || '').toLowerCase());
  const configOptions = {
    workspaceRoot: '/',
    respectWcignore: false,
    respectGitignore: config.get<boolean>('respectGitignore', true),
    respectFileTrackingIgnore: true,
    ignoreReferenceFiles: true,
    referenceExtensions: references,
    ignoreParser: {
      shouldIgnore: gitIgnored,
      shouldIgnoreByGit: gitIgnored,
      shouldIgnoreByWordCount: () => false,
      shouldIgnoreByFileTracking: ftIgnored,
    },
  };
  return (relativePath) =>
    !isFileIgnoredWithPath(
      '/' + safeWorkspaceRelativePath(relativePath),
      configOptions,
      virtualPath,
    );
}

export async function shouldTrackNewDirectory(
  root: FsEntry,
  relativePath: string,
): Promise<boolean> {
  return (await createTrackingPolicy(root))(relativePath);
}

/** Writing-tree policy deliberately uses .wcignore, independently of FileTracker's .ftignore. */
export async function createWordCountIgnorePolicy(root: FsEntry, supportedExtensions: string[]) {
  const [git, wc] = await Promise.all([
    readProjectText(root, '.gitignore'),
    readProjectText(root, '.wcignore'),
  ]);
  const gitMatcher = ignore(),
    wcMatcher = ignore();
  addIgnoreContent(gitMatcher, '.gitignore', git ?? '');
  addIgnoreContent(wcMatcher, '.wcignore', wc ?? '');
  const gitIgnored = (path: string) => isIgnoredRelative(gitMatcher, path.slice(1));
  const wcIgnored = (path: string) => isIgnoredRelative(wcMatcher, path.slice(1));
  const config = codeConfiguration.getConfiguration('AndreaNovelHelper', { root });
  const references = config
    .get<string[]>('wordCount.referenceVisibleExtensions', [])
    .map((value) => value.toLowerCase());
  const options = {
    workspaceRoot: '/',
    allowedLanguages: [...supportedExtensions, ...references],
    respectWcignore: config.get<boolean>('wordCount.respectWcignore', true),
    respectGitignore: config.get<boolean>('wordCount.respectGitignore', true),
    ignoreParser: {
      shouldIgnore: (path: string) => gitIgnored(path) || wcIgnored(path),
      shouldIgnoreByGit: gitIgnored,
      shouldIgnoreByWordCount: wcIgnored,
      shouldIgnoreByFileTracking: () => false,
    },
  };
  return (relative: string) => {
    const path = safeWorkspaceRelativePath(relative),
      name = basename(path);
    if (name === '.gitignore' || name === '.wcignore') return false;
    return isFileIgnoredWithPath('/' + path, options, virtualPath);
  };
}
