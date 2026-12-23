import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { jjencode } from '../src/core/reference';
import { encode, KEY_TABLE, renderPayloadChars } from '../src/core/encode';

const fixturesDir = path.join(process.cwd(), 'tests', 'fixtures');
const valuesSource = fs.readFileSync(path.join(fixturesDir, 'values.js'), 'utf8');

describe('编码器与 utisam 参考实现逐字节一致', () => {
  it('默认变量名 $ 的输出与 grunt-jjencode 的期望文件完全相同', () => {
    const expected = fs.readFileSync(path.join(fixturesDir, 'reference-default.txt'), 'utf8').trim();
    expect(jjencode('$', valuesSource)).toBe(expected);
  });

  it('自定义变量名 encoded 的输出与期望文件完全相同', () => {
    const expected = fs.readFileSync(path.join(fixturesDir, 'reference-custom.txt'), 'utf8').trim();
    expect(jjencode('encoded', valuesSource)).toBe(expected);
  });
});

describe('16 格字典名字表', () => {
  it('顺序固定，0..f 一一对应', () => {
    expect(KEY_TABLE).toHaveLength(16);
    expect(KEY_TABLE[0]).toBe('___');
    expect(KEY_TABLE[15]).toBe('$$$$');
  });
});

describe('renderPayloadChars', () => {
  it('标出数字、字母、关键字、八进制、十六进制各自的分支', () => {
    const chars = renderPayloadChars('a0loutu中 ~');
    const byChar = (ch: string) => chars.find((c) => c.char === ch)!;
    expect(byChar('a').branch).toBe('dictionary');
    expect(byChar('0').branch).toBe('dictionary');
    expect(byChar('l').branch).toBe('keyword-l');
    expect(byChar('o').branch).toBe('keyword-o');
    expect(byChar('u').branch).toBe('keyword-u');
    expect(byChar('t').branch).toBe('keyword-t');
    expect(byChar('中').branch).toBe('hex');
    expect(chars.find((c) => c.char === ' ')).toBeDefined();
  });

  it('单独出现的 DEL 与 C0 字符并不有损', () => {
    // 它们要么走“原样保留”分支，要么写成合法的八进制转义，真实浏览器能还原
    const chars = renderPayloadChars('\u0001\u007f');
    expect(chars.every((c) => !c.lossy)).toBe(true);
  });

  it('八进制转义后面紧跟数字才算有损', () => {
    const safe = renderPayloadChars('a\tb');
    expect(safe.find((c) => c.char === '\t')!.lossy).toBe(false);
    // \11 后面跟 0，会被并成 \110（H）
    const broken = renderPayloadChars('a\t0');
    const tab = broken.find((c) => c.char === '\t')!;
    expect(tab.lossy).toBe(true);
    expect(tab.note).toMatch(/\\110/);
  });

  it('U+0080..U+0FFF 少写前导零：后面是十六进制数字就并位，否则语法错误', () => {
    const absorbed = renderPayloadChars('\u0800b').find((c) => c.char === '\u0800')!;
    expect(absorbed.lossy).toBe(true);
    expect(absorbed.note).toMatch(/耋|U\+800B/);
    const syntax = renderPayloadChars('\u0800z').find((c) => c.char === '\u0800')!;
    expect(syntax.lossy).toBe(true);
    expect(syntax.note).toMatch(/Invalid Unicode escape sequence/);
  });
});

describe('encode', () => {
  it('输出带全局变量名与警告', () => {
    const result = encode('alert(1)');
    expect(result.cipher.startsWith('$=~[];')).toBe(true);
    expect(result.chars).toHaveLength('alert(1)'.length);
  });
});
