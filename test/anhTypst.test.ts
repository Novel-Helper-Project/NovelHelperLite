import { mkdtemp, mkdir, readFile, readdir, stat, writeFile, rm } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import { AnhScriptController } from '../src/anh/scriptController';
import { ScriptSandbox } from '../src/anh/scriptSandbox';
import type { ScriptOperation, ScriptSource } from '../src/anh/scriptProtocol';

const control=vi.hoisted(()=>({
  store:{state:{rootEntry:{} as object,workspaceId:'test'}}, root:'', settings:new Map<string,unknown>(),
  commands:new Map<string,(...args:unknown[])=>unknown>(), doc:undefined as vscode.TextDocument|undefined,
  documents:[] as vscode.TextDocument[],
  pick:vi.fn(), open:vi.fn(), show:vi.fn(), output:vi.fn(), beforeRead:undefined as ((file:string)=>Promise<void>)|undefined,
  reads:[] as string[], writes:[] as string[],
  watchers: [] as { created: vscode.EventEmitter<vscode.Uri>; changed: vscode.EventEmitter<vscode.Uri>; deleted: vscode.EventEmitter<vscode.Uri>; disposed: boolean; pattern: vscode.GlobPattern }[],
  config: undefined as vscode.EventEmitter<vscode.ConfigurationChangeEvent> | undefined,
}));
vi.mock('src/stores/workspace',()=>({useWorkspaceStore:()=>control.store}));
vi.mock('src/services/codeApi',async()=>{
  const {URI}=await import('monaco-editor/esm/vs/base/common/uri.js');
  const {Disposable,EventEmitter}=await import('@anh/compat-core');
  const scoped=(uri:vscode.Uri)=>{
    const target=resolve(uri.fsPath), rel=relative(control.root,target);
    if(uri.scheme!=='file'||rel==='..'||rel.startsWith('..\\')||rel.startsWith('../')||isAbsolute(rel))throw Object.assign(new Error('outside workspace'),{code:'NoPermissions'});
    return target;
  };
  const found=async<T>(work:()=>Promise<T>)=>{
    try{return await work();}catch(error){if((error as {code?:string}).code==='ENOENT')throw Object.assign(new Error('missing'),{code:'FileNotFound'});throw error;}
  };
  return{Uri:URI,RelativePattern: class { constructor(readonly baseUri:vscode.Uri,readonly pattern:string){} },Disposable,EventEmitter,FileChangeType:{Changed:1,Created:2,Deleted:3},FileType:{File:1,Directory:2},FileSystemError:{FileNotFound:()=>Object.assign(new Error('missing'),{code:'FileNotFound'})},ViewColumn:{Beside:-2},
    workspace:{get workspaceFolders(){return[{uri:URI.file(control.root),name:'book',index:0}];},
      onDidChangeConfiguration:(callback:(event:vscode.ConfigurationChangeEvent)=>void)=>{
        control.config??=new EventEmitter<vscode.ConfigurationChangeEvent>();return control.config.event(callback);
      },
      createFileSystemWatcher:(pattern:vscode.GlobPattern)=>{
        const item={created:new EventEmitter<vscode.Uri>(),changed:new EventEmitter<vscode.Uri>(),deleted:new EventEmitter<vscode.Uri>(),disposed:false,pattern};control.watchers.push(item);
        return{onDidCreate:item.created.event,onDidChange:item.changed.event,onDidDelete:item.deleted.event,
          dispose(){item.disposed=true;item.created.dispose();item.changed.dispose();item.deleted.dispose();}};
      },
      getConfiguration:(section:string)=>({get:(key:string,fallback:unknown)=>control.settings.get(section+'.'+key)??fallback}),
      fs:{
        stat:(uri:vscode.Uri)=>found(async()=>{const value=await stat(scoped(uri));return{type:value.isDirectory()?2:1,size:value.size};}),
        readDirectory:(uri:vscode.Uri)=>found(async()=>{const entries=await readdir(scoped(uri),{withFileTypes:true});return entries.map(entry=>[entry.name,entry.isDirectory()?2:1]);}),
        readFile:(uri:vscode.Uri)=>found(async()=>{const file=scoped(uri);control.reads.push(file);await control.beforeRead?.(file);return readFile(file);}),
        createDirectory:async(uri:vscode.Uri)=>{control.writes.push(scoped(uri));await mkdir(scoped(uri),{recursive:true});},
        writeFile:async(uri:vscode.Uri,bytes:Uint8Array)=>{control.writes.push(scoped(uri));await writeFile(scoped(uri),bytes);},
      },registerFileSystemProvider:()=>new Disposable(()=>{}),get textDocuments(){return control.documents;},openTextDocument:control.open},
    window:{get activeTextEditor(){return control.doc?{document:control.doc}:undefined;},showQuickPick:control.pick,showTextDocument:control.show,
      showInformationMessage:vi.fn(),createOutputChannel:()=>({appendLine:control.output,dispose:vi.fn()})},
    commands:{registerCommand:(name:string,handler:(...args:unknown[])=>unknown)=>{control.commands.set(name,handler);return new Disposable(()=>control.commands.delete(name));}},
  };
});
import { registerAnhTypst } from '../src/anh/typst';
import { Uri } from '../src/services/codeApi';
let wasm:QuickJSWASMModule;
beforeAll(async()=>{wasm=await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);});
const contexts:vscode.ExtensionContext[]=[],controllers:AnhScriptController[]=[];
beforeEach(async()=>{
  control.root=await mkdtemp(join(tmpdir(),'anh-lite-typst-'));control.store.state.rootEntry={};control.store.state.workspaceId='test';
  control.watchers=[];control.config?.dispose();control.config=undefined;
  control.settings.clear();control.commands.clear();control.documents=[];control.pick.mockReset();control.open.mockReset();control.show.mockReset();control.output.mockReset();control.reads=[];control.writes=[];control.beforeRead=undefined;
  control.doc={uri:Uri.file(join(control.root,'正文.md')),fileName:join(control.root,'正文.md'),languageId:'markdown',version:1,isClosed:false,getText:()=> '# 原正文\n\n**手机灵感** [[北城|城市]]'} as vscode.TextDocument;
  control.open.mockImplementation((options:{content:string})=>Promise.resolve({getText:()=>options.content}));control.show.mockResolvedValue({});
  await writeFile(join(control.root,'正文.md'),control.doc.getText());
});
afterEach(async()=>{contexts.splice(0).forEach(ctx=>[...ctx.subscriptions].reverse().forEach(item=>item.dispose()));controllers.splice(0).forEach(item=>item.dispose());await rm(control.root,{recursive:true,force:true});});
async function fixture(sources:ScriptSource[]=[]){
  const root=control.store.state.rootEntry,id=control.store.state.workspaceId;
  const controller=new AnhScriptController({valid:()=>root===control.store.state.rootEntry&&id===control.store.state.workspaceId,
    readSources:()=>Promise.resolve(sources),context:()=>({activeDoc:{name:'正文.md'}}),output:()=>{},warning:()=>{},defaultProcessor:()=> 'internal',
    defaultRenderer:()=>control.settings.get('andrea.typst.defaultRenderer') as string ?? 'internal'},output=>{
      let sandbox:ScriptSandbox|undefined;
      return{request<T>(operation:ScriptOperation):Promise<T>{try{if(operation.type==='init'){sandbox=new ScriptSandbox(wasm,operation.sources,output);return Promise.resolve(undefined as T);}return Promise.resolve(sandbox!.execute(operation)as T);}catch(error){return Promise.reject(error instanceof Error?error:new Error(String(error)));}},dispose(){sandbox?.dispose();}};
    });
  controllers.push(controller);await controller.reload();
  const context={extensionUri:Uri.parse('anh-extension://typst-test/'),subscriptions:[]}as unknown as vscode.ExtensionContext;contexts.push(context);
  const host=registerAnhTypst(context,controller);return{host,controller,context};
}

describe('ANH Typst on Lite workspace and original script runtime',()=>{
  it('generates the Code memory resource and refuses to replace its unsaved changes',async()=>{
    const {host}=await fixture();
    control.pick.mockResolvedValueOnce({value:'sample'}).mockResolvedValueOnce({value:'h1'}).mockResolvedValueOnce({value:'sample'}).mockResolvedValueOnce({value:'h1'});
    control.open.mockImplementation((uri:vscode.Uri)=>{
      const document={uri,languageId:'typst',isDirty:false,getText:()=>new TextDecoder().decode(host.memory.readFile(uri))} as vscode.TextDocument;
      control.documents.push(document);return Promise.resolve(document);
    });
    const generated=await control.commands.get('andrea.typst.generateMemorySource')!() as vscode.TextDocument;
    expect(generated.uri.scheme).toBe('andrea-typst');expect(generated.getText()).toContain('#heading(level: 1, [原正文])');
    expect(control.show).toHaveBeenLastCalledWith(generated,{viewColumn:-2,preview:false});expect(control.writes).toEqual([]);
    Object.assign(generated,{isDirty:true});const before=host.memory.readFile(generated.uri);
    await expect(control.commands.get('andrea.typst.generateMemorySource')!()).rejects.toThrow(/未保存修改/);
    expect(host.memory.readFile(generated.uri)).toEqual(before);expect(control.open).toHaveBeenCalledOnce();
  });
  it('loads bundled Code templates, runs the standard command, and leaves project files unchanged',async()=>{
    const {host}=await fixture();
    control.settings.set('andrea.typst.templatesDir','${workspaceFolder}/templates/typst');
    await host.refresh();
    expect(await host.renderFromTemplate('sample',host.templatesDir(),{meta:{title:'check'},blocks:[]}),JSON.stringify(control.output.mock.calls)).not.toBe('');
    control.pick.mockResolvedValueOnce({value:'sample'}).mockResolvedValueOnce({value:'h1'});
    await control.commands.get('andrea.typst.generateSource')!();
    expect(host.templates()).toHaveLength(5);expect(relative(control.root,host.templatesDir())).toBe(join('templates','typst'));
    expect(control.open).toHaveBeenCalledWith({language:'typst',content:expect.stringContaining('#heading(level: 1, [原正文])')});
    expect(control.open.mock.calls[0]?.[0].content).toContain('#text(lang: "zh", weight: "bold")[手机灵感] 城市');
    expect(control.show).toHaveBeenCalledWith(expect.anything(),{viewColumn:-2,preview:false});
    expect(control.writes).toEqual([]);expect(await readFile(join(control.root,'正文.md'),'utf8')).toBe(control.doc!.getText());
  });
  it('reads original workspace override/includes and preserves unknown &Def fields in the render context',async()=>{
    const directory=join(control.root,'novel-helper/templates/typst/custom');await mkdir(directory,{recursive:true});
    await writeFile(join(directory,'template.json'),'{"name":"sample","entry":"entry.typ.liquid"}');
    await writeFile(join(directory,'entry.typ.liquid'),"{% include 'custom/part' %} {{ meta.def_custom }}");await writeFile(join(directory,'part.liquid'),'原模板片段');
    const {host}=await fixture();await host.refresh();
    const result=await host.renderFromTemplate('sample',host.templatesDir(),{meta:{def_custom:'原字段'},blocks:[]});
    expect(result).toBe('原模板片段 原字段');expect(control.reads.map(file=>relative(control.root,file))).toContain(relative(control.root,join(directory,'part.liquid')));
    expect(control.writes).toEqual([]);
  });
  it('connects Code original script renderer and afterTypstRender hook through the real QuickJS bridge',async()=>{
    const source=await readFile(new URL('../../andrea-novel-helper/novel-helper/scripts/ui-type-tests/04-hybrid-typst-renderer.js',import.meta.url),'utf8');
    control.settings.set('andrea.typst.defaultRenderer','sample.minimal.typst');
    const {host}=await fixture([{path:'04-hybrid-typst-renderer.js',code:source},{path:'after.js',code:"export function activate(ctx){ctx.hooks.on('afterTypstRender',({typContent})=>({typContent:typContent+'\\n// after hook'}));}"}]);
    await host.refresh();
    const result=await host.renderFromTemplate('unavailable',host.templatesDir(),{project:{name:'手机写作'}});
    expect(result).toContain('= 手机写作');expect(result).toContain('// after hook');
    expect(control.reads).toEqual([]);expect(control.writes).toEqual([]);
  });
  it('stops after cancellation, source edits, or disposal without publishing a generated editor',async()=>{
    await fixture();control.pick.mockResolvedValueOnce(undefined);
    await control.commands.get('andrea.typst.generateSource')!();expect(control.open).not.toHaveBeenCalled();
    control.pick.mockResolvedValueOnce({value:'sample'}).mockImplementationOnce(()=>{Object.assign(control.doc!,{version:2});return Promise.resolve({value:'h1'});});
    await expect(control.commands.get('andrea.typst.generateSource')!()).rejects.toThrow(/正文已变化/);expect(control.open).not.toHaveBeenCalled();
  });
  it('rejects reads outside the workspace and discards delayed template results after switching projects',async()=>{
    const directory=join(control.root,'novel-helper/templates/typst/custom');await mkdir(directory,{recursive:true});
    await writeFile(join(directory,'template.json'),'{"name":"custom","entry":"entry.typ.liquid"}');await writeFile(join(directory,'entry.typ.liquid'),'old project');
    const {host}=await fixture();await host.refresh();
    let finish:(()=>void)|undefined,started:(()=>void)|undefined;
    const reading=new Promise<void>(resolve=>{started=resolve;});
    control.beforeRead=async file=>{if(file.toLowerCase()===join(directory,'entry.typ.liquid').toLowerCase()){started!();await new Promise<void>(resolve=>{finish=resolve;});}};
    const pending=host.renderFromTemplate('custom',host.templatesDir(),{}),failure=expect(pending).rejects.toThrow(/工作区已切换|workspace changed/);
    await reading;control.store.state.workspaceId='next';finish!();await failure;
    expect(control.open).not.toHaveBeenCalled();
    control.store.state.workspaceId='test';control.beforeRead=undefined;control.settings.set('andrea.typst.externalTemplatesDir',join(control.root,'..','outside'));
    await expect(host.refresh()).rejects.toThrow(/outside workspace/);
    expect(control.reads.every(file=>file.toLowerCase().startsWith(control.root.toLowerCase()))).toBe(true);
  });
  it('removes commands and refuses API calls after the owning extension is disposed',async()=>{
    const {host,context}=await fixture();[...context.subscriptions].reverse().forEach(item=>item.dispose());
    expect(control.commands.has('andrea.typst.generateSource')).toBe(false);
    await expect(host.refresh()).rejects.toThrow(/已卸载/);await expect(host.renderFromTemplate('sample','',{})).rejects.toThrow(/已卸载/);
  });
  it('refreshes external template discovery after disk events and rebinds Code configuration paths',async()=>{
    const {host}=await fixture();await host.refresh();
    const directory=join(control.root,'novel-helper/templates/typst/from-phone');await mkdir(directory,{recursive:true});
    await writeFile(join(directory,'template.json'),'{"name":"from-phone","entry":"entry.typ.liquid"}');await writeFile(join(directory,'entry.typ.liquid'),'phone template');
    control.watchers[0]!.created.fire(Uri.file(join(directory,'template.json')));
    await vi.waitFor(()=>expect(host.templates().some(pack=>pack.name==='from-phone')).toBe(true));
    expect(await host.renderFromTemplate('from-phone',host.templatesDir(),{})).toBe('phone template');
    const second=join(control.root,'custom-templates');await mkdir(second,{recursive:true});await writeFile(join(second,'extra.typ.liquid'),'// @name: from-code\ncode template');
    control.settings.set('andrea.typst.externalTemplatesDir','custom-templates');
    control.config!.fire({affectsConfiguration:key=>key==='andrea.typst.externalTemplatesDir'});
    await vi.waitFor(()=>expect(host.templates().some(pack=>pack.name==='from-phone')).toBe(false));
    expect(control.watchers[0]!.disposed).toBe(true);
    expect((control.watchers[1]!.pattern as vscode.RelativePattern).baseUri.fsPath.replace(/\\/g,'/')).toContain('/custom-templates');
  });
});
