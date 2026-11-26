import { describe, expect, it } from 'vitest';
import {
  classifyWcignoreRules,
  createDefaultWcignore,
  isDuplicateWcignoreRule,
  parseWcignoreRules,
  serializeWcignoreRules,
  updateWcignoreRules,
  validateWcignorePattern,
} from '@anh/compat-core';

describe('Code wcignore rules', () => {
  it('round trips literal hashes, quotes, backslashes and custom rules', () => {
    const patterns = ['资料 # 一/', 'a\'b"c/', 'literal\\file', '#开头', '*.草稿', '嵌套/目录/'];
    const output = serializeWcignoreRules(
      patterns.map((pattern) => ({
        pattern,
        category: 'custom',
        description: '自定义',
        enabled: true,
      })),
    );
    expect(
      parseWcignoreRules(output)
        .filter((rule) => rule.category === 'custom')
        .map((rule) => rule.pattern),
    ).toEqual(patterns);
    expect(validateWcignorePattern('a\nb')).toBeDefined();
    expect(validateWcignorePattern('\0')).toBeDefined();
  });
  it('preserves existing comments, quoted paths, unknown rules and CRLF while changing chosen rules', () => {
    const before =
      '# 自定义说明\r\n"资料 # 一/" # 保留这个注释\r\n./.vscode/ # workspace\r\n# future metadata\r\n*.log\r\n';
    const rules = parseWcignoreRules(before);
    rules.find((rule) => rule.pattern === '*.log')!.enabled = false;
    rules.find((rule) => rule.pattern === '.git/')!.enabled = true;
    const output = updateWcignoreRules(before, rules);
    expect(output).toBe(
      '# 自定义说明\r\n"资料 # 一/" # 保留这个注释\r\n./.vscode/ # workspace\r\n# future metadata\r\n.git/  # Git 版本控制目录\r\n',
    );
    expect(updateWcignoreRules(before, parseWcignoreRules(before))).toBe(before);
  });
  it('shares default rules, normalized duplicates and primary classifications', () => {
    const rules = parseWcignoreRules(createDefaultWcignore());
    expect(isDuplicateWcignoreRule('/.vscode/', rules)).toBe(true);
    expect(isDuplicateWcignoreRule('.vscode/*', rules)).toBe(false);
    const groups = classifyWcignoreRules(rules, (pattern) => pattern === '.git/');
    expect(groups.primary.map((rule) => rule.pattern)).toEqual(
      expect.arrayContaining(['novel-helper/', '.git/', '.vscode/', '.out-of-code-insights/']),
    );
    expect(groups.secondary.map((rule) => rule.pattern)).toContain('*.log');
  });
});
