import { shallowRef } from 'vue';
import {
  Disposable,
  evaluateContextExpression,
  type EditorContributions,
  type ContributedCommand,
  type ContributionIcon,
  type ContributionLabel,
} from '@anh/compat-core';
import type { OpenFile } from 'src/stores/workspace';
import { codeContextKeys } from './codeContext';
import { codeConfiguration } from './codeConfiguration';
import { setCodeWebviewViewTitleResolver } from './codeWebviewViews';
import {
  executeCodeCommandForFile,
  getCodeEditor,
  getCodeEditorContext,
  hasCodeCommand,
  onDidChangeCodeCommands,
  onDidChangeCodeEditorContext,
} from './codeApi';
import { editorInstanceId } from './editorTabIdentity';

type Registration = {
  id: number;
  contributes: EditorContributions;
  resolveIcon?: (path: string) => string;
};
export type EditorTitleAction = {
  id: string;
  title: string;
  tooltip: string;
  command?: string;
  enabled: boolean;
  icon?: string;
  group: string;
  children?: EditorTitleAction[];
};
let nextId = 1;
const contributions: Registration[] = [];
const contextProviders = new Set<(file: OpenFile) => Record<string, unknown>>();
export const codeMenuRevision = shallowRef(0);
export const codeEditorTitleRevision = shallowRef(0);
let cachedDefinitionsRevision = -1;
let cachedCommandDefinitions = new Map<
  string,
  { command: ContributedCommand; registration: Registration }
>();
let cachedSubmenuDefinitions = new Map<
  string,
  { title: string; icon?: ContributionIcon; registration: Registration }
>();
const changed = () => {
  codeMenuRevision.value++;
  codeEditorTitleRevision.value++;
};
const editorTitleChanged = () => {
  codeEditorTitleRevision.value++;
};
onDidChangeCodeCommands(changed);
onDidChangeCodeEditorContext(editorTitleChanged);
codeConfiguration.onDidChangeConfiguration(changed);
setCodeWebviewViewTitleResolver(id => resolveCodeViewDefinition(id)?.name);
export function registerEditorContributions(
  contributes: EditorContributions,
  options?: { resolveIcon?: (path: string) => string },
): Disposable {
  const entry: Registration = { id: nextId++, contributes, ...options };
  contributions.push(entry);
  changed();
  return new Disposable(() => {
    const index = contributions.indexOf(entry);
    if (index >= 0) contributions.splice(index, 1);
    changed();
  });
}
/** Adapter boundary for legacy Lite providers; new modules use declarative when clauses. */
export function registerEditorTitleContext(
  provider: (file: OpenFile) => Record<string, unknown>,
): Disposable {
  contextProviders.add(provider);
  changed();
  return new Disposable(() => {
    contextProviders.delete(provider);
    changed();
  });
}
const label = (value: ContributionLabel | undefined) =>
  typeof value === 'string' ? value : (value?.value ?? '');
const group = (value?: string) => {
  const parts = (value ?? '').split('@');
  return { name: parts[0] ?? '', order: Number(parts[1]) || 0 };
};
export function editorTitleContext(file: OpenFile) {
  const path = file.path.replace(/\\/g, '/'),
    name = path.split('/').at(-1) ?? file.name;
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  const view = getCodeEditorContext(editorInstanceId(file));
  const fallbackLanguage =
    {
      '.md': 'markdown',
      '.markdown': 'markdown',
      '.txt': 'plaintext',
      '.json': 'json',
      '.jsonc': 'jsonc',
      '.json5': 'json5',
      '.ts': 'typescript',
      '.js': 'javascript',
    }[ext.toLowerCase()] ?? 'plaintext';
  const language = typeof view.editorLangId === 'string' ? view.editorLangId : fallbackLanguage;
  const cfg = codeConfiguration.getConfiguration(undefined, {
    root: file.workspaceRoot ?? null,
    languageId: language,
  });
  const context: Record<string, unknown> = {
    'andrea.anh.enabled': cfg.get('AndreaNovelHelper.workspaceDisabled') !== true,
    ...codeContextKeys.value,
    resourceScheme: file.webviewId ? 'webview-panel' : file.isSettings ? 'vscode-settings' : 'file',
    webviewId: file.webviewType,
    resourcePath: path,
    resourceFilename: name,
    resourceExtname: ext,
    resourceDirname: path.slice(0, Math.max(0, path.lastIndexOf('/'))),
    resourceLangId: language,
    editorLangId: language,
    activeEditor:
      file.activeEditorId === 'monaco' ? 'workbench.editors.textEditor' : file.activeEditorId,
    activeEditorIsDirty: file.content !== (file.savedContent ?? ''),
    editorHasSelection: false,
    editorHasMultipleSelections: false,
    editorTextFocus: false,
    editorReadonly: !file.onSave && !file.handle && !file.fsEntry,
    ...view,
  };
  for (const provider of contextProviders) Object.assign(context, provider(file));
  return (key: string): unknown =>
    key.startsWith('config.') ? cfg.get(key.slice(7)) : context[key];
}
function icon(
  value: ContributionIcon | undefined,
  registration: Registration,
  dark: boolean,
): string | undefined {
  const path = typeof value === 'string' ? value : dark ? value?.dark : value?.light;
  if (!path) return undefined;
  return /^\$\([a-z0-9-]+(?:~spin)?\)$/.test(path) ? path : registration.resolveIcon?.(path);
}
export function resolveEditorTitle(
  file: OpenFile,
  options: { alt?: boolean; dark?: boolean } = {},
) {
  void codeEditorTitleRevision.value;
  return resolveCodeMenu('editor/title', editorTitleContext(file), options);
}
export function resolveCodeViewMenu(
  view: string,
  viewItem?: string,
  options: { alt?: boolean; dark?: boolean } = {},
  location = 'view/title',
) {
  const values: Record<string, unknown> = { ...codeContextKeys.value, view, viewItem };
  return resolveCodeMenu(
    location,
    (key) =>
      key.startsWith('config.')
        ? codeConfiguration.getConfiguration().get(key.slice(7))
        : values[key],
    options,
  );
}
/** Original extension view names and declarative visibility for either tree or Webview hosts. */
export function resolveCodeViewDefinition(id: string) {
  void codeMenuRevision.value;
  for (const registration of [...contributions].reverse()) {
    for (const [containerId, views] of Object.entries(registration.contributes.views ?? {})) {
      const view = views.find(view => view.id === id);
      if (view) return { ...view, containerId, visible: contributionVisible(view.when) };
    }
  }
}
function contributionVisible(when?: string, values: Record<string, unknown> = {}) {
  return evaluateContextExpression(when, key => key.startsWith('config.')
    ? codeConfiguration.getConfiguration().get(key.slice(7))
    : Object.hasOwn(values, key) ? values[key]
      : Object.hasOwn(codeContextKeys.value, key) ? codeContextKeys.value[key] : undefined);
}
/** `default` welcome contributions apply only when no ordinary contribution matches. */
export function resolveCodeViewWelcome(view: string) {
  void codeMenuRevision.value;
  const entries = contributions.flatMap(registration => (registration.contributes.viewsWelcome ?? [])
    .map((item, index) => ({ ...item, id: `${registration.id}:welcome:${index}` }))
    .filter(item => item.view === view && (item.when === 'default' || contributionVisible(item.when, { view })))
    .map(item => ({ ...item, enabled: contributionVisible(item.enablement, { view }) })));
  const ordinary = entries.filter(item => item.when !== 'default');
  return (ordinary.length ? ordinary : entries).sort((a, b) => {
    const first = group(a.group), second = group(b.group);
    return first.name.localeCompare(second.name) || first.order - second.order;
  });
}
export function isCodeViewWelcomeCommandEnabled(id: string, view: string) {
  void codeMenuRevision.value;
  if (!hasCodeCommand(id)) return false;
  for (const registration of [...contributions].reverse()) {
    const command = registration.contributes.commands?.find(command => command.command === id);
    if (command) return contributionVisible(command.enablement, { view });
  }
  return true;
}
/** Container order, localized titles and theme-aware icons belong to extension manifests. */
export function resolveCodeViewContainers(options: { dark?: boolean } = {}) {
  void codeMenuRevision.value;
  const containers = new Map<string, { id: string; title: string; icon: string | undefined; location: string; visible: boolean }>();
  for (const registration of contributions) {
    for (const [location, definitions] of Object.entries(registration.contributes.viewsContainers ?? {})) {
      for (const definition of definitions) containers.set(definition.id, {
        id: definition.id, title: label(definition.title), location,
        icon: icon(definition.icon, registration, options.dark ?? false),
        visible: contributionVisible(definition.when),
      });
    }
  }
  return [...containers.values()];
}
function getCachedDefinitions() {
  const rev = codeMenuRevision.value;
  if (cachedDefinitionsRevision !== rev) {
    const commandDefinitions = new Map<
      string,
      { command: ContributedCommand; registration: Registration }
    >();
    const submenuDefinitions = new Map<
      string,
      { title: string; icon?: ContributionIcon; registration: Registration }
    >();
    for (const registration of contributions) {
      for (const command of registration.contributes.commands ?? [])
        commandDefinitions.set(command.command, { command, registration });
      for (const submenu of registration.contributes.submenus ?? [])
        submenuDefinitions.set(submenu.id, {
          title: label(submenu.label),
          ...(submenu.icon ? { icon: submenu.icon } : {}),
          registration,
        });
    }
    cachedCommandDefinitions = commandDefinitions;
    cachedSubmenuDefinitions = submenuDefinitions;
    cachedDefinitionsRevision = rev;
  }
  return { commandDefinitions: cachedCommandDefinitions, submenuDefinitions: cachedSubmenuDefinitions };
}

function resolveCodeMenu(
  location: string,
  lookup: (key: string) => unknown,
  options: { alt?: boolean; dark?: boolean },
) {
  const { commandDefinitions, submenuDefinitions } = getCachedDefinitions();
  function resolve(location: string, ancestors = new Set<string>()): EditorTitleAction[] {
    if (ancestors.has(location) || ancestors.size > 16) return [];
    const next = new Set(ancestors).add(location),
      items: EditorTitleAction[] = [];
    for (const registration of contributions)
      (registration.contributes.menus?.[location] ?? []).forEach((entry, index) => {
        if (!evaluateContextExpression(entry.when, lookup)) return;
        const id = `${registration.id}:${location}:${index}`,
          name = entry.group ?? '';
        if (entry.submenu) {
          const definition = submenuDefinitions.get(entry.submenu),
            children = resolve(entry.submenu, next);
          if (!definition || !children.length) return;
          const resolvedIcon = icon(definition.icon, definition.registration, !!options.dark);
          items.push({
            id,
            title: definition.title,
            tooltip: definition.title,
            enabled: children.some((child) => child.enabled),
            group: name,
            children,
            ...(resolvedIcon ? { icon: resolvedIcon } : {}),
          });
          return;
        }
        const commandId = options.alt && entry.alt ? entry.alt : entry.command;
        if (!commandId || !hasCodeCommand(commandId)) return;
        const definition = commandDefinitions.get(commandId);
        if (!definition) return;
        const command = definition.command,
          title = label(command.shortTitle ?? command.title);
        const resolvedIcon = icon(
          entry.icon ?? command.icon,
          definition.registration,
          !!options.dark,
        );
        const category = label(command.category);
        items.push({
          id,
          title,
          tooltip: category ? `${category}: ${label(command.title)}` : label(command.title),
          command: commandId,
          enabled: evaluateContextExpression(command.enablement, lookup),
          group: name,
          ...(resolvedIcon ? { icon: resolvedIcon } : {}),
        });
      });
    return items.sort((a, b) => {
      const x = group(a.group),
        y = group(b.group);
      const rank = (name: string) => (name === 'navigation' ? '0' : `1${name}`);
      return (
        rank(x.name).localeCompare(rank(y.name)) ||
        x.order - y.order ||
        a.title.localeCompare(b.title)
      );
    });
  }
  const items = resolve(location);
  return {
    primary: items.filter((item) => group(item.group).name === 'navigation'),
    secondary: items.filter((item) => group(item.group).name !== 'navigation'),
  };
}
export async function executeEditorTitleAction(file: OpenFile, id: string, alt = false) {
  const items = resolveEditorTitle(file, { alt });
  const flatten = (actions: EditorTitleAction[]): EditorTitleAction[] =>
    actions.flatMap((action) => [action, ...flatten(action.children ?? [])]);
  const action = flatten([...items.primary, ...items.secondary]).find((action) => action.id === id);
  if (!action?.enabled || !action.command) return;
  const resource = getCodeEditor(editorInstanceId(file))?.document.uri ?? codeDocumentUri(file);
  return await executeCodeCommandForFile(file, action.command, resource);
}
export type PaletteCommand = { id: string; label: string; description: string; enabled: boolean };
export function commandPaletteItems(
  file: OpenFile | null,
  registered: readonly string[],
): PaletteCommand[] {
  void codeMenuRevision.value;
  const lookup = file
    ? editorTitleContext(file)
    : (key: string): unknown =>
        key.startsWith('config.')
          ? codeConfiguration.getConfiguration().get(key.slice(7))
          : codeContextKeys.value[key];
  const definitions = new Map<string, ContributedCommand>();
  const rules = new Map<string, string[]>();
  for (const registration of contributions) {
    for (const command of registration.contributes.commands ?? [])
      definitions.set(command.command, command);
    for (const entry of registration.contributes.menus?.commandPalette ?? []) {
      if (entry.command)
        rules.set(entry.command, [...(rules.get(entry.command) ?? []), entry.when ?? 'true']);
    }
  }
  return registered
    .filter((id) => id !== 'setContext' && id !== 'default:type' && !id.startsWith('_'))
    .flatMap((id) => {
      const when = rules.get(id);
      if (when && !when.some((expression) => evaluateContextExpression(expression, lookup)))
        return [];
      const definition = definitions.get(id),
        category = label(definition?.category),
        title = label(definition?.title) || id;
      return [
        {
          id,
          label: category ? `${category}: ${title}` : title,
          description: id,
          enabled: evaluateContextExpression(definition?.enablement, lookup),
        },
      ];
    });
}
import { codeDocumentUri } from './codeDocumentUri';
