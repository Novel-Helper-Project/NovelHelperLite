import type { PortableSchemaConfiguration } from 'better-json5/portable';

export const JSON5_EXTENSIONS = ['.json5', '.ojson5', '.rjson5', '.tjson5'] as const;
export const JSON_EXTENSIONS = ['.json', '.jsonc', '.ojson', '.rjson'] as const;

const EXTENSION_LANGUAGE_MAP: Readonly<Record<string, string>> = {
  json: 'json',
  jsonc: 'json',
  ojson: 'json',
  rjson: 'json',
  json5: 'json5',
  ojson5: 'json5',
  rjson5: 'json5',
  tjson5: 'json5',
  md: 'markdown',
  markdown: 'markdown',
  typ: 'typst',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  html: 'html',
  htm: 'html',
  vue: 'html',
  svelte: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'less',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'ini',
  conf: 'ini',
  gitignore: 'ini',
  wcignore: 'ini',
  py: 'python',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  cc: 'cpp',
  rs: 'rust',
  go: 'go',
  rb: 'ruby',
  php: 'php',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  sql: 'sql',
  graphql: 'graphql',
  gql: 'graphql',
};

export function normalizeMonacoLanguageId(language: string): string {
  // Monaco's built-in `json` mode is configured with comments + trailing commas allowed,
  // so normalizing `jsonc` -> `json` gives full tokenization, validation, and IntelliSense.
  if (language === 'jsonc') return 'json';
  return language || 'plaintext';
}

export function inferMonacoLanguageId(fileName: string, mime?: string): string {
  const lower = fileName.trim().toLowerCase();
  if (lower === '.gitignore' || lower === '.wcignore') return 'ini';
  const ext = lower.includes('.') ? lower.split('.').pop() : '';
  if (ext && EXTENSION_LANGUAGE_MAP[ext]) return EXTENSION_LANGUAGE_MAP[ext];
  if (mime === 'application/json') return 'json';
  if (mime === 'application/json5') return 'json5';
  if (mime === 'text/markdown') return 'markdown';
  if (mime === 'text/javascript') return 'javascript';
  if (mime === 'text/typescript') return 'typescript';
  if (mime === 'text/html') return 'html';
  if (mime === 'text/css') return 'css';
  if (mime === 'text/xml') return 'xml';
  return 'plaintext';
}

/**
 * Built-in non-strict JSON Schemas for Andrea Novel Helper JSON5 files.
 * `additionalProperties: true` ensures custom fields never cause false warnings
 * while enabling rich IntelliSense, hover documentation, and color decorators.
 */
export const BUILTIN_ANH_JSON5_SCHEMAS: readonly PortableSchemaConfiguration[] = [
  {
    uri: 'anh://schemas/project-config.schema.json',
    fileMatch: ['project-config.json5', '**/project-config.json5'],
    schema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      title: 'ANH 项目配置 (project-config.json5)',
      description: 'Andrea Novel Helper 小说项目配置与资源关键词规则。',
      type: 'object',
      additionalProperties: true,
      properties: {
        name: { type: 'string', description: '项目名称' },
        description: { type: 'string', description: '项目简介' },
        author: { type: 'string', description: '作者' },
        tags: {
          type: 'array',
          description: '项目标签列表',
          items: { type: 'string' },
        },
        novelHelperDir: {
          type: 'string',
          description: '小说设定与资源目录路径（默认 novel-helper）',
          default: 'novel-helper',
        },
        characterKeywords: {
          type: 'array',
          description: '识别角色库文件的文件名关键词',
          items: { type: 'string' },
        },
        sensitiveKeywords: {
          type: 'array',
          description: '识别敏感词库文件的文件名关键词',
          items: { type: 'string' },
        },
        vocabularyKeywords: {
          type: 'array',
          description: '识别词汇库文件的文件名关键词',
          items: { type: 'string' },
        },
        regexKeywords: {
          type: 'array',
          description: '识别正则表达式高亮文件的文件名关键词',
          items: { type: 'string' },
        },
      },
    },
  },
  {
    uri: 'anh://schemas/role-library.schema.json',
    fileMatch: [
      '*.ojson5',
      '**/*.ojson5',
      '**/character-gallery.json5',
      '**/vocabulary.json5',
      '**/sensitive-words.json5',
      '**/regex-patterns.json5',
    ],
    schema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      title: 'ANH 角色/词汇/敏感词/正则设定库',
      description: 'Andrea Novel Helper 角色、词汇、敏感词与正则高亮条目列表。',
      definitions: {
        roleEntry: {
          type: 'object',
          additionalProperties: true,
          properties: {
            name: { type: 'string', description: '条目主名称（用于正文高亮与匹配）' },
            type: {
              type: 'string',
              description: '条目类型（如：主角、配角、联动角色、敏感词、词汇、正则表达式）',
              examples: ['主角', '配角', '联动角色', '敏感词', '词汇', '正则表达式'],
            },
            uuid: { type: 'string', description: '唯一标识符 (UUID)' },
            affiliation: { type: 'string', description: '所属阵营 / 组织 / 分类' },
            aliases: {
              type: 'array',
              description: '别名列表（正文出现别名时同样触发高亮与悬浮提示）',
              items: { type: 'string' },
            },
            fixes: {
              type: 'array',
              description: '纠错 / 替换建议词列表',
              items: { type: 'string' },
            },
            description: { type: 'string', description: '详细设定说明（支持悬浮提示预览）' },
            color: {
              type: 'string',
              format: 'color',
              description: '正文高亮文字颜色（十六进制颜色值，例如 #4FC3F7）',
            },
            backgroundColor: {
              type: 'string',
              format: 'color',
              description: '正文高亮背景颜色（十六进制颜色值，例如 #263238）',
            },
            wordSegmentFilter: {
              type: 'boolean',
              description: '是否启用分词边界过滤以减少误匹配',
            },
            priority: {
              type: 'number',
              description: '匹配优先级（数值越大越优先）',
            },
            regex: {
              type: 'string',
              description: '自定义正则表达式（用于正则高亮条目）',
            },
            regexFlags: {
              type: 'string',
              description: '正则表达式标志位（如 g、gi、gu）',
              default: 'g',
            },
            style: {
              type: 'object',
              description: '高级样式配置',
              additionalProperties: true,
              properties: {
                color: { type: 'string', format: 'color', description: '文字颜色' },
                backgroundColor: { type: 'string', format: 'color', description: '背景颜色' },
                bold: { type: 'boolean', description: '加粗显示' },
                italic: { type: 'boolean', description: '斜体显示' },
                underline: { type: 'boolean', description: '下划线' },
                strikethrough: { type: 'boolean', description: '删除线' },
              },
            },
          },
        },
      },
      oneOf: [
        {
          type: 'array',
          items: { $ref: '#/definitions/roleEntry' },
        },
        {
          type: 'object',
          additionalProperties: true,
          properties: {
            roles: {
              type: 'array',
              items: { $ref: '#/definitions/roleEntry' },
            },
          },
        },
      ],
    },
  },
  {
    uri: 'anh://schemas/relationship.schema.json',
    fileMatch: ['*.rjson5', '**/*.rjson5'],
    schema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      title: 'ANH 角色关系配置 (*.rjson5)',
      description: 'Andrea Novel Helper 角色关系图谱定义文件。',
      type: 'object',
      additionalProperties: true,
      properties: {
        relationships: {
          type: 'array',
          description: '角色关系边列表',
          items: {
            type: 'object',
            additionalProperties: true,
            properties: {
              sourceRole: { type: 'string', description: '源角色名称或 UUID' },
              targetRole: { type: 'string', description: '目标角色名称或 UUID' },
              type: { type: 'string', description: '关系类型' },
              literalValue: { type: 'string', description: '关系显示标签' },
              color: { type: 'string', format: 'color', description: '关系连线颜色' },
              metadata: { type: 'object', additionalProperties: true, description: '附加元数据' },
            },
          },
        },
      },
    },
  },
  {
    uri: 'anh://schemas/timeline.schema.json',
    fileMatch: ['*.tjson5', '**/*.tjson5'],
    schema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      title: 'ANH 时间线配置 (*.tjson5)',
      description: 'Andrea Novel Helper 故事时间线事件与连接定义文件。',
      type: 'object',
      additionalProperties: true,
      properties: {
        events: {
          type: 'array',
          description: '时间线事件列表',
          items: {
            type: 'object',
            additionalProperties: true,
            properties: {
              id: { type: 'string', description: '事件唯一 ID' },
              title: { type: 'string', description: '事件标题' },
              description: { type: 'string', description: '事件描述' },
              date: { type: 'string', description: '事件时间点' },
              color: { type: 'string', format: 'color', description: '事件节点颜色' },
            },
          },
        },
        connections: {
          type: 'array',
          description: '事件因果/先后连接列表',
          items: { type: 'object', additionalProperties: true },
        },
        groups: {
          type: 'array',
          description: '时间线分组列表',
          items: { type: 'object', additionalProperties: true },
        },
      },
    },
  },
];
