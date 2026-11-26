import { toRaw } from 'vue';
import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser';
import {
  ConfigurationTarget,
  createConfigurationModel,
  isConfigurationObject,
  type ConfigurationValues,
} from '@anh/compat-core/configuration-model';
import { Disposable } from '@anh/compat-core';
import {
  codeConfigurationRegistry,
  type CodeConfigurationRegistry,
} from './codeConfigurationRegistry';
import { useSettingsStore } from 'src/stores/settings';
import type { FsEntry } from './filesystem';
import { storage } from './storage';
import { ProjectTextTransaction } from './projectFileTransaction';
import { readProjectText } from './projectCompatibility';
import { withWorkspaceMutation } from './workspaceMutation';

export { ConfigurationTarget };
export type ConfigurationScope = { root?: FsEntry | null; languageId?: string; assertCurrent?: () => void };
export type ConfigurationChangeEvent = {
  affectsConfiguration(section: string, scope?: ConfigurationScope): boolean;
};
const SETTINGS_PATH = '.vscode/settings.json';
const GLOBAL_KEY = 'anh-code-user-settings';
function sameSettings(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => sameSettings(value, b[index]));
  if (!isConfigurationObject(a) || !isConfigurationObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameSettings(a[key], b[key]));
}

export function parseCodeSettings(text: string | null): ConfigurationValues {
  if (!text?.trim()) return {};
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: true });
  if (errors.length || !isConfigurationObject(value))
    throw new Error('settings.json 格式错误，请修正后重试；原文件已保留');
  return value;
}
export function editCodeSettings(
  text: string | null,
  key: string,
  value: unknown,
  language?: string,
): string {
  parseCodeSettings(text);
  const source = text ?? '{}\n';
  const path = language ? [`[${language}]`, key] : [key];
  return applyEdits(
    source,
    modify(source, path, value, {
      formattingOptions: {
        insertSpaces: true,
        tabSize: 2,
        eol: source.includes('\r\n') ? '\r\n' : '\n',
      },
    }),
  );
}

/** Real workspace JSONC + device user settings behind VS Code's configuration API. */
export class CodeConfigurationService {
  private global: ConfigurationValues = {};
  private globalReady: Promise<void> | undefined;
  private settings = new Map<FsEntry, ConfigurationValues>();
  private loads = new Map<FsEntry, Promise<void>>();
  private revisions = new Map<FsEntry, number>();
  private listeners = new Set<(event: ConfigurationChangeEvent) => void>();
  private currentRoot: FsEntry | null = null;
  private readonly registrySubscription: { dispose(): unknown };
  lastError = '';
  constructor(
    private readonly persistence = {
      read: readProjectText,
      getGlobal: () => storage.get<ConfigurationValues>(GLOBAL_KEY),
      setGlobal: (value: ConfigurationValues) => storage.set(GLOBAL_KEY, value),
      write: async (root: FsEntry, key: string, value: unknown, language?: string, assertCurrent?: () => void) => {
        const transaction = new ProjectTextTransaction(root, assertCurrent);
        const before = await transaction.read(SETTINGS_PATH);
        const after = editCodeSettings(before, key, value, language);
        await transaction.commit(new Map([[SETTINGS_PATH, after]]));
        return parseCodeSettings(after);
      },
    },
    private readonly defaults: () => ConfigurationValues = () => ({}),
    private readonly registry: CodeConfigurationRegistry = codeConfigurationRegistry,
  ) {
    this.registrySubscription = registry.onDidChange(({ changes }) => {
      const event: ConfigurationChangeEvent = {
        affectsConfiguration: (section, scope) =>
          changes.some(
            ({ key, language }) =>
              (!language || !scope?.languageId || language === scope.languageId) &&
              (!section ||
                key === section ||
                key.startsWith(section + '.') ||
                section.startsWith(key + '.')),
          ),
      };
      this.fire(event);
    });
  }
  dispose() {
    this.registrySubscription.dispose();
    this.listeners.clear();
  }
  readonly onDidChangeConfiguration = (
    listener: (event: ConfigurationChangeEvent) => void,
    thisArgs?: unknown,
    disposables?: { dispose(): unknown }[],
  ) => {
    const bound = (event: ConfigurationChangeEvent) => listener.call(thisArgs, event);
    this.listeners.add(bound);
    const disposable = new Disposable(() => {
      this.listeners.delete(bound);
    });
    disposables?.push(disposable);
    return disposable;
  };
  private emit(root?: FsEntry | null, changedKey?: string, language?: string) {
    const event: ConfigurationChangeEvent = {
      affectsConfiguration: (section, scope) =>
        (root === undefined || !scope?.root || toRaw(scope.root) === root) &&
        (!language || !scope?.languageId || scope.languageId === language) &&
        (!changedKey ||
          changedKey === section ||
          changedKey.startsWith(section + '.') ||
          section.startsWith(changedKey + '.')),
    };
    this.fire(event);
  }
  private fire(event: ConfigurationChangeEvent) {
    // Conservatively invalidate sections; reloads may include externally changed unknown keys.
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        console.error(error);
      }
    }
  }
  async load(root: FsEntry | null = this.currentRoot, refresh = false): Promise<void> {
    root = root ? toRaw(root) : null;
    if (!this.globalReady)
      this.globalReady = this.persistence
        .getGlobal()
        .then((value) => {
          this.global = isConfigurationObject(value) ? value : {};
          this.emit();
        })
        .catch((error) => {
          this.globalReady = undefined;
          throw error;
        });
    await this.globalReady;
    if (!root) return;
    if (!refresh && this.settings.has(root)) return;
    if (!refresh && this.loads.has(root)) return this.loads.get(root);
    const target = root;
    const revision = (this.revisions.get(target) ?? 0) + 1;
    this.revisions.set(target, revision);
    const job = this.persistence
      .read(target, SETTINGS_PATH)
      .then((text) => {
        const values = parseCodeSettings(text);
        if (this.revisions.get(target) !== revision) return;
        const previous = this.settings.get(target);
        this.settings.set(target, values);
        this.lastError = '';
        // Ordinary document saves also refresh settings. Only publish actual configuration changes.
        if (!sameSettings(previous, values)) this.emit(target);
      })
      .catch((error) => {
        this.lastError = String(error);
        throw error;
      })
      .finally(() => {
        if (this.loads.get(target) === job) this.loads.delete(target);
      });
    this.loads.set(target, job);
    await job;
  }
  async setRoot(root: FsEntry | null) {
    this.currentRoot = root ? toRaw(root) : null;
    this.emit();
    await this.load(this.currentRoot, true);
  }
  resolveConfiguration(values: ConfigurationValues, languageId?: string) {
    // Explicit workspace snapshots are also resolved before the UI store exists.
    return createConfigurationModel(
      {
        defaults: this.registry.getDefaults(this.defaults()),
        global: this.global,
        workspace: values,
      },
      undefined,
      languageId,
      undefined,
      this.registry.properties,
    );
  }
  getConfiguration(section?: string, scope?: ConfigurationScope | null) {
    const root = scope?.root === undefined ? this.currentRoot : scope.root;
    const targetRoot = root ? toRaw(root) : null;
    const language = scope?.languageId;
    return createConfigurationModel(
      {
        defaults: this.registry.getDefaults(this.defaults()),
        global: this.global,
        workspace: targetRoot ? (this.settings.get(targetRoot) ?? {}) : {},
      },
      section,
      language,
      async (key, value, target, overrideInLanguage) => {
        scope?.assertCurrent?.();
        const global =
          target === ConfigurationTarget.Global ||
          target === true ||
          (target == null && !targetRoot);
        if (!global && !targetRoot) throw new Error('请先打开工作区，或选择用户设置');
        await withWorkspaceMutation(async () => {
          scope?.assertCurrent?.();
          await this.load(targetRoot);
          scope?.assertCurrent?.();
          const override = overrideInLanguage === true ? language : undefined;
          if (overrideInLanguage && !override) throw new Error('语言设置更新需要 languageId');
          if (
            override &&
            value !== undefined &&
            this.registry.properties[key] &&
            this.registry.properties[key].scope !== 'language-overridable'
          )
            throw new Error('Code 未将此设置声明为可按语言覆盖，请选择全部语言');
          if (global) {
            // Re-read so another app view's user update is not overwritten.
            const latest = await this.persistence.getGlobal();
            const next = parseCodeSettings(
              editCodeSettings(JSON.stringify(latest ?? {}), key, value, override),
            );
            scope?.assertCurrent?.();
            await this.persistence.setGlobal(next);
            this.global = next;
            this.emit(undefined, key, override);
          } else if (targetRoot) {
            scope?.assertCurrent?.();
            const next = await this.persistence.write(targetRoot, key, value, override, scope?.assertCurrent);
            this.revisions.set(targetRoot, (this.revisions.get(targetRoot) ?? 0) + 1);
            this.settings.set(targetRoot, next);
            this.emit(targetRoot, key, override);
            if (typeof window !== 'undefined')
              window.dispatchEvent(new CustomEvent('code-settings-changed'));
          }
        });
      },
      this.registry.properties,
    );
  }
}
export const codeConfiguration = new CodeConfigurationService(undefined, () => {
  let editor: ReturnType<typeof useSettingsStore>['editor'];
  try {
    editor = useSettingsStore().editor;
  } catch {
    return {};
  } // Early background readers use the registered editor defaults before UI setup.
  return {
    'editor.mouseWheelZoom': false,
    'editor.minimap.enabled': true,
    'editor.wrappingIndent': 'same',
    'editor.wordWrapColumn': 80,
    'editor.fontSize': editor.fontSize,
    'editor.fontFamily': editor.fontFamily,
    'editor.tabSize': editor.tabSize,
    'editor.wordWrap': editor.wordWrap ? 'on' : 'off',
  };
});
if (typeof window !== 'undefined')
  window.addEventListener('workspace-files-changed', () => {
    void codeConfiguration
      .load(undefined, true)
      .catch((error) => console.error('设置刷新失败', error));
  });
