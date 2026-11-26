/** Lite Editor's installed-extension schemas. No ANH definitions are built into this host. */
import { Disposable, EventEmitter } from '@anh/compat-core';
import {
  cloneConfiguration,
  isConfigurationObject,
  mergeConfiguration,
  type ConfigurationProperty,
  type ConfigurationSchema,
  type ConfigurationValues,
} from '@anh/compat-core/configuration-model';

export type ConfigurationRegistryChange = {
  changes: readonly { key: string; language?: string }[];
};
type Contribution = {
  properties: Record<string, ConfigurationProperty>;
  defaults: ConfigurationValues;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const languageIds = (key: string) =>
  /^\[[^\]]+\](?:\[[^\]]+\])*$/.test(key)
    ? [...key.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]!)
    : [];
const fallbackDefault = (property: ConfigurationProperty) => {
  if (property.default !== undefined) return cloneConfiguration(property.default);
  const type = Array.isArray(property.type) ? property.type[0] : property.type;
  switch (type) {
    case 'boolean':
      return false;
    case 'number':
    case 'integer':
      return 0;
    case 'string':
      return '';
    case 'array':
      return [];
    case 'object':
      return {};
    case 'null':
      return null;
    default:
      return undefined;
  }
};

export class CodeConfigurationRegistry {
  private entries = new Map<string, Contribution>();
  private schemas: Record<string, ConfigurationProperty> = Object.create(null);
  private propertyOwners = new Map<string, string>();
  private propertyDefaults: ConfigurationValues = Object.create(null);
  private overrides: ConfigurationValues = Object.create(null);
  private changed = new EventEmitter<ConfigurationRegistryChange>();
  readonly onDidChange = this.changed.event;
  get properties(): ConfigurationSchema {
    return cloneConfiguration(this.schemas);
  }
  matchesQuery(key: string, query: string): boolean {
    const schema = this.schemas[key];
    if (!schema) return false;
    const filters = [...query.matchAll(/@ext:([^\s]+)/gi)].map(match => match[1]!.toLowerCase());
    if (filters.length) {
      const owner = this.propertyOwners.get(key);
      if (!owner || !filters.includes(owner)) return false;
    }
    const words = query.replace(/@ext:[^\s]+/gi, '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const text = `${key} ${schema.description ?? ''} ${schema.markdownDescription ?? ''}`.toLowerCase();
    return words.every(word => text.includes(word));
  }
  getDefaults(fallback: ConfigurationValues = {}): ConfigurationValues {
    return mergeConfiguration(
      mergeConfiguration(this.propertyDefaults, fallback),
      this.overrides,
    ) as ConfigurationValues;
  }
  registerManifest(owner: string, manifest: Record<string, unknown>): Disposable {
    const id = owner.toLowerCase();
    if (this.entries.has(id))
      throw new Error(`Configuration contribution already registered: ${owner}`);
    const contribution: Contribution = { properties: Object.create(null), defaults: {} };
    const contributes = isConfigurationObject(manifest.contributes) ? manifest.contributes : {};
    const readSection = (section: unknown) => {
      if (Array.isArray(section)) {
        section.forEach(readSection);
        return;
      }
      if (!isConfigurationObject(section)) return;
      for (const [key, value] of Object.entries(
        isConfigurationObject(section.properties) ? section.properties : {},
      )) {
        if (
          !key.trim() ||
          key !== key.trim() ||
          key.startsWith('[') ||
          !isConfigurationObject(value)
        ) {
          console.warn(`[${owner}] Invalid configuration property: ${key}`);
          continue;
        }
        const property = cloneConfiguration(value) as ConfigurationProperty;
        property.scope =
          typeof property.scope === 'string'
            ? property.scope
            : typeof section.scope === 'string'
              ? section.scope
              : 'window';
        const defaultValue = fallbackDefault(property);
        if (defaultValue !== undefined) property.default = defaultValue;
        contribution.properties[key] = property;
      }
      if (Array.isArray(section.allOf)) section.allOf.forEach(readSection);
    };
    readSection(contributes.configuration);
    if (isConfigurationObject(contributes.configurationDefaults))
      contribution.defaults = cloneConfiguration(contributes.configurationDefaults);
    this.entries.set(id, contribution);
    this.refresh();
    return new Disposable(() => {
      if (this.entries.get(id) !== contribution) return;
      this.entries.delete(id);
      this.refresh();
    });
  }
  private refresh() {
    const beforeSchemas = this.schemas,
      beforeOwners = this.propertyOwners,
      beforeDefaults = this.getDefaults();
    this.schemas = Object.create(null);
    this.propertyOwners = new Map();
    this.propertyDefaults = Object.create(null);
    this.overrides = Object.create(null);
    for (const [owner, entry] of this.entries) {
      for (const [key, property] of Object.entries(entry.properties)) {
        // Installed order is stable; a later extension cannot replace another's schema.
        if (Object.hasOwn(this.schemas, key)) continue;
        this.schemas[key] = property;
        this.propertyOwners.set(key, owner);
        if (property.default !== undefined) this.propertyDefaults[key] = property.default;
      }
      this.overrides = mergeConfiguration(this.overrides, entry.defaults) as ConfigurationValues;
    }
    const afterDefaults = this.getDefaults(),
      changes: { key: string; language?: string }[] = [];
    for (const key of new Set([...Object.keys(beforeSchemas), ...Object.keys(this.schemas)]))
      if (!same(beforeSchemas[key], this.schemas[key]) || beforeOwners.get(key) !== this.propertyOwners.get(key)) changes.push({ key });
    for (const key of new Set([...Object.keys(beforeDefaults), ...Object.keys(afterDefaults)])) {
      if (same(beforeDefaults[key], afterDefaults[key])) continue;
      const languages = languageIds(key);
      if (!languages.length) {
        changes.push({ key });
        continue;
      }
      const before = isConfigurationObject(beforeDefaults[key]) ? beforeDefaults[key] : {},
        after = isConfigurationObject(afterDefaults[key]) ? afterDefaults[key] : {};
      for (const property of new Set([...Object.keys(before), ...Object.keys(after)]))
        if (!same(before[property], after[property]))
          for (const language of languages) changes.push({ key: property, language });
    }
    if (changes.length) this.changed.fire({ changes });
  }
}

export const codeConfigurationRegistry = new CodeConfigurationRegistry();
// Only options actually consumed by Lite Editor are declared here.
codeConfigurationRegistry.registerManifest('lite-editor', {
  contributes: {
    configuration: {
      scope: 'language-overridable',
      properties: {
        'editor.fontSize': {
          type: 'number',
          default: 14,
          minimum: 1,
          description: '编辑器字体大小',
        },
        'editor.fontFamily': {
          type: 'string',
          default: 'Monaco, Consolas, "Courier New", monospace',
          description: '编辑器字体',
        },
        'editor.tabSize': {
          type: 'integer',
          default: 4,
          minimum: 1,
          maximum: 64,
          description: '制表符宽度',
        },
        'editor.insertSpaces': { type: 'boolean', default: true, description: '使用空格缩进' },
        'editor.wordWrap': {
          type: 'string',
          default: 'on',
          enum: ['off', 'on', 'wordWrapColumn', 'bounded'],
          description: '自动折行',
        },
        'editor.wordWrapColumn': {
          type: 'integer',
          default: 80,
          minimum: 1,
          description: '折行列数',
        },
        'editor.wrappingIndent': {
          type: 'string',
          default: 'same',
          enum: ['none', 'same', 'indent', 'deepIndent'],
          description: '折行缩进',
        },
        'editor.minimap.enabled': { type: 'boolean', default: true, description: '显示缩略图' },
        'editor.mouseWheelZoom': {
          type: 'boolean',
          default: false,
          description: '鼠标滚轮缩放字体',
        },
      },
    },
  },
});
