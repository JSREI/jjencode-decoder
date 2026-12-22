import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { encode } from '../src/core/encode';
import { parseStringContent } from '../src/core/stringLiteral';

describe('字符串转义解析', () => {
  it('八进制转义按 3 位上限', () => {
    const parsed = parseStringContent('\\377\\41');
    expect(parsed.value).toBe(String.fromCharCode(255) + '!');
  });

  it('首位 4-7 的八进制最多 2 位', () => {
    const parsed = parseStringContent('\\172');
    expect(parsed.value).toBe('z');
  });

  it('\\u 与 \\u{...}', () => {
    expect(parseStringContent('\\u4e2d').value).toBe('中');
    expect(parseStringContent('\\u{1f600}').value).toBe('😀');
  });

  it('代理对合并成一个字符', () => {
    const parsed = parseStringContent('\\ud83d\\ude00');
    expect(parsed.value).toBe('😀');
  });

  it('引号与反斜杠', () => {
    expect(parseStringContent('a\\"b\\\\c').value).toBe('a"b\\c');
  });

  it('行继续符被剔除', () => {
    const parsed = parseStringContent('a\\\nb');
    expect(parsed.value).toBe('ab');
  });

  it('\\x 十六进制', () => {
    expect(parseStringContent('\\x41').value).toBe('A');
  });
});

describe('往返：源码 → 密文 → 源码', () => {
  const samples = [
    'a',
    ' ',
    '"',
    '\\',
    '~!@#$%^&*()',
    '0-9 a-f',
    'lout',
    '😀 emoji',
    'line1\nline2',
    'tab\there',
    '\u00a0nbsp',
    'A'.repeat(200),
  ];
  for (const source of samples) {
    it(JSON.stringify(source.slice(0, 20)), () => {
      const { cipher } = encode(source);
      const result = analyze(cipher);
      expect(result.ok).toBe(true);
      expect(result.source).toBe(source);
    });
  }
});

describe('边界输入', () => {
  it('空密文给出提示', () => {
    expect(analyze('').ok).toBe(false);
  });

  it('超长密文被拦下', () => {
    const result = analyze('a'.repeat(200_001));
    expect(result.error).toMatch(/超过/);
  });

  it('只有字典没有执行链时给出结构提示', () => {
    const result = analyze('$=~[];$={___:++$};');
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('恶意代码不会被求值', () => {
    const probe = globalThis as unknown as Record<string, unknown>;
    probe.__jjencode_evil = 0;
    const result = analyze('$=~[];globalThis.__jjencode_evil++;$.$=function(){};');
    expect(probe.__jjencode_evil).toBe(0);
    expect(result.ok).toBe(false);
    delete probe.__jjencode_evil;
  });

  it('无限循环式表达式不会卡死（预算耗尽）', () => {
    const start = Date.now();
    analyze('$=~[];$={a:++$};a+a+a;');
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
