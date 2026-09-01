export const CHARACTER_GALLERY_JSON5 = `[
    // === 示例角色（可删除）===
    {
        name: "示例角色",
        type: "配角",
        affiliation: "示例阵营",
        aliases: ["示例"],
        color: "#FFA500",
        description: "这是一个示例角色，用于说明角色库格式。"
    }
]`;

export const CHARACTER_GALLERY_CSV =
  'name,description,aliases,lookupKeys,lookupKeys_pinyin,lookupKeys_romanized\n' +
  '示例（CSV）,这是一个示例角色，用于说明角色库格式。,示例,,,\n';

export const CHARACTER_GALLERY_MARKDOWN = `# 主角人物

## 描述
这是一个复杂的角色，有着**丰富的内心世界**和*独特的经历*。

## 类型
主角

## 颜色
#ff1e40

## 别名
主角, 示例人物

## 备注
此文件与 Code 版角色 Markdown 解析器兼容，可继续添加任意字段。`;

export const SENSITIVE_WORDS_JSON5 = `[
    // === 示例敏感词（可删除或新增）===
    {
        name: "禁用词",
        type: "敏感词",
        color: "#FF4D4F",
        description: "需要避免使用的词汇，成稿前需替换。",
        aliases: ["禁用词2"],
        fixes: ["不是禁用"],
        category: "内容安全",
        severity: "high"
    },
    {
        name: "剧透点",
        type: "敏感词",
        color: "#FFA940",
        description: "尚未公开的剧情关键词。",
        category: "剧情",
        severity: "medium"
    }
]
`;

export const VOCABULARY_JSON5 = `[
    // === 示例专业词汇 ===
    {
        name: "灵能",
        type: "词汇",
        color: "#1890FF",
        description: "世界观核心能量。",
        category: "世界观"
    },
    {
        name: "聚能阵列",
        type: "词汇",
        description: "用于聚焦灵能的装置。",
        aliases: ["阵列", "聚能器"],
        category: "科技"
    }
]`;

export const REGEX_PATTERNS_JSON5 = `// 正则表达式着色器配置文件
[
  {
    name: "中文对话",
    type: "正则表达式",
    regex: "“[^”]*”",
    regexFlags: "g",
    color: "#fbdc98ff",
    priority: 100,
    description: "匹配中文引号内的对话内容",
  },
  {
    name: "中文思考",
    type: "正则表达式",
    regex: "‘[^’]*’",
    regexFlags: "g",
    color: "#98bbfbff",
    priority: 95,
    description: "匹配中文单引号内的思考内容",
  },
  {
    name: "书名号",
    type: "正则表达式",
    regex: "《[^》]*》",
    regexFlags: "g",
    color: "#fbbc98ff",
    priority: 90,
    description: "匹配书名号内的内容",
  },
]`;
