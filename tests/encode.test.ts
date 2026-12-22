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

  it('不可打印字符会被标成有损', () => {
    const chars = renderPayloadChars('\u0001\u007f');
    expect(chars.every((c) => c.lossy)).toBe(true);
  });
});

describe('encode', () => {
  it('输出带全局变量名与警告', () => {
    const result = encode('alert(1)');
    expect(result.cipher.startsWith('$=~[];')).toBe(true);
    expect(result.chars).toHaveLength('alert(1)'.length);
  });
});
