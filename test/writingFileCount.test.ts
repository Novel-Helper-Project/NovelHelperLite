import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  analyzeText,
  decodeWritingFile,
  extractRoleCountText,
  isRoleCountableFile,
} from '@anh/compat-core';

const nativeTextSource = '../../andrea-novel-helper/src/utils/WordCount/wordCountCore.ts';
const nativeRoleSource = '../../andrea-novel-helper/src/utils/WordCount/roleFileWordCount.ts';
const nativeText = (await import(nativeTextSource)) as {
  readTextFileDetectEncodingCore(path: string): Promise<string>;
  countAndAnalyzeRaw(path: string): Promise<ReturnType<typeof analyzeText>>;
};
const nativeRole = (await import(nativeRoleSource)) as {
  countRoleFileWords(path: string): Promise<ReturnType<typeof analyzeText>>;
};
let directory: string;
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'anh-writing-file-'));
});
afterEach(async () => {
  await fs.rm(directory, { recursive: true, force: true });
});
const decode = (bytes: Uint8Array) =>
  decodeWritingFile(bytes, (data, encoding) => new TextDecoder(encoding).decode(data));

describe('Code and Lite writing-file transports', () => {
  const utf16 = Buffer.from('ASCII 中文😀\r\n', 'utf16le');
  const bigEndian = Uint8Array.from(utf16, (_, index) => utf16[index ^ 1]!);
  // Code's BOM-free heuristic requires a clear ASCII/zero-byte majority.
  const noBomText = 'ASCII chapter heading and enough prose 中文😀\r\n';
  const noBomLE = Buffer.from(noBomText, 'utf16le');
  const noBomBE = Uint8Array.from(noBomLE, (_, index) => noBomLE[index ^ 1]!);
  it.each([
    ['UTF8', new TextEncoder().encode('中文𠮷 hello😀\r\n'), '中文𠮷 hello😀\r\n'],
    [
      'UTF8 BOM',
      Uint8Array.from([239, 187, 191, ...new TextEncoder().encode('中文 hello')]),
      '中文 hello',
    ],
    ['UTF16LE BOM', Uint8Array.from([255, 254, ...utf16]), 'ASCII 中文😀\r\n'],
    ['UTF16BE BOM', Uint8Array.from([254, 255, ...bigEndian]), 'ASCII 中文😀\r\n'],
    ['UTF16LE no BOM', noBomLE, noBomText],
    ['UTF16BE no BOM', noBomBE, noBomText],
    ['GB18030/GBK', Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4, 32, 65, 66, 67]), '中文 ABC'],
    ['empty', new Uint8Array(), ''],
  ] as const)('reads and counts identical %s bytes', async (_encoding, bytes, expected) => {
    const file = path.join(directory, '章节.txt');
    await fs.writeFile(file, bytes);
    expect(decode(bytes)).toBe(expected);
    expect(decode(bytes)).toBe(await nativeText.readTextFileDetectEncodingCore(file));
    expect(analyzeText(decode(bytes))).toEqual(await nativeText.countAndAnalyzeRaw(file));
  });
  it('retains Code role filename classification on both Windows and portable paths', () => {
    for (const name of ['D:\\Book\\people.ojson5', '/Book/人物.json5', '/Book/vocabulary.json5'])
      expect(isRoleCountableFile(name)).toBe(true);
    for (const name of [
      'D:\\Book\\关系.rjson5',
      '/Book/timeline.tjson5',
      '/Book/settings.json5',
      '/Book/角色.md',
    ])
      expect(isRoleCountableFile(name)).toBe(false);
  });
  it('counts author fields and string arrays while excluding metadata exactly like native Code', async () => {
    const raw = `[{name:'小明', aliases:['阿明','明明'], description:'来自远方 hello world', uuid:'should-not-count', color:'#ff0000', TYPE:'NPC', style:{note:'not prose'}, regex:'ignore-me', fixes:['ignored'], extra:['随身笔记',42,{deep:'ignored'}]}]`;
    const text = '小明\n阿明\n明明\n来自远方 hello world\n随身笔记';
    expect(extractRoleCountText(raw)).toBe(text);
    const file = path.join(directory, '人物.ojson5');
    await fs.writeFile(file, raw);
    expect(await nativeRole.countRoleFileWords(file)).toEqual(analyzeText(text));
  });
  it.each(['{settings:true}', '[{broken', 'plain fallback prose'])(
    'keeps raw text fallback for %s',
    async (raw) => {
      expect(extractRoleCountText(raw)).toBeUndefined();
      const file = path.join(directory, '人物.ojson5');
      await fs.writeFile(file, raw);
      expect(await nativeRole.countRoleFileWords(file)).toEqual(analyzeText(raw));
    },
  );
  it('counts empty/metadata-only role libraries as zero', async () => {
    const raw = '[{uuid:"123",type:"NPC",regex:"word",style:{name:"ignored"}},null,42]';
    expect(extractRoleCountText(raw)).toBe('');
    const file = path.join(directory, '人物.ojson5');
    await fs.writeFile(file, raw);
    expect(await nativeRole.countRoleFileWords(file)).toEqual(analyzeText(''));
  });
  it('reads a legacy GBK role library with the same decoded prose on both hosts', async () => {
    const bytes = Uint8Array.from([
      ...Buffer.from('[{"name":"'),
      0xd6,
      0xd0,
      0xce,
      0xc4,
      ...Buffer.from('","uuid":"ignore"}]'),
    ]);
    const file = path.join(directory, '人物.ojson5');
    await fs.writeFile(file, bytes);
    expect(extractRoleCountText(decode(bytes))).toBe('中文');
    expect(await nativeRole.countRoleFileWords(file)).toEqual(analyzeText('中文'));
  });
});
