import { mkdtemp, mkdir, readFile, readdir, stat, writeFile, copyFile, rm } from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Liquid } from 'liquidjs';
import { createTypstRenderService, type TypstRenderPlatform, discoverTypstTemplates, resolveTypstTemplatePath, type TemplatePack, buildTypstDocumentContext } from '@anh/compat-core/typst';
import type { TypstRendererInput, TypstTemplateMode } from '@anh/compat-core';
vi.mock('vscode', () => ({}));

const originals = fileURLToPath(new URL('../../andrea-novel-helper/templates/typst', import.meta.url));
const temporary: string[] = [];
afterEach(async () => { await Promise.all(temporary.splice(0).map(value => rm(value, {recursive:true,force:true}))); });
const files = {
  exists: async (value: string) => { try { await stat(value); return true; } catch { return false; } },
  isFile: async (value: string) => { try { return (await stat(value)).isFile(); } catch { return false; } },
  isDirectory: async (value: string) => { try { return (await stat(value)).isDirectory(); } catch { return false; } },
  readText: (value: string) => readFile(value, 'utf8'), names: (value: string) => readdir(value),
  mkdir: async (value: string) => { await mkdir(value, {recursive:true}); }, copy: (a: string,b: string) => copyFile(a,b),
};
async function directory() { const value = await mkdtemp(path.join(tmpdir(),'anh-typst-')); temporary.push(value); return value; }
function fixture(packs: TemplatePack[] = []) {
  const events: string[] = [], logs: string[] = [];
  const platform: TypstRenderPlatform = {
    path, files, resolveTemplate: name => packs.find(pack => pack.name === name) ?? null,
    createEngine: root => new Liquid({root,extname:'.liquid'}), defaultRenderer: () => 'internal', renderer: () => undefined,
    renderRegistered: vi.fn(() => Promise.resolve(undefined)), emit: name => { events.push(name); return Promise.resolve([]); },
    inlineOptions: () => ({renderWikilinks:true,tagRenderMode:'hidden'}),
  };
  const service = createTypstRenderService(platform);
  return { service, platform, events, logs, log: {appendLine: (value: string) => logs.push(value)} };
}
function context(titleSource: 'preview' | 'h1' | 'none' = 'preview') {
  return buildTypstDocumentContext('&Def title = 原工程标题\n&Def custom = 保留字段\n# 第一章\n\n**粗体** [[北城|城市]] #标签\n\n@安娜 [清晨]: 早安\n> @贝拉: 引用\n\n- 甲\n- 乙\n\n<!-- 隐藏注释 -->\n%% 不应导出 %%\n',
    {filename:'正文',docDir:'/book',autoTime:'固定时间',titleSource,inline:{renderWikilinks:true,tagRenderMode:'hidden'}});
}

describe('Code-owned Typst template/render pipeline', () => {
  it('discovers and renders all five original repository templates without converting their format', async () => {
    const packs = await discoverTypstTemplates([originals],files,path);
    expect(packs.map(value => value.name).sort()).toEqual(['article-card','forum-thread','sample','sample-single','title-only']);
    const f=fixture(packs);
    for (const pack of packs) {
      const text=await f.service.renderFromTemplate(pack.name,'/missing',context(),f.log);
      expect(text,pack.name).toContain('原工程标题');
      expect(text,pack.name).not.toMatch(/---\s*meta\s*---|{%|{{|隐藏注释|不应导出/);
    }
    expect(f.logs.filter(value=>value.startsWith('render error:'))).toEqual([]);
    expect(context().meta).toMatchObject({def_custom:'保留字段',filename:'正文',doc_dir:'/book',auto_time:'固定时间'});
    expect(context().blocks).toContainEqual(expect.objectContaining({type:'dialog',user:'安娜',quotes:[{level:1,user:'贝拉',text:'引用'}]}));
  });
  it('uses external overrides and skips invalid packages while supporting directory/inline-meta packs', async () => {
    const external=await directory();
    await mkdir(path.join(external,'override')); await writeFile(path.join(external,'override/template.json'),JSON.stringify({name:'sample',entry:'custom.typ.liquid'}));
    await writeFile(path.join(external,'override/custom.typ.liquid'),'external {{ meta.title }}');
    await mkdir(path.join(external,'broken')); await writeFile(path.join(external,'broken/template.json'),'{invalid');
    await writeFile(path.join(external,'standalone.typ.liquid'),'--- meta ---\n{"name":"inline"}\n--- end ---\n--- part: prelude ---\nPRE\n--- part: entry ---\n{{ meta.title }}');
    const packs=await discoverTypstTemplates([originals,external],files,path),f=fixture(packs);
    expect(packs.find(value=>value.name==='sample')?.root).toBe(path.join(external,'override'));
    expect(packs.some(value=>value.name==='broken')).toBe(false);
    expect(await f.service.renderFromTemplate('sample','',context())).toBe('external 原工程标题');
    expect(await f.service.renderFromTemplate('inline','',context())).toBe('PRE\n\n原工程标题');
  });
  it('renders package includes and the original fallback package, single-file and source lookup paths', async () => {
    const root=await directory(); await mkdir(path.join(root,'pkg'));
    await writeFile(path.join(root,'pkg/template.json'),' {"entry":"entry.typ.liquid"}');
    await writeFile(path.join(root,'pkg/entry.typ.liquid'),"{% include 'pkg/part' %}:{{ meta.title }}");
    await writeFile(path.join(root,'pkg/part.liquid'),'PART');
    const f=fixture();
    expect(await f.service.renderFromTemplate('pkg',root,context())).toBe('PART:原工程标题');
    expect(await f.service.readTemplateSource('pkg',root)).toContain("include 'pkg/part'");
    await writeFile(path.join(root,'single.typ.liquid'),'--- meta ---\n{}\n--- end ---\n--- part: head ---\nPRE\n--- part: entry ---\nENTRY');
    expect(await f.service.renderFromTemplate('single.typ.liquid',root,context())).toBe('PRE\n\nENTRY');
    expect(await f.service.readTemplateSource('single.typ.liquid',root)).toContain('--- meta ---');
    await mkdir(path.join(root,'singlepkg')); await writeFile(path.join(root,'singlepkg/template.json'),'{"singleFile":true,"entry":"one.typ.liquid"}');
    await writeFile(path.join(root,'singlepkg/one.typ.liquid'),'ONE');
    expect(await f.service.renderFromTemplate('singlepkg',root,context())).toBe('ONE');
  });
  it.each<TypstTemplateMode>(['none','source','post-process'])('passes the original %s renderer input and applies ordered after hooks', async mode => {
    const packs=await discoverTypstTemplates([originals],files,path),f=fixture(packs);
    f.platform.defaultRenderer=()=> 'custom'; f.platform.renderer=()=>({templateMode:mode});
    const inputs:TypstRendererInput[]=[];
    f.platform.renderRegistered=input=>{inputs.push(input);f.events.push('renderer');return Promise.resolve('SCRIPT');};
    f.platform.emit=name=>{f.events.push(name);return Promise.resolve(name==='afterTypstRender'?['first',{typContent:'final'}]:[]);};
    expect(await f.service.renderFromTemplate('sample','/fallback',context())).toBe('final');
    expect(f.events).toEqual(['beforeTypstRender','renderer','afterTypstRender']);
    expect(inputs[0]).toMatchObject({templateName:'sample',fallbackTemplatesDir:'/fallback',renderContext:context()});
    if(mode==='none')expect(inputs[0]).not.toHaveProperty('liquidOutput');
    if(mode==='source')expect(inputs[0]?.templateSource).toContain('{% for b in blocks %}');
    if(mode==='post-process')expect(inputs[0]?.liquidOutput).toContain('原工程标题');
  });
  it('falls back to Liquid for unavailable/undefined script results and logs invalid or missing templates', async () => {
    const packs=await discoverTypstTemplates([originals],files,path),f=fixture(packs);
    f.platform.defaultRenderer=()=> 'custom';f.platform.renderer=()=>({templateMode:'none'});
    expect(await f.service.renderFromTemplate('sample','',context())).toContain('原工程标题');
    const root=await directory();await writeFile(path.join(root,'bad.typ.liquid'),'{% unknown_tag %}');
    expect(await f.service.renderFromTemplate('bad.typ.liquid',root,context(),f.log)).toBe('');
    expect(f.logs.some(value=>value.startsWith('render error:'))).toBe(true);
    expect(await f.service.renderFromTemplate('absent',root,context(),f.log)).toBe('');
    expect(f.logs.at(-1)).toContain('template not found');
  });
  it('awaits image lookup/copy and applies the original inline/forum filters', async () => {
    const root=await directory();await mkdir(path.join(root,'images'));
    await writeFile(path.join(root,'images/picture.svg'),'<svg>原图</svg>');
    const template=path.join(root,'filters.typ.liquid');
    await writeFile(template,"{{ '**粗体** [[北城|城市]] #标签 @安娜' | md2typst | forum }}\n{{ 'picture.svg' | imgpath: meta.doc_dir, meta.assets_dir }}\n{{ 'https://example.com/a.png' | imgpath: meta.doc_dir }}");
    const f=fixture(),ctx={meta:{doc_dir:root,assets_dir:path.join(root,'build/assets')}};
    const output=await f.service.renderFromTemplate('filters.typ.liquid',root,ctx);
    expect(output).toContain('#text(lang: "zh", weight: "bold")[粗体] 城市');
    expect(output).toContain('fill: rgb(37, 99, 235))[\\@安娜]');
    expect(output).toContain('./assets/picture.svg');expect(output).toContain('https://example.com/a.png');
    expect(await readFile(path.join(root,'build/assets/picture.svg'),'utf8')).toBe('<svg>原图</svg>');
  });
  it('shares title/metadata and workspace placeholder rules across source, export and preview', () => {
    const options={filename:'file',docDir:'/book',autoTime:'now'};
    expect(buildTypstDocumentContext('## 二级\n# 一级', {...options,titleSource:'h1'}).meta.title).toBe('一级');
    expect(buildTypstDocumentContext('## 二级\n# 一级', {...options,titleSource:'any'}).meta.title).toBe('二级');
    expect(buildTypstDocumentContext('# 一级', {...options,titleSource:'file'}).meta.title).toBe('file');
    expect(buildTypstDocumentContext('# 一级', {...options,titleSource:'none'}).meta.title).toBe('');
    expect(buildTypstDocumentContext('&Def Title = 定义\n# 一级', {...options,titleSource:'none'}).meta.title).toBe('定义');
    expect(resolveTypstTemplatePath('${workspaceFolder}/templates/typst','/book','unused',path.posix)).toBe('/book/templates/typst');
    expect(resolveTypstTemplatePath('custom','C:\\book','unused',path.win32)).toBe('C:\\book\\custom');
  });
});
