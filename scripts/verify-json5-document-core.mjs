/** Build the actual Code document models as a standalone browser ESM and execute edits. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import JSON5 from 'json5';

const source = name => fileURLToPath(new URL(`../../andrea-novel-helper/src/compat-core/${name}.ts`, import.meta.url));
const entry = '\0json5-document-core-entry';
const result = await build({
  configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'warn',
  plugins: [{ name: 'json5-document-core',
    resolveId(id) { if (id === 'json5-document-core') return entry; },
    load(id) {
      if (id === entry) return [
        `export {RoleCardDocument} from ${JSON.stringify(source('roleCardDocument'))};`,
        `export {RelationshipDocument} from ${JSON.stringify(source('relationshipDocument'))};`,
        `export {TimelineDocument} from ${JSON.stringify(source('timelineDocument'))};`,
        `export {parseJson5DocumentTree} from ${JSON.stringify(source('json5SourceLocations'))};`,
        `export {roleDefinitionOffset} from ${JSON.stringify(source('roleDefinition'))};`,
        `export {updateRoleUuidText} from ${JSON.stringify(source('roleUuidText'))};`,
        `export {parseJsonRoleData} from ${JSON.stringify(source('jsonRoleParser'))};`,
      ].join('\n');
    },
  }],
  build: { write: false, copyPublicDir: false, minify: false, rollupOptions: {
    input: 'json5-document-core', preserveEntrySignatures: 'strict', output: { format: 'es' },
    onwarn(warning, warn) { if (warning.code === 'MISSING_EXPORT') throw new Error(warning.message); warn(warning); },
  } },
});
assert(!Array.isArray(result));
const chunks = result.output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1);
const chunk = chunks[0];
assert.equal(chunk.imports.length, 0); assert.equal(chunk.dynamicImports.length, 0);
assert(!/node:|\bprocess\.|\brequire\s*\(/.test(chunk.code));
const api = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`);

const sourceText = '\uFEFF// 📝 Code / 手机\r\n{roles:[{na\\u006de:\'安"娜\',description:"旧",future:{keep:0x0F,zero:-0,special:NaN,text:"\\v"}}],schema:1}\r\n';
assert.equal(api.parseJson5DocumentTree(sourceText).toString(), sourceText);
const role = new api.RoleCardDocument(sourceText), cards = role.cards;
assert.equal(role.update(cards), role);
cards[0].base.description = '手机"灵感';
const edited = role.update(cards);
assert.equal(edited.cards[0].id, cards[0].id);
assert.equal(JSON5.parse(edited.text).roles[0].description, '手机"灵感');
assert.equal(role.text, sourceText);
assert(edited.text.includes('na\\u006de:\'安"娜\''));
assert(edited.text.includes('future:{keep:0x0F,zero:-0,special:NaN,text:"\\v"}'));
assert(edited.text.startsWith('\uFEFF// 📝 Code / 手机\r\n')); assert(edited.text.endsWith('\r\n'));
assert.equal(api.roleDefinitionOffset('安"娜', 'roles.json5', edited.text), edited.text.indexOf('安"娜'));

const relationship = new api.RelationshipDocument('// 📝\r\n{nodes:[{id:"a",te\\u0078t:\'构"思\',extra:0x0F}],lines:[],future:"\\v"}\r\n');
const graph = relationship.data; graph.nodes[0].text = '手机"关系';
const graphText = relationship.update(graph).text;
assert.equal(JSON5.parse(graphText).nodes[0].text, '手机"关系');
assert(graphText.includes('te\\u0078t:')); assert(graphText.includes('extra:0x0F')); assert(graphText.includes('future:"\\v"'));

const timeline = new api.TimelineDocument('// 📝\r\n{events:[{id:"e",ti\\u0074le:\'构"思\',date:"2026-11-21",type:"main",group:"主线",description:"",extra:0x0F}],connections:[],future:"\\v"}\r\n');
const data = timeline.data; data.events[0].title = '手机"时间线';
const timelineText = timeline.update(data).text;
assert.equal(JSON5.parse(timelineText).events[0].title, '手机"时间线');
assert(timelineText.includes('ti\\u0074le:')); assert(timelineText.includes('extra:0x0F')); assert(timelineText.includes('future:"\\v"'));
assert.throws(() => role.update(cards, '[]'), /已修改/);
assert.throws(() => api.parseJson5DocumentTree('{broken'));
const identitySource = '// 📝\r\n{安娜:\'无关"文字\',旁注:"安娜",父:{子角色:{小宁:{na\\u006de:"",raw:0x0F}}}}\r\n';
const identified = api.updateRoleUuidText(identitySource, 'roles.ojson5', [{ name: '安娜', uuid: 'anna', type: '角色' }, { name: '小宁', uuid: 'ning', type: '角色' }]);
assert.deepEqual(api.parseJsonRoleData(JSON5.parse(identified), '角色').map(role => [role.name, role.uuid]), [['安娜', 'anna'], ['旁注', undefined], ['父', undefined], ['小宁', 'ning']]);
assert(identified.includes('旁注:"安娜"')); assert(identified.includes('na\\u006de:""')); assert(identified.includes('raw:0x0F'));
assert.equal(api.updateRoleUuidText(identified, 'roles.ojson5', [{ name: '安娜', uuid: 'anna', type: '角色' }]), identified);
const mapped = new api.RoleCardDocument(identitySource), mappedCards = mapped.cards;
assert.deepEqual(mappedCards.map(card => card.base.name), ['安娜', '旁注', '父', '小宁']);
mappedCards[0].base.description = '手机记录'; mappedCards[3].base.description = '回家继续';
const mappedText = mapped.update(mappedCards).text;
assert.deepEqual(new api.RoleCardDocument(mappedText).cards.map(card => card.base.name), api.parseJsonRoleData(JSON5.parse(mappedText), '角色').map(role => role.name));
assert(mappedText.includes('旁注:"安娜"')); assert(mappedText.includes('na\\u006de:""')); assert(mappedText.includes('raw:0x0F'));
console.log('Actual Code role / relationship / timeline models bundled without Node imports; concrete JSON5 tokens, literal edits, source locations, stable IDs, stale-source rejection and malformed-input protection verified.');
console.log('Actual Code role loader and UUID writer share root selection; dictionary keys, nested name fallback and untouched literals verified.');
console.log('Actual Code cards keep loader names after unrelated edits to scalar root mappings and nested empty names.');
