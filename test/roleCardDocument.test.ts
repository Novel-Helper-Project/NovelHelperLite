import { describe, expect, it } from 'vitest';
import JSON5 from 'json5';
import { RoleCardDocument } from '@anh/compat-core/role-card-document';
import { cloneRoleValue } from '@anh/compat-core/role-card-model';

describe('Code-owned role document sessions', () => {
  it('keeps root dictionary keys and nested empty-name fallbacks through an unrelated edit', () => {
    const source = '// 📝\r\n{安娜:\'无关"文字\',旁注:"安娜",父:{子角色:{小宁:{na\\u006de:"",raw:0x0F}}},隐藏:{name:null}}\r\n';
    const session = new RoleCardDocument(source), cards = session.cards;
    expect(cards.map(card => card.base.name)).toEqual(['安娜', '旁注', '父', '小宁']);
    expect(session.update(cards)).toBe(session);
    cards[0]!.base.description = '手机记录'; cards[3]!.base.description = '回家继续';
    const next = session.update(cards);
    expect(next.cards.map(card => card.id)).toEqual(cards.map(card => card.id));
    expect(new RoleCardDocument(next.text).cards.map(card => card.base.name)).toEqual(['安娜', '旁注', '父', '小宁']);
    expect(next.text).toContain('旁注:"安娜"'); expect(next.text).toContain('na\\u006de:""');
    expect(next.text).toContain('raw:0x0F'); expect(next.text).toContain('隐藏:{name:null}');
    expect(session.text).toBe(source);
  });
  it('preserves exact no-op text and isolates the public models', () => {
    const text =
      '\uFEFF// library\r\n{roles: [{name:"甲", data: [null, {v: NaN}, Infinity]}], schema: 2}\r\n';
    const session = new RoleCardDocument(text);
    expect(session.update(session.cards)).toBe(session);
    const cards = session.cards;
    cards[0]!.base.name = '乙';
    expect(session.cards[0]!.base.name).toBe('甲');
    expect(cloneRoleValue({ n: NaN, i: Infinity, z: -0 })).toEqual({ n: NaN, i: Infinity, z: -0 });
  });
  it('edits duplicate-name nested nodes by structural identity, preserving metadata and comments', () => {
    const text =
      '// library\r\n{schema:{version:2}, characters:[{name:"甲",children:[{name:"甲", data:[1,{alive:false},null], /* keep */ priority:9}]}]}\r\n';
    const session = new RoleCardDocument(text),
      cards = session.cards;
    expect(cards).toHaveLength(2);
    cards[1]!.base.priority = 0;
    const next = session.update(cards);
    const data = JSON5.parse(next.text);
    expect(data.schema).toEqual({ version: 2 });
    expect(data.characters[0]).toEqual({
      name: '甲',
      children: [{ name: '甲', data: [1, { alive: false }, null], priority: 0 }],
    });
    expect(next.text).toContain('/* keep */');
    expect(next.text).toContain('// library\r\n');
    expect(next.cards.map((c) => c.id)).toEqual(cards.map((c) => c.id));
    expect(session.text).toBe(text);
  });
  it('keeps original synonyms, values and style precedence during unrelated edits', () => {
    const session = new RoleCardDocument(
      '[{名称:"甲", 类型:"主角", 别名:"一,二", 分词过滤:false, fixs:["替换"], bold:true, style:{bold:false,vendor:{x:1}}, data:{n:Infinity}, empty:null}]',
    );
    const cards = session.cards;
    cards[0]!.base.description = '';
    const next = session.update(cards),
      raw = JSON5.parse(next.text)[0];
    expect(raw).toMatchObject({
      名称: '甲',
      类型: '主角',
      别名: '一,二',
      分词过滤: false,
      fixs: ['替换'],
      bold: true,
      style: { bold: false, vendor: { x: 1 } },
      data: { n: Infinity },
      empty: null,
      description: '',
    });
    expect(raw).not.toHaveProperty('name');
    expect(raw).not.toHaveProperty('type');
    const edit = next.cards;
    edit[0]!.base.name = '乙';
    edit[0]!.base.wordSegmentFilter = true;
    expect(JSON5.parse(next.update(edit).text)[0]).toMatchObject({ 名称: '乙', 分词过滤: true });
  });
  it('retains complex types, supports null, deletion and explicit false', () => {
    const session = new RoleCardDocument(
        '[{name:"甲", zero:0, empty:null, data:[{x:1}], wordSegmentFilter:true, regex:"保留"}]',
      ),
      cards = session.cards;
    cards[0]!.custom!.data = [null, { y: false }];
    cards[0]!.custom!.zero = null;
    delete cards[0]!.custom!.empty;
    cards[0]!.base.wordSegmentFilter = false;
    const raw = JSON5.parse(session.update(cards).text)[0];
    expect(raw).toEqual({
      name: '甲',
      zero: null,
      data: [null, { y: false }],
      wordSegmentFilter: false,
      regex: '保留',
    });
  });
  it('never materializes defaults or inherited fields on another edit', () => {
    const session = new RoleCardDocument('{name:"父",children:{子:{data:1}}}'),
      cards = session.cards;
    cards[1]!.custom!.data = 2;
    expect(JSON5.parse(session.update(cards).text)).toEqual({
      name: '父',
      children: { 子: { data: 2 } },
    });
  });
  it('retains IDs after deletion and addition and refuses implicit subtree loss', () => {
    const session = new RoleCardDocument(
      '{roles:[{name:"甲"},{name:"父",children:[{name:"子"}]}],schema:1}',
    );
    const cards = session.cards;
    expect(() => session.update([cards[0]!, cards[2]!])).toThrow('子角色');
    const next = session.update([
      cards[1]!,
      cards[2]!,
      { id: 'new', base: { name: '新', type: '配角' } },
    ]);
    expect(next.cards.map((c) => c.id)).toEqual([cards[1]!.id, cards[2]!.id, 'new']);
    expect(JSON5.parse(next.text).schema).toBe(1);
    expect(() => session.update(cards, '[]')).toThrow('已修改');
    expect(() => session.update([cards[0]!, cards[0]!])).toThrow('标识');
  });
  it('updates dictionary names without renaming keys and rejects conflicting new keys', () => {
    const session = new RoleCardDocument('{甲:{data:1},乙:{name:"乙"}}'),
      cards = session.cards;
    cards[0]!.base.name = '改名';
    expect(JSON5.parse(session.update(cards).text)).toEqual({
      甲: { data: 1, name: '改名' },
      乙: { name: '乙' },
    });
    expect(() =>
      session.update([...session.cards, { id: 'new', base: { name: '甲', type: '配角' } }]),
    ).toThrow('冲突');
  });
  it('preserves unknown style attributes while editing only one style field', () => {
    const session = new RoleCardDocument(
        '[{name:"甲",bold:true,style:{bold:false,color:"red",vendor:{x:1}}}]',
      ),
      cards = session.cards;
    cards[0]!.base.style!.bold = true;
    const next = session.update(cards);
    expect(JSON5.parse(next.text)[0]).toEqual({
      name: '甲',
      bold: true,
      style: { bold: true, color: 'red', vendor: { x: 1 } },
    });
    const edit = next.cards;
    edit[0]!.base.color = 'blue';
    const color = next.update(edit);
    expect(JSON5.parse(color.text)[0].style.color).toBe('blue');
    const unrelated = cloneRoleValue(edit);
    unrelated[0]!.base.description = '其他';
    expect(JSON5.parse(color.update(unrelated).text)[0].style.color).toBe('blue');
  });
  it('edits the effective color with legacy mirrors and preserves unrelated numeric literals', () => {
    const session = new RoleCardDocument(
        '[{name:"甲",颜色:"red",style:{color:"blue"},hex:0x0F,special:[NaN,-Infinity,-0]}]',
      ),
      cards = session.cards;
    expect(cards[0]!.base.color).toBe('blue');
    cards[0]!.base.color = 'green';
    const next = session.update(cards),
      raw = JSON5.parse(next.text)[0];
    expect(raw.颜色).toBe('green');
    expect(raw.style.color).toBe('green');
    expect(next.text).toContain('hex:0x0F');
    expect(next.text).toContain('special:[NaN,-Infinity,-0]');
  });
  it('retains scalar role IDs after shifts and preserves comments across structural deletions', () => {
    const session = new RoleCardDocument(
      '[/*a*/"甲",/*b*/"乙",{name:"丙",children:{valid:"子",ignored:42}}]',
    );
    const cards = session.cards;
    expect(cards.map((card) => card.base.name)).toEqual(['甲', '乙', '丙', '子']);
    const next = session.update(cards.slice(1));
    expect(next.cards.map((card) => card.id)).toEqual(cards.slice(1).map((card) => card.id));
    expect(next.text).toContain('/*a*/');
    expect(next.text).toContain('/*b*/');
    const edited = next.cards;
    edited[0]!.base.description = '描述';
    expect(JSON5.parse(next.update(edited).text)[0]).toEqual({ name: '乙', description: '描述' });
  });
  it.each([
    '[/*one*/{name:"甲"},/*two*/{name:"乙"},/*three*/{name:"丙"},]',
    '{characters:[\r\n// one\r\n{name:"甲"},\r\n// two\r\n{name:"乙"},\r\n// three\r\n{name:"丙"}\r\n],metadata:{v:1}}',
  ])('keeps every surrounding comment across array removals and appended nodes: %s', (source) => {
    for (const keep of [[], [0], [1], [2], [0, 2], [1, 2]]) {
      const session = new RoleCardDocument(source),
        cards = session.cards;
      const selected = keep.map((index) => cards[index]!);
      const next = session.update([
        ...selected,
        { id: 'new', base: { name: '新', type: '主角' }, custom: { special: NaN } },
      ]);
      const parsed = JSON5.parse(next.text),
        rows = Array.isArray(parsed) ? parsed : parsed.characters;
      expect(rows.map((row: { name: string }) => row.name)).toEqual([
        ...selected.map((card) => card.base.name),
        '新',
      ]);
      expect(Number.isNaN(rows.at(-1).special)).toBe(true);
      for (const comment of source.match(/\/\*.*?\*\/|\/\/[^\r\n]*/g) ?? [])
        expect(next.text).toContain(comment);
      if (!Array.isArray(parsed)) expect(parsed.metadata).toEqual({ v: 1 });
    }
  });
});
