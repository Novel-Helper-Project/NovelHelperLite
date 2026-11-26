/** Original Code writing preview with platform assets, fonts and role search supplied by ANH. */
import type * as vscode from 'vscode';
import { previewDocumentRedirect } from '../../../andrea-novel-helper/src/context/previewRedirect';
import { registerPreviewPane } from '@anh/compat-core/preview-controller';
import { resolveRoleUsageRanges } from '../../../andrea-novel-helper/src/utils/portableRoleUsage';
import { createAnhRoleDecorationsHost } from './roleDecorations';
import { useWorkspaceStore } from 'src/stores/workspace';
import { Uri, Disposable, CancellationTokenSource, workspace } from 'src/services/codeApi';
import { registerCodeWebviewResources } from 'src/services/codeWebviews';
import template from '../../../andrea-novel-helper/media/preview.html?raw';
import script from '../../../andrea-novel-helper/media/preview.js?raw';
import { buildPatchouliHtml } from './patchouliHtml';
import { readAnhGuideAsset } from './guideAssets';
import type { AnhScriptController } from './scriptController';

export function registerAnhPreview(context: vscode.ExtensionContext, scripts: AnhScriptController) {
  const store = useWorkspaceStore(), root = store.state.rootEntry, id = store.state.workspaceId;
  let disposed = false;
  const valid = () => !disposed && store.state.rootEntry === root && store.state.workspaceId === id;
  const roles = createAnhRoleDecorationsHost(() => root, valid), token = new CancellationTokenSource();
  let currentRoles: Awaited<ReturnType<typeof roles.snapshot>>['roles'] = [];
  context.subscriptions.push(
    new Disposable(() => { disposed = true; token.cancel(); token.dispose(); roles.dispose(); }),
    registerCodeWebviewResources(context.extensionUri.scheme, uri => {
      if (!valid() || uri.authority !== context.extensionUri.authority) throw new Error('Extension resource is unavailable');
      const source = uri.path === '/media/preview.js' ? script : uri.path === '/media/preview.html' ? template : undefined;
      if (/^\/packages\/webview\/dist\/spa\/circle-packing\.(?:js|css)$/.test(uri.path)) {
        return import('./circlePackingAssets').then(({ circlePackingAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return circlePackingAsset(uri.path)!;
        });
      }
      if (/^\/packages\/webview\/dist\/spa\/role-relationship-graph\.(?:js|css)$/.test(uri.path)) {
        return import('./relationshipGraphAssets').then(({ relationshipGraphAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return relationshipGraphAsset(uri.path)!;
        });
      }
      if (uri.path === '/node_modules/chart.js/dist/chart.umd.js' || uri.path === '/node_modules/chartjs-adapter-date-fns/dist/chartjs-adapter-date-fns.bundle.js') {
        return import('./timeStatsAssets').then(({ timeStatsAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return timeStatsAsset(uri.path)!;
        });
      }
      if (/^\/packages\/webview\/dist\/spa\/writing-dashboard\.(?:js|css)$/.test(uri.path)) {
        return import('./writingDashboardAssets').then(({ writingDashboardAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return writingDashboardAsset(uri.path)!;
        });
      }
      if (/^\/packages\/webview\/dist\/spa\/settings-pages\.(?:js|css)$/.test(uri.path)) {
        return import('./settingsPagesAssets').then(({ settingsPagesAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return settingsPagesAsset(uri.path)!;
        });
      }
      if (/^\/packages\/webview\/dist\/spa\/editor-settings-enhanced\.(?:js|css)$/.test(uri.path)) {
        return import('./editorSettingsAssets').then(({ editorSettingsAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return editorSettingsAsset(uri.path)!;
        });
      }
      if (/^\/packages\/webview\/dist\/spa\/global-role-panel\.(?:js|css)$/.test(uri.path)) {
        return import('./globalRoleAssets').then(({ globalRoleAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return globalRoleAsset(uri.path)!;
        });
      }
      if (/^\/packages\/webview\/dist\/spa\/preview\.(?:js|css)$/.test(uri.path)) {
        return import('./patchouliAssets').then(({ patchouliAsset }) => {
          if (!valid()) throw new Error('Extension resource is unavailable');
          return patchouliAsset(uri.path)!;
        });
      }
      if (source === undefined) return readAnhGuideAsset(uri.path).then(asset => {
        if (!valid() || !asset) throw new Error('Unknown extension asset or retired workspace');
        return asset;
      });
      return Promise.resolve({ bytes: new TextEncoder().encode(source), mime: uri.path.endsWith('.js') ? 'text/javascript' : 'text/html' });
    }, context.extensionUri.authority),
  );
  const manager = registerPreviewPane(context, {
    bindPreviewSource: source => previewDocumentRedirect.bind(source),
    path: {
      basename: value => value.replace(/\\/g, '/').split('/').at(-1) ?? '',
      dirname: value => Uri.joinPath(Uri.file(value), '..').fsPath,
      isAbsolute: value => /^(?:[A-Za-z]:[\\/]|[\\/])/.test(value),
      resolve: (...values) => Uri.joinPath(Uri.file(values[0] ?? '/'), ...values.slice(1)).fsPath,
    },
    readPreviewTemplate: () => template,
    getFonts: () => Promise.resolve([...new Set([workspace.getConfiguration('editor').get<string>('fontFamily', ''),
      ...Array.from(document.fonts ?? []).map(font => font.family)].filter(Boolean))]),
    setPanelIcon: () => {},
    buildHtml: buildPatchouliHtml,
    async collectRoleUsageRanges(document) {
      const version = document.version, text = document.getText(), snapshot = await roles.snapshot(document);
      if (!valid() || !snapshot.isCurrent() || document.isClosed || version !== document.version)
        return resolveRoleUsageRanges(document, [], text);
      if (currentRoles !== snapshot.roles) { currentRoles = snapshot.roles; manager.broadcastRoleColors(); }
      const result = await roles.collect(document, text, snapshot, token.token);
      return valid() && snapshot.isCurrent() && document.version === version ? result : resolveRoleUsageRanges(document, [], text);
    },
    emitExportHook: (name, payload) => scripts.emit(name, payload),
    renderPlainTextWithProcessor: (document, text, processor) => scripts.renderPlainTextWithProcessor(document, text, processor),
  });
  manager.setRoleColorGetter(async document => {
    const snapshot = await roles.snapshot(document);
    if (!valid() || !snapshot.isCurrent()) return [];
    currentRoles = snapshot.roles;
    return currentRoles;
  });
  context.subscriptions.push(roles.onDidChangeSources(() => manager.broadcastRoleColors()));
  return manager;
}
