import { describe, expect, it } from 'vitest';
import JSON5 from 'json5';
import { LookupKeyDocument } from '@anh/compat-core/lookup-key-document';

describe('shared lossless lookup document updates', () => {
  it('retains BOM, JSON5 comments, nested identities, aliases, UUIDs and unknown values', () => {
    const text = '\uFEFF// Code library\r\n{ schema:{v:2}, characters:[{名称:"张三",uuid:"Code-UUID",别名:"三哥", /* preserve */ 拼音查询键:["CUSTOM"], children:[{name:"张三",data:{n:NaN,i:Infinity,z:-0},style:{vendor:9}}]}]}\r\n';
    const doc = new LookupKeyDocument(text, 'json5');
    expect(doc.roles.map(value => value.role.name)).toEqual(['张三', '张三']);
    const first = doc.roles[0]!, second = doc.roles[1]!;
    const next = doc.update(new Map([[first.id, { pinyin: ['custom', 'zhang san', 'ZHANG SAN'], romanized: ['Chang San'] }], [second.id, { pinyin: ['zs'] }]]));
    expect(next).toMatchObject({ changedRoles: 2, addedValues: 3 });
    expect(next.text.startsWith('\uFEFF// Code library\r\n')).toBe(true);
    expect(next.text).toContain('/* preserve */');
    expect(next.text).toContain('data:{n:NaN,i:Infinity,z:-0}');
    expect(next.text).toContain('style:{vendor:9}');
    const raw = JSON5.parse(next.text);
    expect(raw.schema).toEqual({ v: 2 });
    expect(raw.characters[0]).toMatchObject({ 名称: '张三', uuid: 'Code-UUID', 别名: '三哥', 拼音查询键: ['CUSTOM', 'zhang san'], lookupKeys_romanized: ['Chang San'] });
    expect(doc.text).toBe(text);
    const again = new LookupKeyDocument(next.text, 'json5');
    expect(again.update(new Map(again.roles.map(value => [value.id, { pinyin: value.role.lookupKeys_pinyin ?? [], romanized: value.role.lookupKeys_romanized ?? [] }])))).toEqual({ text: next.text, changedRoles: 0, addedValues: 0 });
  });
  it('supports dictionary fallback names and exact no-op source', () => {
    const text = '// original\n{张三:{uuid:"u", untouched:[null,false]},李四:{名称:"李四", lookupKeys_pinyin:["LS"]}}';
    const doc = new LookupKeyDocument(text, 'json5');
    expect(doc.roles.map(value => value.role.name)).toEqual(['张三', '李四']);
    expect(doc.update(new Map([[doc.roles[1]!.id, { pinyin: ['ls'] }]]))).toEqual({ text, changedRoles: 0, addedValues: 0 });
    const next = doc.update(new Map([[doc.roles[0]!.id, { romanized: ['zhang san'] }]]));
    expect(JSON5.parse(next.text)).toEqual({ 张三: { uuid: 'u', untouched: [null, false], lookupKeys_romanized: ['zhang san'] }, 李四: { 名称: '李四', lookupKeys_pinyin: ['LS'] } });
  });
  it.each(['pinyin', 'romanized'] as const)('inserts existing %s values before new sections at the same offset', kind => {
    const heading = kind === 'pinyin' ? '拼音检索键' : '罗马字检索键';
    const text = `# 张三\r\n## 类型\r\n角色\n## ${heading}\r\nCUSTOM\n# 李四\n## type\n角色`;
    const doc = new LookupKeyDocument(text, 'markdown');
    const next = doc.update(new Map([[doc.roles[0]!.id, { pinyin: ['zs'], romanized: ['chang san'] }], [doc.roles[1]!.id, { pinyin: ['ls'] }]]));
    expect(next).toMatchObject({ changedRoles: 2, addedValues: 3 });
    expect(next.text.startsWith(`# 张三\r\n## 类型\r\n角色\n## ${heading}\r\nCUSTOM\n`)).toBe(true);
    const parsed = new LookupKeyDocument(next.text, 'markdown');
    expect(parsed.roles[0]!.role.lookupKeys_pinyin).toEqual(kind === 'pinyin' ? ['CUSTOM', 'zs'] : ['zs']);
    expect(parsed.roles[0]!.role.lookupKeys_romanized).toEqual(kind === 'romanized' ? ['CUSTOM', 'chang san'] : ['chang san']);
    expect(parsed.roles[1]!.role.lookupKeys_pinyin).toEqual(['ls']);
  });
  it('ignores fenced fake roles and leaves prose, comments, and code bytes intact', () => {
    const preamble = '````md\n# Fake\n## 类型\n角色\n```\n~~~\n````\n';
    const text = `${preamble}# 张三\n## type\n角色\n## aliases\n- 三哥，张三\n## 描述\n<!-- remain -->\n原始 🌙 段落\n`;
    const doc = new LookupKeyDocument(text, 'markdown');
    expect(doc.roles).toHaveLength(1);
    expect(doc.roles[0]!.role.aliases).toEqual(['三哥', '张三']);
    const next = doc.update(new Map([[doc.roles[0]!.id, { pinyin: ['zhang san'] }]]));
    expect(next.text.startsWith(text)).toBe(true);
    expect(new LookupKeyDocument(next.text, 'markdown').roles[0]!.role.lookupKeys_pinyin).toEqual(['zhang san']);
    expect(() => new LookupKeyDocument('# 张三\n## 类型\n角色\n```\nunfinished', 'markdown')).toThrow('未闭合代码块');
  });
  it('rejects malformed JSON5 rather than rebuilding a damaged source', () => {
    expect(() => new LookupKeyDocument('{roles:[', 'json5')).toThrow();
    expect(new LookupKeyDocument('# 普通正文\n不含角色字段', 'markdown').roles).toEqual([]);
  });
});
